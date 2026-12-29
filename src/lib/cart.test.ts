import { describe, expect, it } from "vitest";
import type { BillingProduct } from "@/shared/billing-schemas.ts";
import { EMPTY_CART, addItem, billKindOf, cartTotals, kindsFor, lineWarning, priceProblem, qtyProblem, refresh, removeLine, restoreLine, setLine, stepQty, type BillSettings, type Cart } from "./cart.ts";
import { bp, vid } from "@/test/billing.ts";

const settings: BillSettings = { pricesIncludeGst: true, roundBills: true, sellWithoutStock: true, kinds: ["normal"], stateCode: "" };
const add = (cart: Cart, row: BillingProduct, n = 0) => addItem(cart, row, row.variants[n]!.id);
const UNITS = [{ name: "box", allowsDecimals: false }, { name: "pcs", allowsDecimals: false }, { name: "kg", allowsDecimals: true }];
const screw = () => bp(1, { name: "Wood screw", unitName: "box", pieceUnitName: "pcs", packSize: "100" }, { price: "180.00", piecePrice: "2.00", packs: "2", loose: "40" });

describe("addItem", () => {
  it("adds a line, then one more of the same product to it", () => {
    let cart = add(EMPTY_CART, bp(1));
    expect(cart.lines.map((l) => [l.qty, l.inPieces])).toEqual([["1", false]]);
    cart = add(cart, bp(1));
    expect(cart.lines.map((l) => l.qty)).toEqual(["2"]);
  });

  it("gives a product whose price is typed at billing a new line each time, so two repairs fit on one bill", () => {
    const repair = bp(1, { name: "Repair", asksPrice: true, countsStock: false });
    const cart = add(add(EMPTY_CART, repair), repair);
    expect(cart.lines.map((l) => [l.variantId, l.qty])).toEqual([[vid(1, 0), "1"], [vid(1, 0), "1"]]);
    expect(cart.lines[0]!.key).not.toBe(cart.lines[1]!.key);
  });

  it("starts a new line for another option, and for packs when the line counts pieces", () => {
    const shoe = bp(1, { optionNames: ["Size"] }, {}, {});
    let cart = add(add(EMPTY_CART, shoe), shoe, 1);
    expect(cart.lines.map((l) => l.variantId)).toEqual([vid(1, 0), vid(1, 1)]);
    cart = add(EMPTY_CART, screw());
    cart = setLine(cart, cart.lines[0]!.key, { inPieces: true });
    cart = add(cart, screw());
    expect(cart.lines.map((l) => [l.inPieces, l.qty])).toEqual([[true, "1"], [false, "1"]]);
  });

  it("keeps only the line's own option of the product, and takes the newest figures for the product's lines", () => {
    const shoe = bp(1, { optionNames: ["Size"] }, {}, {});
    expect(add(EMPTY_CART, shoe).lines[0]!.row.variants).toHaveLength(1);
    const cart = add(add(EMPTY_CART, bp(2)), bp(2, {}, { price: "12.00" }));
    expect(cart.lines[0]!.row.variants[0]!.price).toBe("12.00");
  });

  it("stops at 200 lines", () => {
    let cart = EMPTY_CART;
    for (let n = 1; n <= 201; n++) cart = add(cart, bp(n));
    expect(cart.lines).toHaveLength(200);
    expect(add(cart, bp(1)).lines[0]!.qty).toBe("2");
  });

  it("removes a line and puts it back where it was", () => {
    const cart = add(add(add(EMPTY_CART, bp(1)), bp(2)), bp(3));
    const gone = removeLine(cart, cart.lines[1]!.key);
    expect(gone.lines).toHaveLength(2);
    expect(restoreLine(gone, cart.lines[1]!, 1).lines).toEqual(cart.lines);
  });

  it("steps a quantity by one and never to nothing", () => {
    expect([stepQty("1", 1), stepQty("2.5", -1), stepQty("1", -1), stepQty("0.5", -1), stepQty("abc", 1)]).toEqual(["2", "1.5", "1", "0.5", "1"]);
  });
});

const lineProblem = (l: Parameters<typeof qtyProblem>[0], units: Parameters<typeof qtyProblem>[1]) => qtyProblem(l, units) ?? priceProblem(l);

describe("lineProblem", () => {
  const line = (row: BillingProduct, qty: string, typedPrice: string | null = null) => ({ ...add(EMPTY_CART, row).lines[0]!, qty, typedPrice });
  it("wants whole numbers where the unit does, decimals where it allows them", () => {
    expect(lineProblem(line(screw(), "1.5"), UNITS)).toBe("Enter a whole number, such as 2. “box” can't be split.");
    expect(lineProblem(line(bp(2, { unitName: "kg" }), "1.5"), UNITS)).toBeNull();
    for (const bad of ["", "0", "x", "1.2345"]) expect(lineProblem(line(bp(2), bad), UNITS)).toBe("Enter a quantity above zero, such as 2 or 2.5.");
    expect(lineProblem(line(bp(2), "8901234567890"), UNITS)).toBe("That looks like a barcode. Enter the quantity again.");
  });
  it("wants a price above zero where the product asks for one", () => {
    const repair = bp(3, { asksPrice: true, countsStock: false });
    for (const price of [null, "", "0", "x"]) expect(lineProblem(line(repair, "1", price), UNITS)).toBe("Enter the price, above zero.");
    expect(lineProblem(line(repair, "1", "150"), UNITS)).toBeNull();
  });
});

describe("kinds of bill", () => {
  it("follows the branch's GSTIN and scheme", () => {
    expect(kindsFor({ gstin: "", gstStateCode: "", gstScheme: "regular" })).toEqual(["normal"]);
    expect(kindsFor({ gstin: "29ABCDE1234F1Z5", gstStateCode: "29", gstScheme: "composition" })).toEqual(["supply"]);
    expect(kindsFor({ gstin: "29ABCDE1234F1Z5", gstStateCode: "29", gstScheme: "regular" })).toEqual(["gst", "normal"]);
  });
  it("uses the chosen kind only while the branch may use it", () => {
    expect(billKindOf({ ...EMPTY_CART, kind: null }, { ...settings, kinds: ["gst", "normal"] })).toBe("gst");
    expect(billKindOf({ ...EMPTY_CART, kind: "normal" }, { ...settings, kinds: ["gst", "normal"] })).toBe("normal");
    expect(billKindOf({ ...EMPTY_CART, kind: "gst" }, settings)).toBe("normal");
  });
});

describe("cartTotals", () => {
  it("adds packs at the pack price and pieces at the piece price, with discounts and rounding from bill-math", () => {
    let cart = add(add(EMPTY_CART, screw()), bp(2, {}, { price: "45.50" }));
    cart = setLine(cart, cart.lines[0]!.key, { inPieces: true, qty: "30", discount: { kind: "amount", value: 500n } });
    const t = cartTotals({ ...cart, discount: { kind: "percent", value: 1000n } }, settings);
    expect([t.lines[0]!.amount, t.lines[1]!.amount, t.discount, t.total]).toEqual([6000n, 4550n, 1505n, 9000n]);
  });
  it("adds GST on top only for a GST invoice, split by the customer's state", () => {
    const s = { ...settings, pricesIncludeGst: false, kinds: ["gst" as const, "normal" as const], stateCode: "29" };
    const cart = add(EMPTY_CART, bp(1, { gstRate: "18.00" }, { price: "100.00" }));
    expect(cartTotals(cart, s).total).toBe(11800n);
    expect(cartTotals({ ...cart, kind: "normal" }, s).total).toBe(10000n);
    const away = { ...cart, customer: { phone: "", name: "A", gstin: "", placeOfSupply: "27", address: "" } };
    expect(cartTotals(away, s).igst).toBe(1800n);
    expect(cartTotals(cart, s).igst).toBe(0n);
  });
  it("counts a line that can't be read as nothing, keeping the order", () => {
    const cart = add(add(EMPTY_CART, bp(1)), bp(2));
    const t = cartTotals(setLine(cart, cart.lines[0]!.key, { qty: "x" }), settings);
    expect(t.lines.map((l) => l.amount)).toEqual([0n, 1000n]);
  });
});

describe("lineWarning", () => {
  const one = (qty: string, o: Partial<BillSettings> = {}, variant: { packs: string; expiredOnly?: boolean } = { packs: "1" }) => {
    const cart = add(EMPTY_CART, bp(1, { unitName: "pair" }, variant));
    const lines = setLine(cart, cart.lines[0]!.key, { qty }).lines;
    return lineWarning(lines[0]!, lines, { ...settings, ...o });
  };
  it("says nothing while there is enough, or when stock isn't counted", () => {
    expect(one("1")).toBeNull();
    const repair = add(EMPTY_CART, bp(2, { countsStock: false }, { packs: "0" }));
    expect(lineWarning(repair.lines[0]!, repair.lines, settings)).toBeNull();
  });
  it("says what will be sold without stock, or that the bill will be refused", () => {
    expect(one("2")).toBe("Only 1 pair in stock. 1 pair will be sold without stock.");
    expect(one("2", { sellWithoutStock: false })).toBe("Only 1 pair in stock. This bill will be refused.");
    expect(one("1", {}, { packs: "0" })).toBe("None in stock. 1 pair will be sold without stock.");
    expect(one("1", {}, { packs: "0", expiredOnly: true })).toBe("The stock in Vyom has expired. Check the date.");
    expect(one("1", { sellWithoutStock: false }, { packs: "0", expiredOnly: true })).toBe("The stock in Vyom has expired. Check the date. This bill will be refused.");
  });
  it("counts the product on several lines, opening packs for pieces", () => {
    let cart = add(EMPTY_CART, screw()); // 2 box + 40 pcs
    cart = setLine(cart, cart.lines[0]!.key, { inPieces: true, qty: "141" }); // opens 2 boxes, 99 pcs left
    cart = add(cart, screw()); // 1 box: none left
    expect(lineWarning(cart.lines[0]!, cart.lines, settings)).toBeNull();
    expect(lineWarning(cart.lines[1]!, cart.lines, settings)).toBe("Only 2 box + 40 pcs in stock. 1 box will be sold without stock.");
  });
});

describe("refresh", () => {
  const o = { currency: "₹", tax: false };
  it("says what changed in price and name, and uses the new figures", () => {
    const cart = add(EMPTY_CART, bp(1, { name: "Hinge" }, { price: "45.00" }));
    const next = refresh(cart, [bp(1, { name: "Brass hinge", gstRate: "18.00" }, { price: "50.00" })], o);
    expect(next.changes).toEqual(["Hinge is now called Brass hinge.", "Brass hinge: the price was ₹45, now ₹50."]);
    expect(next.cart.lines[0]!.row.variants[0]!.price).toBe("50.00");
    expect(refresh(cart, [bp(1, { name: "Hinge", gstRate: "18.00" }, { price: "45.00" })], { ...o, tax: true }).changes).toEqual(["Hinge: the GST rate was 5%, now 18%."]);
    expect(refresh(cart, [cart.lines[0]!.row], o).changes).toEqual([]);
  });
  it("takes the bill's discount off when what is gone leaves it with no line", () => {
    const cart = { ...add(EMPTY_CART, bp(1, { name: "Hinge" }, { price: "45.00" })), discount: { kind: "percent" as const, value: 10_00n } };
    const next = refresh(cart, [], o);
    expect(next.cart.lines).toEqual([]);
    expect(next.cart.discount).toBeNull();
  });
  it("takes off what is gone, or no longer sold in pieces", () => {
    let cart = add(add(EMPTY_CART, screw()), bp(2, { name: "Glue" }));
    cart = setLine(cart, cart.lines[0]!.key, { inPieces: true });
    const next = refresh(cart, [bp(1, { name: "Wood screw", unitName: "box" }, { price: "180.00" })], o);
    expect(next.cart.lines).toEqual([]);
    expect(next.changes).toEqual(["Wood screw is no longer sold by the piece. It was taken off the bill.", "Glue is no longer sold. It was taken off the bill."]);
  });
  it("leaves lines that were not asked about, and drops a typed price that is no longer wanted", () => {
    const cart = add(add(EMPTY_CART, bp(1, { asksPrice: true, countsStock: false, name: "Repair" })), bp(2));
    const typed = setLine(cart, cart.lines[0]!.key, { typedPrice: "150" });
    const next = refresh(typed, [bp(1, { name: "Repair", countsStock: false }, { price: "99.00" })], { ...o, asked: [vid(1, 0)] });
    expect(next.cart.lines.map((l) => l.typedPrice)).toEqual([null, null]);
    expect(next.changes).toEqual(["Repair now has a set price of ₹99."]);
  });
});

describe("addItem with a number of pieces", () => {
  it("adds that many to the line already there", () => {
    const row = bp(1);
    const cart = addItem(add(EMPTY_CART, row), row, row.variants[0]!.id, { qty: "3" });
    expect(cart.lines.map((l) => l.qty)).toEqual(["4"]);
  });

  it("gives a line whose quantity is empty or invalid that many", () => {
    const row = bp(1);
    const had = add(EMPTY_CART, row);
    for (const qty of ["", "x"]) {
      const cart = addItem(setLine(had, had.lines[0]!.key, { qty }), row, row.variants[0]!.id, { qty: "3" });
      expect(cart.lines.map((l) => l.qty)).toEqual(["3"]);
    }
  });
});
