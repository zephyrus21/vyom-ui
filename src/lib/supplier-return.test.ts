import { describe, expect, it } from "vitest";
import type { PurchaseDetail } from "@/lib/purchase-form.ts";
import { goodsValue, restOf, returnLines, rowValues } from "@/lib/supplier-return.ts";

const line = (o: object = {}) => ({ lineNo: 1, name: "Tablets", qty: "3", inPieces: false, unitName: "box", pieceName: "pcs", packSize: "10", onHand: "30", total: "100.00", price: "33.33", ...o }) as PurchaseDetail["lines"][number];
const ret = (qty: string, value: string, o: object = {}) => ({ id: value, number: qty, onDate: "2026-12-26", branchName: "Main", settle: "less" as const, undone: false, undoneReason: "", lines: [{ lineNo: 1, qty, inPieces: true, arrived: "0", givenUp: "0", value }], ...o });
const purchase = (returns: PurchaseDetail["returns"] = [], lines = [line()]) => ({ lines, returns }) as PurchaseDetail;

describe("the value of returned goods", () => {
  it("adds up to the line to the paisa over several returns, packs and pieces", () => {
    const first = goodsValue(purchase(), [{ lineNo: 1, pieces: 10_000n }])!;
    const second = goodsValue(purchase([ret("10", "33.33")]), [{ lineNo: 1, pieces: 10_000n }])!;
    const third = goodsValue(purchase([ret("10", "33.33"), ret("10", "33.34")]), [{ lineNo: 1, pieces: 10_000n }])!;
    expect([first, second, third]).toEqual([3333n, 3334n, 3333n]);
    expect(goodsValue(purchase([ret("10", "33.33", { undone: true, undoneReason: "" })]), [{ lineNo: 1, pieces: 10_000n }])).toBe(3333n);
  });

  it("uses what the server stored for a saved return, also after an earlier one was undone", () => {
    const rows = [ret("10", "33.33", { undone: true, undoneReason: "" }), ret("10", "33.34")];
    expect(rowValues(purchase(rows), "33.34")).toEqual([3334n]);
    expect(goodsValue(purchase(rows), [{ lineNo: 1, pieces: 20_000n }])).toBe(6666n);
    const part = ret("30", "100.00", { settle: "replacement", lines: [{ lineNo: 1, qty: "30", inPieces: true, arrived: "10", givenUp: "0", value: "100.00" }] });
    expect(rowValues(purchase([part]), "100.00", true)).toEqual([10_000n - 3333n]);
  });

  it("is not known while a price is missing", () => {
    expect(goodsValue(purchase([], [line({ price: null, total: "0.00" })]), [{ lineNo: 1, pieces: 1000n }])).toBeNull();
  });
});

describe("what goes back", () => {
  it("takes packs or pieces up to what is on hand", () => {
    const p = purchase([], [line({ onHand: "25" })]);
    expect(returnLines(p, { 1: { qty: "2", inPieces: false } })).toEqual({ errors: {}, lines: [{ lineNo: 1, qty: "2", inPieces: false }], picks: [{ lineNo: 1, pieces: 20_000n }] });
    expect(returnLines(p, { 1: { qty: "3", inPieces: false } }).errors).toEqual({ 1: "At most 2 box + 5 pcs of Tablets can go back." });
    expect(returnLines(p, { 1: { qty: "1.5", inPieces: true } }).errors).toEqual({ 1: "Enter a whole number for Tablets." });
    expect(returnLines(p, {}).errors).toEqual({ 0: "Enter how much of at least one product goes back." });
  });

  it("takes what came as a replacement like the line's other goods", () => {
    const p = purchase([], [line({ onHand: "0", replacementOnHand: "20" })]);
    expect(returnLines(p, { 1: { qty: "2", inPieces: false } }).errors).toEqual({});
    expect(returnLines(p, { 1: { qty: "3", inPieces: false } }).errors).toEqual({ 1: "At most 2 box of Tablets can go back." });
  });

  it("leaves to come what has neither arrived nor been given up", () => {
    expect(restOf({ lineNo: 1, qty: "10", inPieces: true, arrived: "4", givenUp: "1" })).toBe(5000n);
  });
});
