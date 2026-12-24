// @vitest-environment jsdom
import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { apiError, button, json, makeMe, typeInto, field } from "@/test/dom.tsx";
import type { Reply } from "@/test/products.tsx";
import { P, V, down, renderStock, screwDetail, sentTo, server, settle, shoeDetail, shoeRow, stockRoutes } from "@/test/stock.tsx";
import { Stock } from "./Stock.tsx";
import { ProductDetail } from "./ProductDetail.tsx";
import { StockInModal } from "./StockInModal.tsx";
import { ProductPicker } from "./ProductPicker.tsx";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }), usePathname: () => "/stock" }));

let view: ReturnType<typeof renderStock> | undefined;
afterEach(() => {
  view?.unmount();
  view = undefined;
  vi.unstubAllGlobals();
});

const SUMMARY = { products: 1, stockValue: "0.00", lowOrOut: 0, expiring: 0, short: 1 };
const shortRow = () => {
  const row = shoeRow();
  row.variants[0]!.short = { packs: "2", loose: "0" };
  return row;
};
const uncounted = () => ({
  ...shoeRow(),
  id: "00000000-0000-4000-8000-000000000999",
  name: "Delivery charge",
  countsStock: false,
  optionNames: [],
  lowCount: 0,
  outCount: 0,
  variants: [{ ...shoeRow().variants[0]!, stock: { packs: "0", loose: "0" }, status: null }],
});
const shortDetail = (packs = "2") => {
  const d = shoeDetail();
  d.variants[0]!.short = { packs, loose: "0" };
  return d;
};

async function show(ui: React.ReactNode, extra: Record<string, Reply>, me = makeMe()) {
  const api = server(stockRoutes({ "GET /products/summary": json(200, SUMMARY), ...extra }));
  vi.stubGlobal("fetch", api.fetchMock);
  view = renderStock(ui, me);
  await settle();
  return api;
}
const text = () => view!.container.textContent ?? "";
const click = async (name: string) => {
  act(() => button(view!.container, name).click());
  await settle();
};
const has = (name: string) => [...view!.container.querySelectorAll("button")].some((b) => b.textContent?.trim() === name || b.getAttribute("aria-label") === name);

describe("sold without stock", () => {
  it("is marked on the product, and has a tile that filters the list", async () => {
    const { sent } = await show(<Stock />, { "GET /products": json(200, { total: 1, items: [shortRow()] }) });
    expect(text()).toContain("2 pair sold without stock");
    const tile = [...view!.container.querySelectorAll("button[aria-pressed]")].find((b) => b.textContent?.startsWith("Sold without stock"))!;
    act(() => (tile as HTMLButtonElement).click());
    await settle();
    expect(sent.some((s) => s.path.includes("status=short"))).toBe(true);
  });

  it("has no tile while nothing is short", async () => {
    await show(<Stock />, { "GET /products/summary": json(200, { ...SUMMARY, short: 0 }) });
    expect(text()).not.toContain("Sold without stock");
  });

  it("can be set right from the row menu, sending the figures shown", async () => {
    const { sent } = await show(<Stock />, {
      "GET /products": json(200, { total: 1, items: [shortRow()] }),
      "GET /products/:id": json(200, shortDetail()),
      "POST /stock/shortage/clear": json(200, { variantId: V.black6, stock: { packs: "4", loose: "0" }, status: "low" }),
    });
    await click("Actions for Running shoe");
    await click("Correct the count");
    expect(text()).toContain("2 pair sold without stock");
    typeInto(field(view!.container, "Notes (optional)"), "miscounted");
    await click("Clear the shortage");
    const [post] = sentTo(sent, "POST", "/stock/shortage/clear");
    expect(post!.body).toMatchObject({ variantId: V.black6, notes: "miscounted", seen: { packs: "2", loose: "0" } });
    expect(view!.container.querySelector('[role="dialog"]')).toBeNull();
  });

  it("shows the new figures when they changed meanwhile", async () => {
    let now = "2";
    const { sent } = await show(<ProductDetail productId={P.shoe} onClose={() => {}} onDone={() => {}} />, {
      "GET /products/:id": () => json(200, shortDetail(now)),
      "GET /products/00000000-0000-4000-8000-000000000200/batches": json(200, { items: [] }),
      "GET /products/00000000-0000-4000-8000-000000000200/history": json(200, { items: [], next: null }),
      "POST /stock/shortage/clear": () => {
        now = "5";
        return apiError(409, "STOCK_CHANGED", "The stock changed while you were working. Check the amounts and try again.");
      },
    });
    await click("Correct the count");
    await click("Clear the shortage");
    expect(text()).toContain("5 pair sold without stock");
    expect(text()).toContain("The stock changed while you were working.");
    await click("Clear the shortage");
    const posts = sentTo(sent, "POST", "/stock/shortage/clear");
    expect(posts[1]!.body).toMatchObject({ seen: { packs: "5", loose: "0" } });
    expect(posts[1]!.body!.requestKey).not.toBe(posts[0]!.body!.requestKey);
  });

  it("can be closed after a lost answer, or tried again with the same request", async () => {
    let lost = true;
    const { sent } = await show(<Stock />, {
      "GET /products": json(200, { total: 1, items: [shortRow()] }),
      "GET /products/:id": json(200, shortDetail()),
      "POST /stock/shortage/clear": () => (lost ? down() : json(200, {})),
    });
    await click("Actions for Running shoe");
    await click("Correct the count");
    await click("Clear the shortage");
    lost = false;
    await click("Try again");
    const posts = sentTo(sent, "POST", "/stock/shortage/clear");
    expect(posts[1]!.body).toEqual(posts[0]!.body);
  });

  it("is not offered without stock.out", async () => {
    await show(<Stock />, { "GET /products": json(200, { total: 1, items: [shortRow()] }) }, makeMe({ role: "Staff", permissions: ["stock.view", "stock.in"] }));
    await click("Actions for Running shoe");
    expect(has("Correct the count")).toBe(false);
  });

  it("is settled first by stock in, which says so", async () => {
    await show(<StockInModal productId={P.screw} onClose={() => {}} onDone={() => {}} />, {
      "GET /products/:id": json(200, screwDetail({ variants: [{ ...screwDetail().variants[0]!, short: { packs: "0", loose: "30" } }] })),
    });
    expect(text()).toContain("30 pcs sold without stock. This delivery settles that first.");
  });
});

describe("a product whose stock isn't counted", () => {
  it("shows no quantity and offers no stock in or out", async () => {
    await show(<Stock />, { "GET /products": json(200, { total: 1, items: [uncounted()] }), "GET /products/summary": json(200, { ...SUMMARY, short: 0 }) });
    expect(text()).toContain("Not counted");
    expect(text()).not.toContain("0 pair");
    await click("Actions for Delivery charge");
    const menu = view!.container.querySelector('[role="dialog"]')!;
    expect(menu.textContent).not.toMatch(/Stock in|Stock out/);
  });

  it("has no stock in its details", async () => {
    await show(<ProductDetail productId={P.shoe} onClose={() => {}} onDone={() => {}} />, {
      "GET /products/:id": json(200, shoeDetail({ countsStock: false })),
      "GET /products/00000000-0000-4000-8000-000000000200/history": json(200, { items: [], next: null }),
    });
    expect(text()).toContain("Stock isn't counted for this product.");
    expect(text()).not.toMatch(/0 pair|4 pair|Batches/);
  });

  it("can't be picked for a stock line", async () => {
    const chosen = vi.fn();
    await show(<ProductPicker onChoose={chosen} start={{ text: "Delivery", mode: "search" }} />, { "GET /products": json(200, { total: 1, items: [{ ...uncounted(), matchedBarcode: true }] }) });
    expect(text()).toContain("Stock isn't counted");
    expect(text()).not.toContain("in stock");
    expect(chosen).not.toHaveBeenCalled();
    expect(view!.container.querySelector("li button")).toBeNull();
  });
});
