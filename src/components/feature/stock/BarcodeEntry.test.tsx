// @vitest-environment jsdom
// Adding stock and products by barcode: with the camera, and with a scanner that types.
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useUIStore } from "@/lib/ui-store.ts";
import { ALL_PERMISSIONS } from "@/shared/permissions.ts";
import { button, field, json, makeMe, typeInto } from "@/test/dom.tsx";
import { P, keys, pick, renderStock, scan, screwDetail, sentTo, server, settle, shoeDetail, shoeRow, stockRoutes } from "@/test/stock.tsx";
import { ProductModal } from "./ProductModal.tsx";
import { Stock } from "./Stock.tsx";
import { StockInModal } from "./StockInModal.tsx";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), replace: vi.fn() }), usePathname: () => "/stock" }));
// The camera itself has its own tests: here it sees what the test says.
const sees = vi.hoisted(() => ({ code: "" }));
vi.mock("@/components/feature/billing/CameraScan.tsx", () => ({
  CameraScan: ({ onScan }: { onScan: (code: string) => void }) => <button type="button" onClick={() => onScan(sees.code)}>Camera sees it</button>,
}));

const NEW = "8901234567890";
const screwHit = () => ({ ...shoeRow(), id: P.screw, name: "Wood screw 1in", optionNames: [], matchedBarcode: true, variants: [{ ...screwDetail().variants[0], barcode: "SCREW" }] });
let view: ReturnType<typeof renderStock> | undefined;
let sent: ReturnType<typeof server>["sent"];
function show(ui: React.ReactNode, me = makeMe(), extra: Parameters<typeof stockRoutes>[0] = {}) {
  const s = server(
    stockRoutes({
      "GET /products": (_i, url) => json(200, url.searchParams.get("search") === "SCREW" ? { total: 1, items: [screwHit()] } : { total: 0, items: [] }),
      "GET /products/:id": (_i, url) => json(200, url.pathname.endsWith(P.screw) ? screwDetail() : shoeDetail()),
      "GET /products/summary": () => json(200, { products: 1, stockValue: "0.00", lowOrOut: 0, expiring: 0, short: 0 }),
      "GET /product-details/labels": () => json(200, { items: [] }),
      "POST /products": () => json(201, { id: P.screw }),
      ...extra,
    }),
  );
  vi.stubGlobal("fetch", s.fetchMock);
  sent = s.sent;
  view = renderStock(ui, me);
  return settle();
}
const press = async (name: string) => {
  await act(async () => button(document.body, name).click());
  await settle();
};
const camera = async (code: string) => {
  sees.code = code;
  await press("Scan with the camera");
  await press("Camera sees it");
};
const value = (label: string) => (field(document.body, label) as HTMLInputElement).value;
const has = (name: string) => [...document.querySelectorAll("button")].some((b) => b.textContent?.trim() === name);
const noCreate = () => makeMe({ role: "Staff", permissions: ALL_PERMISSIONS.filter((p) => p !== "items.create") });

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(() => {
  view?.unmount();
  view = undefined;
  vi.unstubAllGlobals();
});

describe("stock in", () => {
  const open = (me = makeMe()) => show(<StockInModal onClose={vi.fn()} onDone={vi.fn()} />, me);

  it("chooses the product the camera sees, closes the camera and goes to the quantity", async () => {
    await open();
    await camera("SCREW");
    expect(document.body.textContent).toContain("Wood screw 1in");
    expect(has("Camera sees it")).toBe(false);
    expect(document.activeElement).toBe(field(document.body, "Quantity"));
  });

  it("makes a new product of a barcode nobody has, without opening stock, and goes on with its quantity", async () => {
    await open();
    await camera(NEW);
    await press("New product with this barcode");
    expect(value("Barcode")).toBe(NEW);
    expect(document.body.textContent).not.toContain("Opening stock"); // the line brings it
    await act(async () => typeInto(field(document.body, "Name") as HTMLInputElement, "Wood screw 1in"));
    await act(async () => typeInto(field(document.body, "Selling price (including GST)") as HTMLInputElement, "10"));
    const gst = field(document.body, "GST") as unknown as HTMLSelectElement;
    pick(gst, [...gst.options].find((o) => o.text === "5%")!.value);
    await press("Add product");
    expect((sentTo(sent, "POST", "/products")[0]!.body!.variants as { barcode: string }[])[0]!.barcode).toBe(NEW);
    expect(document.activeElement).toBe(field(document.body, "Quantity"));
    expect(sentTo(sent, "POST", "/stock/in")).toHaveLength(0);
  });

  it("offers no new product for a name, or without the right", async () => {
    await open();
    await camera("Tea");
    expect(has("New product with this barcode")).toBe(false);
    view!.unmount();
    await open(noCreate());
    await camera(NEW);
    expect(has("New product with this barcode")).toBe(false);
  });
});

describe("a new product", () => {
  const open = (props = {}) => show(<ProductModal onClose={vi.fn()} onDone={vi.fn()} {...props} />);

  it("takes its barcode from the camera", async () => {
    await open();
    await camera(NEW);
    expect(value("Barcode")).toBe(NEW);
  });

  it("puts a scanner's barcode in its box wherever the focus is, and saves nothing", async () => {
    await open();
    const name = field(document.body, "Name") as HTMLInputElement;
    act(() => name.focus());
    keys("Tea", 200);
    scan(NEW);
    expect([name.value, value("Barcode")]).toEqual(["Tea", NEW]);
    act(() => button(document.body, "Add product").focus());
    scan("8900000000001");
    expect(value("Barcode")).toBe("8900000000001");
    act(() => (field(document.body, "Barcode") as HTMLInputElement).select());
    scan("8900000000002");
    expect(value("Barcode")).toBe("8900000000002");
    await settle();
    expect(sentTo(sent, "POST", "/products")).toHaveLength(0);
  });

  it("with sizes, takes a scan only for the size it is in, and says so otherwise", async () => {
    await open({ productId: P.shoe });
    const codes = () => [...document.querySelectorAll<HTMLInputElement>('input[id^="barcode-"]')].map((i) => i.value);
    const before = codes();
    act(() => (field(document.body, "Name") as HTMLInputElement).focus());
    scan(NEW);
    expect(codes()).toEqual(before);
    expect(useUIStore.getState().message).toContain("Press the barcode box");
    act(() => document.querySelector<HTMLInputElement>('input[id^="price-"]')!.focus());
    scan(NEW);
    expect(codes()).toEqual([NEW, ...before.slice(1)]);
  });
});

describe("the stock page", () => {
  it("opens the product the camera sees", async () => {
    await show(<Stock />);
    await camera("SCREW");
    expect(value("Search or scan")).toBe("SCREW");
    expect(document.querySelector('[role="status"]')!.textContent).toBe("Found Wood screw 1in");
  });

  it("adds a product with a barcode nobody has, only for who may", async () => {
    await show(<Stock />);
    await camera(NEW);
    await press("Add product with this barcode");
    expect(value("Barcode")).toBe(NEW);
    view!.unmount();
    await show(<Stock />, noCreate());
    await camera(NEW);
    expect(has("Add product with this barcode")).toBe(false);
  });
});
