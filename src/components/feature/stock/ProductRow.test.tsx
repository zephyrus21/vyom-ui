// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import type { z } from "zod";
import type { productRow } from "@/shared/product-schemas.ts";
import { button, mount } from "@/test/dom.tsx";
import { ProductRow } from "./ProductRow.tsx";

type Row = z.infer<typeof productRow>;

const P1 = "11111111-1111-4111-8111-111111111111";
const V1 = "22222222-2222-4222-8222-222222222221";
const V2 = "22222222-2222-4222-8222-222222222222";
const V3 = "22222222-2222-4222-8222-222222222223";

const variant = (o: Partial<Row["variants"][number]> & Pick<Row["variants"][number], "id" | "optionValues">): Row["variants"][number] => ({
  price: "1999.00",
  piecePrice: null,
  barcode: "",
  stock: { packs: "0", loose: "0" },
  short: { packs: "0", loose: "0" },
  status: "ok",
  ...o,
});

const shoe = (variants: Row["variants"], o: Partial<Row> = {}): Row => ({
  id: P1,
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
  variants,
  ...o,
});

let mounted: ReturnType<typeof mount> | undefined;
afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
});

const renderRow = (row: Row, open: boolean, onToggle = vi.fn(), extra: Partial<React.ComponentProps<typeof ProductRow>> = {}) =>
  mount(
    <ul>
      <ProductRow row={row} currency="₹" open={open} onToggle={onToggle} menu={<button type="button" aria-label="Actions for Running shoe">⋯</button>} {...extra} />
    </ul>,
  );

describe("ProductRow", () => {
  it("shows the price range and the total of a product whose variants differ", () => {
    mounted = renderRow(
      shoe([
        variant({ id: V1, optionValues: ["6", "Black"], price: "1999.00", stock: { packs: "4", loose: "0" }, status: "ok" }),
        variant({ id: V2, optionValues: ["7", "Black"], price: "2499.00", stock: { packs: "3", loose: "0" }, status: "ok" }),
      ], { lowCount: 0, outCount: 0 }),
      false,
    );
    expect(mounted.container.textContent).toContain("₹1,999 – ₹2,499/pair");
    expect(mounted.container.textContent).toContain("7 pair");
  });

  it("says how many variants are low and out, in words", () => {
    mounted = renderRow(shoe([variant({ id: V1, optionValues: ["6", "Black"], status: "low" }), variant({ id: V2, optionValues: ["6", "White"], status: "out" })]), false);
    expect(mounted.container.textContent).toContain("1 low, 1 out");
  });

  it("opens and closes its variants with aria-expanded", () => {
    const onToggle = vi.fn();
    mounted = renderRow(shoe([variant({ id: V1, optionValues: ["6", "Black"] }), variant({ id: V2, optionValues: ["6", "White"] })]), false, onToggle);
    const toggle = button(mounted.container, "Running shoe");
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(mounted.container.textContent).not.toContain("6 / Black");
    toggle.click();
    expect(onToggle).toHaveBeenCalledTimes(1);

    mounted.unmount();
    mounted = renderRow(shoe([variant({ id: V1, optionValues: ["6", "Black"] }), variant({ id: V2, optionValues: ["6", "White"] })]), true);
    expect(button(mounted.container, "Running shoe").getAttribute("aria-expanded")).toBe("true");
    expect(mounted.container.textContent).toContain("6 / Black");
    expect(mounted.container.textContent).toContain("6 / White");
  });

  it("has no toggle and no variant list for a product without options", () => {
    mounted = renderRow(shoe([variant({ id: V3, optionValues: [], stock: { packs: "2", loose: "40" }, status: "ok" })], {
      optionNames: [],
      unitName: "box",
      pieceUnitName: "pcs",
      packSize: "100",
      lowCount: 0,
      outCount: 0,
      name: "Wood screw 1in",
    }), false);
    expect(mounted.container.querySelector("[aria-expanded]")).toBeNull();
    expect(mounted.container.textContent).toContain("2 box + 40 pcs");
    expect(mounted.container.textContent).toContain("In stock");
  });

  it("says Expired in words for a product past its date", () => {
    mounted = renderRow(shoe([variant({ id: V3, optionValues: [], stock: { packs: "1", loose: "0" } })], { optionNames: [], expiry: "expired", tracksExpiry: true, lowCount: 0, outCount: 0 }), false);
    expect(mounted.container.textContent).toContain("Expired");
  });

  it("puts the menu button beside the name", () => {
    mounted = renderRow(shoe([variant({ id: V1, optionValues: ["6", "Black"] })]), false);
    expect(mounted.container.querySelector('[aria-label="Actions for Running shoe"]')).not.toBeNull();
  });

  it("labels the price, stock and status for screen readers", () => {
    mounted = renderRow(shoe([variant({ id: V3, optionValues: [], stock: { packs: "1", loose: "0" } })], { optionNames: [], lowCount: 0, outCount: 0 }), false);
    const labels = [...mounted.container.querySelectorAll(".sr-only")].map((el) => el.textContent);
    expect(labels).toEqual(["Price: ", "In stock: ", "Status: "]);
  });

  it("marks the row that a barcode scan found", () => {
    mounted = renderRow(shoe([variant({ id: V3, optionValues: [], stock: { packs: "1", loose: "0" } })], { optionNames: [] }), false, vi.fn(), { highlighted: true });
    expect(mounted.container.querySelector("li")?.getAttribute("data-found")).toBe("true");
  });

  it("shows no status for a product whose stock isn't counted", () => {
    mounted = renderRow(shoe([variant({ id: V3, optionValues: [], status: null })], { optionNames: [], countsStock: false, lowCount: 0, outCount: 0 }), false);
    const labels = [...mounted.container.querySelectorAll(".sr-only")].map((el) => el.textContent);
    expect(labels).toEqual(["Price: ", "In stock: "]);
    expect(mounted.container.textContent).not.toMatch(/Status|Low|Out of/);
  });

  it("says Expiring in words, not only by colour", () => {
    mounted = renderRow(shoe([variant({ id: V3, optionValues: [], stock: { packs: "1", loose: "0" } })], { optionNames: [], expiry: "expiring", tracksExpiry: true, lowCount: 0, outCount: 0 }), false);
    expect(mounted.container.textContent).toContain("Expiring");
  });
});
