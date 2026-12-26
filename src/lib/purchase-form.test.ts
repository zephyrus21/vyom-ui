import { describe, expect, it } from "vitest";
import { addLine, blankDraft, costCheck, draftBody, figuresChanged, paidNow, totalsOf, type Draft, type ProductOnLine } from "./purchase-form.ts";

const TODAY = "2026-12-26";
const product = (n: number, o: Partial<ProductOnLine> = {}): ProductOnLine => ({
  productId: `p${n}`, variantId: `00000000-0000-4000-8000-00000000000${n}`, name: `Item ${n}`, unitName: "bag", pieceName: null, packSize: null,
  whole: true, pieceWhole: true, tracksExpiry: false, gstRate: "5.00", sell: "125.00", cost: "100.00", ...o,
});
const filled = (o: Partial<Draft> = {}): Draft => {
  const draft = { ...blankDraft("purchase", TODAY, "00000000-0000-4000-8000-000000000099"), billNo: "1187", ...o };
  const { lines, key } = addLine(draft.lines, product(1));
  return { ...draft, lines: lines.map((l) => (l.key === key ? { ...l, qty: "10", price: "120" } : l)) };
};
const opts = { cost: true, today: TODAY };

describe("addLine", () => {
  it("adds one more to a product's line on a scan, and a second line when picked", () => {
    const first = addLine([], product(1), true).lines;
    const again = addLine(first, product(1), true).lines;
    expect([again.length, again[0]!.qty]).toEqual([1, "2"]);
    expect(addLine(again, product(1)).lines.map((l) => l.qty)).toEqual(["2", "1"]);
    expect(addLine(again, product(2), true).lines.map((l) => l.qty)).toEqual(["2", "1"]);
  });
});

describe("draftBody", () => {
  it("sends the draft as the API takes it", () => {
    const made = draftBody(filled({ charges: "500", typedTotal: "1760.00" }), opts);
    expect(made.errors).toEqual({});
    expect(made.body).toMatchObject({
      kind: "purchase", billNo: "1187", billState: "has", billDate: TODAY, pricesWithGst: false, discount: null, charges: "500.00", typedTotal: "1760.00",
      lines: [{ qty: "10", inPieces: false, price: "120.00", gstRate: "5.00", expiryDate: null }],
    });
  });

  it("leaves every price out without items.cost", () => {
    const body = draftBody(filled({ charges: "500", typedTotal: "9" }), { cost: false, today: TODAY }).body!;
    expect(JSON.stringify(body)).not.toMatch(/price"|charges|discount|typedTotal/);
  });

  it("says whether there is a bill, and asks for what is missing", () => {
    expect(draftBody(filled({ billNo: "", later: true }), opts).body).toMatchObject({ billState: "later", billNo: "" });
    expect(draftBody(filled({ billNo: "x", noBill: true }), opts).body).toMatchObject({ billState: "none", billNo: "" });
    expect(Object.keys(draftBody(filled({ billNo: "", supplierId: "" }), opts).errors)).toEqual(["supplierId", "billNo"]);
    const none = draftBody(blankDraft("made", TODAY), opts);
    expect(Object.keys(none.errors)).toEqual(["lines"]);
  });

  it("sends goods made here without supplier or bill", () => {
    const draft = { ...blankDraft("made", TODAY), lines: addLine([], product(1)).lines };
    expect(Object.keys(draftBody(draft, opts).body!).sort()).toEqual(["billDate", "kind", "lines", "note"]);
  });

  it("names the line that is wrong, and lets a passed date stay on a line that had it", () => {
    const draft = filled();
    const line = draft.lines[0]!;
    const wrong = { ...draft, lines: [{ ...line, qty: "1.5" }] };
    expect(draftBody(wrong, opts).errors).toEqual({ [`line:${line.key}`]: "Enter a whole number for Item 1." });
    const past = { ...line, product: product(1, { tracksExpiry: true }), expiryDate: "2026-01-01" };
    expect(Object.keys(draftBody({ ...draft, lines: [past] }, opts).errors)).toEqual([`line:${line.key}`]);
    expect(draftBody({ ...draft, lines: [{ ...past, lineNo: 1, wasExpiry: "2026-01-01" }] }, opts).body!.lines[0]).toMatchObject({ lineNo: 1, expiryDate: "2026-01-01" });
  });
});

describe("totalsOf", () => {
  it("comes from purchaseTotals, with what their bill says, and is not final while a price is missing", () => {
    const draft = filled({ charges: "500", typedTotal: "1760" });
    const sums = totalsOf(draft);
    expect([sums.sum, sums.owed, sums.rounding, sums.final, sums.off]).toEqual([176000n, 176000n, 0n, true, false]);
    expect(totalsOf({ ...draft, typedTotal: "1700" }).off).toBe(true);
    const half = { ...draft, typedTotal: "", lines: addLine(draft.lines, product(2)).lines };
    expect([totalsOf(half).final, totalsOf(half).sum]).toEqual([false, 176000n]);
  });
});

describe("costCheck", () => {
  const line = (o: Partial<ProductOnLine> = {}, patch = {}) => ({ ...addLine([], product(1, o)).lines[0]!, qty: "10", price: "120", ...patch });
  const check = (l: ReturnType<typeof line>, costWithGst: boolean, pricesIncludeGst: boolean) =>
    costCheck(l, totalsOf({ ...blankDraft("made", TODAY), lines: [{ ...l, gstRate: "0" }] }).lines[0]!.value, { costWithGst, pricesIncludeGst });

  it("shows a cost that went up, beside the selling price", () => {
    expect(check(line(), true, true)).toEqual({ was: "100.00", now: "120.00", sell: "125.00", compared: "125.00" });
  });

  it("compares on the basis of the cost, and speaks when the price no longer covers it", () => {
    expect(check(line({ cost: "120.00" }), false, true)).toEqual({ was: "120.00", now: "120.00", sell: "125.00", compared: "119.05" });
    expect(check(line({ cost: "120.00" }), true, false)).toBeNull();
    expect(check(line({ cost: null, sell: "115.00" }), true, true)).toEqual({ was: null, now: "120.00", sell: "115.00", compared: "115.00" });
  });

  it("is per pack for a line in pieces", () => {
    const l = line({ packSize: "12", pieceName: "pc", cost: "100.00" }, { inPieces: true, qty: "24", price: "10" });
    expect(check(l, true, true)?.now).toBe("120.00");
  });
});

describe("figuresChanged", () => {
  it("is about quantities, prices, discount and charges, not the note", () => {
    const draft = filled();
    expect(figuresChanged(draft, { ...draft, note: "x", billNo: "2" })).toBe(false);
    expect(figuresChanged(draft, { ...draft, charges: "1" })).toBe(true);
    expect(figuresChanged(draft, { ...draft, lines: [{ ...draft.lines[0]!, qty: "9" }] })).toBe(true);
    expect(figuresChanged(draft, { ...draft, lines: [] })).toBe(true);
  });
});

describe("while a GST rate is half typed", () => {
  it("adds up without it and never throws", () => {
    const draft = filled();
    for (const gstRate of ["12.", "5%", ".", "-", "1.234"]) expect(totalsOf({ ...draft, lines: [{ ...draft.lines[0]!, gstRate }] }).owed).toBe(120000n);
  });
});

describe("paidNow", () => {
  const bill = (id: string, billDate: string, amount: string, left = amount) => ({ purchaseId: id, billDate, amount, left });
  const older = bill("a", "2026-12-01", "42000.00");

  it("puts what is paid on the new bill first, and the rest on other bills and ahead", () => {
    expect(paidNow({ advance: "0.00", bills: [older] }, 197200n, TODAY, "500")).toEqual({ left: 147200n, others: 0n, ahead: 0n });
    expect(paidNow({ advance: "0.00", bills: [older] }, 197200n, TODAY, "5000")).toEqual({ left: 0n, others: 302800n, ahead: 0n });
    expect(paidNow({ advance: "0.00", bills: [] }, 197200n, TODAY, "5000")).toEqual({ left: 0n, others: 0n, ahead: 302800n });
  });

  it("takes an advance off what is left", () => {
    expect(paidNow({ advance: "500.00", bills: [] }, 197200n, TODAY, "100")).toEqual({ left: 137200n, others: 0n, ahead: 0n });
  });

  it("says nothing for an unfinished amount, or for a bill dated before one already part paid", () => {
    expect(paidNow({ advance: "0.00", bills: [] }, 197200n, TODAY, "12.")).toBeNull();
    expect(paidNow({ advance: "0.00", bills: [bill("a", "2026-12-20", "100.00", "0.00")] }, 197200n, "2026-12-10", "100")).toBeNull();
  });
});
