// @vitest-environment jsdom
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Topbar } from "@/components/layout/Topbar.tsx";
import { useUIStore } from "@/lib/ui-store.ts";
import { button, field, json, makeMe, typeInto } from "@/test/dom.tsx";
import { down } from "@/test/stock.tsx";
import { C, routes, rollDetail, rollRow, server, usedRow } from "@/test/consumables.tsx";
import { staff } from "@/test/products.tsx";
import { key, pick, renderStock, scan, settle } from "@/test/stock.tsx";
import { Consumables } from "./Consumables.tsx";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }), usePathname: () => "/consumables" }));

let unmount: (() => void) | undefined;
beforeEach(() => window.history.replaceState(null, "", "/consumables"));
afterEach(() => {
  unmount?.();
  unmount = undefined;
  vi.unstubAllGlobals();
});

async function open(extra = {}, o: { address?: string; me?: ReturnType<typeof makeMe>; top?: boolean; rows?: ReturnType<typeof rollRow>[] } = {}) {
  const api = server(routes(extra, o.rows));
  vi.stubGlobal("fetch", api.fetchMock);
  const mounted = renderStock(
    <>
      {o.top && <Topbar />}
      <Consumables address={o.address ?? ""} />
    </>,
    o.me,
  );
  unmount = mounted.unmount;
  await settle();
  return { ...api, container: mounted.container };
}
const paths = (sent: { path: string }[]) => sent.map((s) => s.path);
const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]')!;
const texts = () => document.body.textContent ?? "";
const has = (text: string) => [...document.querySelectorAll("button")].some((b) => b.textContent?.trim() === text);
const click = async (el: HTMLElement) => {
  act(() => {
    el.focus();
    el.click();
  });
  await settle();
};

describe("the consumables list", () => {
  it("lists what is for own use, with no price", async () => {
    const { sent, container } = await open({}, { top: true }); // the page's name is in the top
    expect(paths(sent)).toContain("/products?sort=added&offset=0&use=own");
    expect(paths(sent)).toContain("/products/summary?use=own");
    expect(container.querySelector("h1")?.firstChild?.textContent).toBe("Consumables"); // the branch stands beside it
    expect(texts()).toContain("Till roll");
    expect(texts()).toContain("20 pcs");
    expect(texts()).not.toContain("₹0");
    expect(texts()).not.toContain("Stock value");
  });

  it("filters by a tile, and keeps the filter in the address", async () => {
    const { sent } = await open();
    const low = [...document.querySelectorAll("button")].find((b) => b.textContent?.startsWith("Low "))!;
    expect(low.textContent).toBe("Low 1"); // low and not out
    await click(low);
    expect(window.location.pathname + window.location.search).toBe("/consumables?status=low");
    expect(paths(sent)).toContain("/products?sort=added&offset=0&status=low&use=own");
  });

  it("opens filtered as the address says", async () => {
    const { sent } = await open({}, { address: "status=out" });
    expect(paths(sent)).toContain("/products?sort=added&offset=0&status=out&use=own");
    expect(document.querySelector('[aria-pressed="true"]')?.textContent).toBe("Out 1");
  });

  it("says what a consumable is when there is none", async () => {
    await open({ "GET /products/summary": Response.json({ products: 0, stockValue: "0.00", lowOrOut: 0, out: 0, expiring: 0, short: 0 }) }, { rows: [] });
    expect(texts()).toContain("No consumables yet");
    expect(texts()).toContain("A consumable is something the shop uses up and never sells");
    expect(texts()).toContain("Use Add consumable to make the first one.");
  });

  it("offers only what the rights allow", async () => {
    await open({}, { me: staff(["consumables.view"]) });
    for (const action of ["Use", "Count", "Add consumable"]) expect(has(action)).toBe(false);
    expect(document.querySelector('[aria-label="Use Till roll"]')).toBeNull();
  });
});

describe("using a consumable", () => {
  it("is used from its row with the keyboard, and says the stock after it", async () => {
    const { sent } = await open();
    await click(button(document.body, "Use Till roll"));
    expect(document.activeElement?.id).toBe("stock-qty");
    act(() => typeInto(document.activeElement as HTMLInputElement, "2"));
    key("Enter"); // to Save
    key("Enter");
    await settle();
    const body = sent.find((s) => s.path === "/consumables/use")!.body!;
    expect(body).toMatchObject({ variantId: C.rollV, qty: "2", inPieces: false, personId: null, notes: "" });
    expect(useUIStore.getState().message).toBe("Used 2 pcs of Till roll. Now 18 pcs in stock.");
  });

  it("is used by scan, with who took it", async () => {
    const { sent } = await open({ "GET /products": Response.json({ total: 1, items: [rollRow({ matchedBarcode: true })] }) });
    await click(button(document.body, "Use"));
    scan("ROLL1");
    await settle();
    expect(paths(sent).some((p) => p.startsWith("/products?search=ROLL1") && p.includes("use=own"))).toBe(true);
    expect(document.activeElement?.id).toBe("stock-qty");
    act(() => typeInto(document.activeElement as HTMLInputElement, "1"));
    pick(field(dialog(), "Who took it (optional)") as unknown as HTMLSelectElement, C.ravi);
    await click(button(dialog(), "Save use"));
    expect(sent.find((s) => s.path === "/consumables/use")!.body).toMatchObject({ personId: C.ravi });
    expect(dialog().textContent).toContain("Used 1 pcs of Till roll. Now 18 pcs in stock.");
  });

  it("goes on without the names when they can't be read", async () => {
    await open({ "GET /assets/people": json(500, {}) });
    await click(button(document.body, "Use Till roll"));
    expect(dialog().textContent).not.toContain("Who took it");
    expect(button(dialog(), "Save use").getAttribute("aria-disabled")).toBe("false");
  });
});

describe("one consumable", () => {
  it("shows its uses, and puts back what is left of one", async () => {
    const { sent } = await open();
    await click(button(document.body, "Actions for Till roll"));
    await click(button(dialog(), "Details"));
    expect(paths(sent)).toContain(`/consumables/uses?variantId=${C.rollV}`);
    expect(texts()).toContain("Used 6 pcs");
    expect(texts()).toContain("Consumables only: goods for sale used in the shop are not counted here.");
    expect(texts()).toContain("5 pcs can still be put back");
    expect(texts()).toContain("Taken by Ravi");
    expect(texts()).not.toContain("Price");
    await click(button(document.body, "Put back"));
    expect(field(dialog(), "Quantity (pcs)").value).toBe("5");
    act(() => typeInto(field(dialog(), "Quantity (pcs)") as HTMLInputElement, "2"));
    await click(button(dialog(), "Save put back"));
    expect(sent.find((s) => s.path === `/stock/uses/${C.use}/put-back`)!.body).toMatchObject({ qty: "2", notes: "" });
  });

  it("has nothing to put back when all of a use is back, and no cost without the right", async () => {
    await open({ "GET /consumables/uses": Response.json({ items: [usedRow({ left: "0" })], next: null }) }, { me: staff(["consumables.view", "consumables.issue"]) });
    await click(button(document.body, "Actions for Till roll"));
    await click(button(dialog(), "Details"));
    expect(texts()).toContain("All put back");
    expect(has("Put back")).toBe(false);
    expect(texts()).not.toContain("Cost");
  });

  it("shows the cost when the server sends it", async () => {
    await open({ "GET /products/:id": Response.json(rollDetail("20.00")) });
    await click(button(document.body, "Actions for Till roll"));
    await click(button(dialog(), "Details"));
    expect(texts()).toContain("Cost ₹20");
  });
});

describe("put back that goes wrong or takes a while", () => {
  const openUses = async (extra = {}) => {
    const api = await open(extra);
    await click(button(document.body, "Actions for Till roll"));
    await click(button(dialog(), "Details"));
    return api;
  };
  const reads = (sent: { path: string }[]) => paths(sent).filter((p) => p.startsWith("/consumables/uses?variantId")).length;

  it("reads the uses again when it is closed after a lost answer", async () => {
    let n = 0;
    const { sent } = await openUses({
      "GET /consumables/uses": () => Response.json({ items: [usedRow({ left: n++ === 0 ? "5" : "3" })], next: null }),
      [`POST /stock/uses/${C.use}/put-back`]: () => down(),
    });
    await click(button(document.body, "Put back"));
    await click(button(dialog(), "Save put back"));
    const before = reads(sent);
    for (let i = 0; i < 2; i++) await click([...dialog().querySelectorAll("button")].filter((b) => b.textContent?.trim() === "Close").pop()!);
    expect(texts()).not.toContain("Save put back");
    expect(reads(sent)).toBe(before + 1);
    expect(texts()).toContain("3 pcs can still be put back");
  });

  it("does not read again when Put back is closed with nothing sent", async () => {
    const { sent } = await openUses();
    const before = reads(sent);
    await click(button(document.body, "Put back"));
    await click(button(dialog(), "Cancel"));
    expect(texts()).not.toContain("Save put back");
    expect(reads(sent)).toBe(before);
  });

  it("keeps the focus on the uses when all is put back and the re-read is slow", async () => {
    let n = 0;
    await openUses({
      "GET /consumables/uses": () => (n++ === 0 ? Response.json({ items: [usedRow()], next: null }) : new Promise<Response>((done) => setTimeout(() => done(Response.json({ items: [usedRow({ left: "0" })], next: null })), 80))),
    });
    await click(button(document.body, "Put back"));
    await click(button(dialog(), "Save put back"));
    await act(() => new Promise((done) => setTimeout(done, 150)));
    expect(texts()).toContain("All put back");
    expect(document.activeElement).not.toBe(document.body);
  });
});

describe("used this month", () => {
  it("shows its worth, and lists the month's uses", async () => {
    const { sent } = await open();
    const tile = [...document.querySelectorAll("button")].find((b) => b.textContent?.startsWith("Used this month"))!;
    expect(tile.textContent).toContain("₹450");
    await click(tile);
    expect(paths(sent).some((p) => /^\/consumables\/uses\?from=\d{4}-\d{2}-01$/.test(p))).toBe(true);
    expect(dialog().textContent).toContain("Till roll");
    expect(dialog().textContent).toContain("Used 6 pcs");
    expect(dialog().textContent).toContain("Consumables used this month");
  });

  it("says in the window how many uses have no known cost", async () => {
    await open({ "GET /dashboard/consumables": Response.json({ low: 1, out: 1, soon: 0, used: "450.00", usedWithoutCost: 2 }) });
    await click([...document.querySelectorAll("button")].find((b) => b.textContent?.startsWith("Used this month"))!);
    expect(dialog().textContent).toContain("₹4502 uses have no known cost");
  });

  it("asks for no worth without the right to see cost", async () => {
    const { sent } = await open({}, { me: staff(["consumables.view", "dashboard.view"]) });
    expect(paths(sent).some((p) => p.startsWith("/dashboard"))).toBe(false);
  });
});
