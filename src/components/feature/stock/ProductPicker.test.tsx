// @vitest-environment jsdom
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { z } from "zod";
import type { productRow } from "@/shared/product-schemas.ts";
import { apiError, field, json, mount, typeInto } from "@/test/dom.tsx";
import { ProductPicker } from "./ProductPicker.tsx";

type Row = z.infer<typeof productRow>;
const uid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

function row(n: number, o: Partial<Row> = {}): Row {
  return {
    id: uid(n),
    name: `Product ${n}`,
    categoryName: null,
    unitName: "pcs",
    pieceUnitName: null,
    packSize: null,
    tracksExpiry: false,
    countsStock: true,
    asksPrice: false,
    ownUse: false,
    photoVersion: null,
    optionNames: ["Size"],
    lowCount: 0,
    outCount: 0,
    earliestExpiry: null,
    expiry: "none",
    matchedBarcode: false,
    variants: [
      { id: uid(n + 100), optionValues: ["6"], price: "10.00", piecePrice: null, barcode: `SIX-${n}`, short: { packs: "0", loose: "0" }, stock: { packs: "1", loose: "0" }, status: "ok" },
      { id: uid(n + 200), optionValues: ["7"], price: "10.00", piecePrice: null, barcode: `SEVEN-${n}`, short: { packs: "0", loose: "0" }, stock: { packs: "1", loose: "0" }, status: "ok" },
    ],
    ...o,
  };
}

// Answers the picker's searches. Each search text is recorded; the reply may be held back by the test.
function serve(reply: (search: string) => Response | Promise<Response>) {
  const searches: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      const u = new URL(url, "http://local");
      if (u.pathname !== "/api/products") throw new Error(`unexpected ${u.pathname}`);
      const search = u.searchParams.get("search") ?? "";
      searches.push(search);
      return reply(search);
    }),
  );
  return { searches };
}

const hasButton = (c: ParentNode, name: string) => [...c.querySelectorAll("button")].some((b) => b.textContent?.includes(name));
const input = (container: ParentNode) => field(container, "Product or barcode") as HTMLInputElement;
const settle = (ms = 0) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
const pressEnter = (el: HTMLInputElement) => el.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));

let unmount: (() => void) | undefined;
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
});
afterEach(() => {
  unmount?.();
  unmount = undefined;
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function render(onChoose: (r: Row, variantId: string | null, text: string) => void, initialText = "") {
  const m = mount(<ProductPicker onChoose={onChoose} start={{ text: initialText, mode: "keep" }} />);
  unmount = m.unmount;
  return m.container;
}

describe("ProductPicker", () => {
  it("searches the server after a pause in typing, and lists the products it finds", async () => {
    const { searches } = serve(() => json(200, { total: 1, items: [row(1)] }));
    const onChoose = vi.fn();
    const c = render(onChoose);
    typeInto(input(c), "pro");
    await settle(100);
    expect(searches).toEqual([]);
    await settle(200);
    expect(searches).toEqual(["pro"]);
    expect([...c.querySelectorAll("button")].some((b) => b.textContent?.includes("Product 1"))).toBe(true);
    expect(onChoose).not.toHaveBeenCalled();
  });

  it("searches at once on Enter, without waiting for the pause", async () => {
    const { searches } = serve(() => json(200, { total: 0, items: [] }));
    const c = render(vi.fn());
    typeInto(input(c), "ab");
    pressEnter(input(c));
    await settle();
    expect(searches).toEqual(["ab"]);
  });

  it("never lets an older slow answer replace the newer one", async () => {
    let release: (r: Response) => void = () => {};
    serve((search) => (search === "old" ? new Promise<Response>((r) => (release = r)) : json(200, { total: 1, items: [row(2)] })));
    const c = render(vi.fn());
    typeInto(input(c), "old");
    await settle(250);
    typeInto(input(c), "new");
    await settle(250);
    expect(c.textContent).toContain("Product 2");
    await act(async () => release(json(200, { total: 1, items: [row(9)] })));
    await settle();
    expect(c.textContent).not.toContain("Product 9");
    expect(c.textContent).toContain("Product 2");
  });

  it("chooses the one product whose barcode was scanned, with the variant that has it", async () => {
    serve(() => json(200, { total: 1, items: [row(3, { matchedBarcode: true })] }));
    const onChoose = vi.fn();
    const c = render(onChoose);
    typeInto(input(c), "SEVEN-3");
    pressEnter(input(c));
    await settle();
    expect(onChoose).toHaveBeenCalledWith(expect.objectContaining({ id: uid(3) }), uid(203), "SEVEN-3");
  });

  it("chooses nothing on Enter when more than one product matches the barcode", async () => {
    serve(() => json(200, { total: 2, items: [row(3, { matchedBarcode: true }), row(4, { matchedBarcode: true })] }));
    const onChoose = vi.fn();
    const c = render(onChoose);
    typeInto(input(c), "SAME");
    pressEnter(input(c));
    await settle();
    expect(onChoose).not.toHaveBeenCalled();
  });

  it("takes focus on open, with the text it was given selected, so the next scan replaces it", async () => {
    serve(() => json(200, { total: 0, items: [] }));
    const c = render(vi.fn(), "SIX-3");
    expect(document.activeElement).toBe(input(c));
    expect(input(c).selectionStart).toBe(0);
    expect(input(c).selectionEnd).toBe("SIX-3".length);
  });

  it("shows the API's message when the search fails", async () => {
    serve(() => apiError(500, "INTERNAL", "Something went wrong. Please try again."));
    const c = render(vi.fn());
    typeInto(input(c), "x");
    await settle(260);
    expect(c.querySelector('[role="alert"]')?.textContent).toBe("Something went wrong. Please try again.");
  });

  it("while a new search loads, shows none of the results from the old one", async () => {
    let release!: (r: Response) => void;
    serve((search) => (search === "Wood" ? new Promise<Response>((r) => (release = r)) : json(200, { total: 1, items: [row(1)] })));
    const c = render(vi.fn());
    typeInto(input(c), "pro");
    await settle(260);
    expect(hasButton(c, "Product 1")).toBe(true);
    typeInto(input(c), "Wood");
    await settle(260);
    expect(hasButton(c, "Product 1")).toBe(false);
    expect(c.textContent).toContain("Searching…");
    expect(c.textContent).not.toContain("No products match.");
    release(json(200, { total: 0, items: [] }));
    await settle();
    expect(c.textContent).toContain("No products match.");
    expect(c.textContent).not.toContain("Searching…");
  });

  it("an error shows none of the old results, and never the no-match line with it", async () => {
    serve((search) => (search === "Wood" ? apiError(500, "INTERNAL", "Something went wrong. Please try again.") : json(200, { total: 1, items: [row(1)] })));
    const c = render(vi.fn());
    typeInto(input(c), "pro");
    await settle(260);
    typeInto(input(c), "Wood");
    await settle(260);
    expect(c.querySelector('[role="alert"]')?.textContent).toBe("Something went wrong. Please try again.");
    expect(hasButton(c, "Product 1")).toBe(false);
    expect(c.textContent).not.toContain("No products match.");
    expect(c.textContent).not.toContain("Searching…");
  });

  it("each result shows its stock, and the barcode that was scanned", async () => {
    serve(() => json(200, { total: 1, items: [row(1, { matchedBarcode: true })] }));
    const c = render(vi.fn());
    typeInto(input(c), "SIX-1");
    pressEnter(input(c));
    await settle();
    expect(c.textContent).toContain("6: 1 pcs in stock · Barcode SIX-1");
  });
});

