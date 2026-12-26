// Returning goods to a supplier: what is typed for it and the figures shown. The value of goods is returnValue's.
import type { z } from "zod";
import type { PurchaseDetail } from "@/lib/purchase-form.ts";
import { countText } from "@/lib/purchase-form.ts";
import { normalizedQty } from "@/lib/stock-form.ts";
import { divideRound, formatQty, parseMoney, parseQty } from "@/shared/decimal.ts";
import { positiveQuantity } from "@/shared/product-schemas.ts";
import type { returnArrivedBody, supplierReturnSaved } from "@/shared/purchase-schemas.ts";
import { returnValue } from "@/shared/purchases.ts";
import { wholeUnits } from "@/shared/stock-rules.ts";

export type ReturnRow = PurchaseDetail["returns"][number];
export type Settle = ReturnRow["settle"];
export type ReturnAnswer = z.infer<typeof supplierReturnSaved>;
type ReturnLineBody = z.input<typeof returnArrivedBody>["lines"][number];

export const SETTLE_TEXT: Record<Settle, string> = { less: "Less to pay", money: "Money back", replacement: "Replacement" };

type Line = PurchaseDetail["lines"][number];
type Pick = { lineNo: number; pieces: bigint };

export const lineOf = (p: PurchaseDetail, lineNo: number): Line => p.lines.find((l) => l.lineNo === lineNo)!;
/** A quantity of a line in what `onHand` counts: pieces where the product has a pack size. */
export const piecesOf = (line: Line, qty: bigint, inPieces: boolean): bigint => (line.packSize === null || inPieces ? qty : (qty * parseQty(line.packSize)) / 1000n);
export const piecesText = (line: Line, pieces: bigint): string => countText(formatQty(pieces), line);

/** What of a replacement is still to come, in the unit of its line. */
export const restOf = (l: ReturnRow["lines"][number]): bigint => parseQty(l.qty) - parseQty(l.arrived) - parseQty(l.givenUp);

/** What can go back of a line: its own goods and what came as a replacement, in what `onHand` counts. */
export const returnable = (line: Line): bigint => parseQty(line.onHand) + parseQty(line.replacementOnHand ?? "0");

// What already went back of a line, and what the server stored that as being worth.
function returned(p: PurchaseDetail, lineNo: number): { qty: bigint; value: bigint } {
  const line = lineOf(p, lineNo);
  const rows = p.returns.filter((r) => !r.undone).flatMap((r) => r.lines.filter((l) => l.lineNo === lineNo));
  return { qty: rows.reduce((sum, l) => sum + piecesOf(line, parseQty(l.qty), l.inPieces), 0n), value: rows.reduce((sum, l) => sum + parseMoney(l.value ?? "0"), 0n) };
}

/** What was paid for goods that would go back now; null while a price of them is missing. */
export function goodsValue(p: PurchaseDetail, picks: Pick[]): bigint | null {
  let sum = 0n;
  for (const pick of picks) {
    const line = lineOf(p, pick.lineNo);
    if (line.price == null || line.total === undefined) return null;
    sum += returnValue(parseMoney(line.total), piecesOf(line, parseQty(line.qty), line.inPieces), returned(p, pick.lineNo), pick.pieces);
  }
  return sum;
}

/** The value of each line of a saved return, or with `rest` of what of it is still to come. */
export function rowValues(p: PurchaseDetail, returnId: string, rest = false): (bigint | null)[] {
  return p.returns.find((r) => r.id === returnId)!.lines.map((l) => {
    if (l.value === undefined) return null;
    const value = parseMoney(l.value);
    // What has not arrived, as the API works it out: the line's value less the share of what did.
    return rest ? value - divideRound(value * parseQty(l.arrived), parseQty(l.qty)) : value;
  });
}

export type Typed = Record<number, { qty: string; inPieces: boolean }>;

/**
 * The typed quantities of a return or an arrival, each at most `max` (in pieces; `maxText` says it). `errors` by line
 * number, 0 for the whole form.
 */
export function typedLines(
  p: PurchaseDetail,
  typed: Typed,
  max: (line: Line) => bigint,
  maxText: (name: string, amount: string) => string,
  none: string,
): { errors: Record<number, string>; lines: ReturnLineBody[]; picks: Pick[] } {
  const errors: Record<number, string> = {};
  const lines: ReturnLineBody[] = [];
  const picks: Pick[] = [];
  for (const line of p.lines) {
    const t = typed[line.lineNo];
    if (!t || t.qty.trim() === "") continue;
    const qty = positiveQuantity.safeParse(normalizedQty(t.qty));
    if (!qty.success) errors[line.lineNo] = `Enter a quantity for ${line.name}.`;
    else if (line.packSize !== null && !wholeUnits(parseQty(qty.data))) errors[line.lineNo] = `Enter a whole number for ${line.name}.`;
    else {
      const pieces = piecesOf(line, parseQty(qty.data), t.inPieces);
      if (pieces > max(line)) errors[line.lineNo] = maxText(line.name, piecesText(line, max(line)));
      lines.push({ lineNo: line.lineNo, qty: qty.data, inPieces: t.inPieces });
      picks.push({ lineNo: line.lineNo, pieces });
    }
  }
  if (lines.length === 0 && Object.keys(errors).length === 0) errors[0] = none;
  return { errors, lines, picks };
}

export const returnLines = (p: PurchaseDetail, typed: Typed) =>
  typedLines(p, typed, returnable, (name, amount) => `At most ${amount} of ${name} can go back.`, "Enter how much of at least one product goes back.");
