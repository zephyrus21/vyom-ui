import { act, type ReactNode } from "react";
import { SessionProvider } from "@/components/system/SessionProvider.tsx";
import { useBranch } from "@/lib/branch-store.ts";
import type { productDetail, productRow } from "@/shared/product-schemas.ts";
import type { z } from "zod";
import { B1, B2, makeMe, mount } from "./dom.tsx";
import { detail, server, type Reply } from "./products.tsx";

export { B1, B2, makeMe };

type Detail = z.infer<typeof productDetail>;
type Row = z.infer<typeof productRow>;
export const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

export const U = { pair: id(1), box: id(2), pcs: id(3), m: id(4) };
export const R = { damaged: id(10), sample: id(11), gift: id(12) };
export const P = { shoe: id(200), screw: id(300), wire: id(400) };
export const V = { black6: id(201), white6: id(202), screw: id(301), wire: id(401) };

export const STOCK_LISTS = {
  categories: [{ id: id(20), name: "Men", productCount: 1 }],
  units: [
    { id: U.pair, name: "pair", allowsDecimals: false, productCount: 1 },
    { id: U.box, name: "box", allowsDecimals: false, productCount: 1 },
    { id: U.pcs, name: "pcs", allowsDecimals: false, productCount: 1 },
    { id: U.m, name: "m", allowsDecimals: true, productCount: 1 },
  ],
  reasons: [
    { id: R.damaged, name: "Damaged", isLoss: true },
    { id: R.sample, name: "Sample", isLoss: false },
    { id: R.gift, name: "Gift", isLoss: false },
  ],
};
export const SETTINGS = { usesOptions: true, usesExpiry: true, usesPacks: true, pricesIncludeGst: true, lowStockLevel: "5", expiringSoonDays: 7 };

// Running shoe: pairs, two options, one size-6 variant low and one out.
export function shoeDetail(o: Partial<Detail> = {}): Detail {
  return detail({
    id: P.shoe,
    name: "Running shoe",
    unitId: U.pair,
    unitName: "pair",
    optionNames: ["Size", "Colour"],
    variants: [
      { id: V.black6, optionValues: ["6", "Black"], price: "1999.00", piecePrice: null, barcode: "SHOE-BLK-6", short: { packs: "0", loose: "0" }, stock: { packs: "4", loose: "0" }, status: "low" },
      { id: V.white6, optionValues: ["6", "White"], price: "2499.00", piecePrice: null, barcode: "", short: { packs: "0", loose: "0" }, stock: { packs: "0", loose: "0" }, status: "out" },
    ],
    ...o,
  });
}

// Wood screw: boxes of 100 pcs, no options.
export function screwDetail(o: Partial<Detail> = {}): Detail {
  return detail({
    id: P.screw,
    name: "Wood screw 1in",
    unitId: U.box,
    unitName: "box",
    packSize: "100",
    pieceUnitId: U.pcs,
    pieceUnitName: "pcs",
    variants: [{ id: V.screw, optionValues: [], price: "180.00", piecePrice: "2.00", barcode: "", short: { packs: "0", loose: "0" }, stock: { packs: "2", loose: "40" }, status: "ok" }],
    ...o,
  });
}

// Copper wire: metres, which take decimals, tracked for expiry.
export function wireDetail(o: Partial<Detail> = {}): Detail {
  return detail({
    id: P.wire,
    name: "Copper wire",
    unitId: U.m,
    unitName: "m",
    tracksExpiry: true,
    countsStock: true,
    asksPrice: false,
    ownUse: false,
    variants: [{ id: V.wire, optionValues: [], price: "42.00", piecePrice: null, barcode: "", short: { packs: "0", loose: "0" }, stock: { packs: "118.5", loose: "0" }, status: "ok" }],
    ...o,
  });
}

export function shoeRow(): Row {
  return {
    id: P.shoe,
    name: "Running shoe",
    categoryName: "Men",
    unitName: "pair",
    pieceUnitName: null,
    packSize: null,
    tracksExpiry: false,
    countsStock: true,
    asksPrice: false,
    ownUse: false,
    photoVersion: null,
    optionNames: ["Size", "Colour"],
    lowCount: 1,
    outCount: 1,
    earliestExpiry: null,
    expiry: "none",
    matchedBarcode: false,
    variants: [
      { id: V.black6, optionValues: ["6", "Black"], price: "1999.00", piecePrice: null, barcode: "SHOE-BLK-6", short: { packs: "0", loose: "0" }, stock: { packs: "4", loose: "0" }, status: "low" },
      { id: V.white6, optionValues: ["6", "White"], price: "2499.00", piecePrice: null, barcode: "", short: { packs: "0", loose: "0" }, stock: { packs: "0", loose: "0" }, status: "out" },
    ],
  };
}

// The stock routes that a stock form needs. Tests add or replace routes with `extra`.
export function stockRoutes(extra: Record<string, Reply> = {}, product: Detail = shoeDetail()): Record<string, Reply> {
  return {
    "GET /lists": Response.json(STOCK_LISTS),
    "GET /shop/settings": Response.json(SETTINGS),
    "GET /products": Response.json({ total: 1, items: [shoeRow()] }),
    "GET /products/:id": Response.json(product),
    [`GET /products/${product.id}/deliveries`]: Response.json({ items: [], more: false }),
    "POST /stock/in": Response.json({ variantId: V.black6, stock: { packs: "12", loose: "0" }, status: "ok" }),
    "POST /stock/out": Response.json({ variantId: V.black6, stock: { packs: "2", loose: "0" }, status: "low" }),
    ...extra,
  };
}

// A connection that drops before the answer: fetch rejects, as a browser does.
export function down(): never {
  throw new TypeError("Failed to fetch");
}

// Renders under a signed-in session on the given branch. The branch store is set first, as the app does.
export function renderStock(ui: ReactNode, me = makeMe(), branch = B1) {
  useBranch.getState().setActive(me.shop.id, branch);
  return mount(<SessionProvider me={me}>{ui}</SessionProvider>);
}

export const switchBranch = (branch: string, shopId: string) => act(() => useBranch.getState().setActive(shopId, branch));

// Lets answers and the effects they start run to the end: each turn of the timer queue runs the pending promises.
export const settle = (ms = 0) =>
  act(async () => {
    for (let turn = 0; turn < 4; turn++) await new Promise((resolve) => setTimeout(resolve, ms));
  });

// Finds a checkbox or radio by its label text (the input sits inside the label).
export function choice(container: ParentNode, text: string): HTMLInputElement {
  const label = [...container.querySelectorAll("label")].find((l) => l.textContent?.trim() === text);
  const input = label?.querySelector("input");
  if (!input) throw new Error(`no choice labelled ${text}`);
  return input;
}

// Picks an option of a select the way the browser reports it.
export function pick(select: HTMLSelectElement, value: string) {
  act(() => {
    select.value = value;
    select.dispatchEvent(new Event("change", { bubbles: true }));
  });
}

export const sentTo = (sent: { method: string; path: string; body?: Record<string, unknown> }[], method: string, path: string) =>
  sent.filter((s) => s.method === method && s.path === path);

export { server };

// One key press on whatever has the focus, with what the browser would then do if nobody stopped it: a character goes
// into the focused text box, Enter on a button clicks it, and Enter in a form's input submits the form.
// The keys carry their own time, so that how fast this machine runs a test never changes what a key is taken for.
let stamp = 0;
export function key(k: string, gap = 5) {
  act(() => {
    stamp += gap;
    const press = new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true });
    Object.defineProperty(press, "timeStamp", { value: stamp });
    (document.activeElement ?? document.body).dispatchEvent(press);
    if (press.defaultPrevented) return;
    const at = document.activeElement;
    if (at instanceof HTMLButtonElement && k === "Enter") return at.click();
    // Chrome submits the form on Enter from a list too.
    if (at instanceof HTMLSelectElement && k === "Enter") return at.form?.requestSubmit();
    if (!(at instanceof HTMLInputElement || at instanceof HTMLTextAreaElement) || at.matches(":disabled")) return;
    if (at instanceof HTMLInputElement) {
      if (k === "Enter") return at.form?.requestSubmit();
      if (!["text", "search", "tel"].includes(at.type)) return;
    }
    if (k.length !== 1) return;
    const [from, to] = [at.selectionStart!, at.selectionEnd!];
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(at), "value")!.set!.call(at, at.value.slice(0, from) + k + at.value.slice(to));
    at.setSelectionRange(from + 1, from + 1);
    at.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
export const keys = (text: string, gap?: number) => [...text].forEach((k) => key(k, gap));
// A scanner: a second after whatever came before, the characters one after the other, then Enter.
export const scan = (text: string) => {
  stamp += 1000;
  keys(text);
  key("Enter");
};

// An answer the test sends when it likes.
export function held() {
  let release!: (answer: Response) => void;
  const answer = new Promise<Response>((resolve) => (release = resolve));
  return { answer, release: (r: Response) => act(async () => release(r)) };
}
