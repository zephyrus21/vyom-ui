// What the return form holds, and what it is worth. All sums are returns.ts's own.
import type { BillPoints } from "@/shared/loyalty.ts";
import { formatQty, parseMoney, parseQty } from "@/shared/decimal.ts";
import type { ReturnState } from "@/shared/return-schemas.ts";
import { returnFigures, settle } from "@/shared/returns.ts";
import { wholeUnits } from "@/shared/stock-rules.ts";

export type ReturnStateLine = ReturnState["lines"][number];
// Per line number: the quantity as typed, and the choice between stock and loss once it was made.
export type Picked = Record<number, { qty: string; sellable?: boolean }>;
export type Chosen = { lineNo: number; qty: string; sellable: boolean; line: ReturnStateLine; thousandths: bigint };

export function readQty(line: ReturnStateLine, text: string): { qty: bigint; problem: string | null } {
  let qty: bigint;
  try {
    qty = parseQty(text.trim() || "0");
  } catch {
    return { qty: 0n, problem: "Enter a number such as 2." };
  }
  if (line.whole && !wholeUnits(qty)) return { qty: 0n, problem: `Enter a whole number of ${line.unitName}.` };
  if (qty > parseQty(line.left)) return { qty: 0n, problem: `Only ${line.left} ${line.unitName} can still come back.` };
  return { qty, problem: null };
}

export function stepQty(line: ReturnStateLine, text: string, by: 1 | -1): string {
  const next = readQty(line, text).qty + BigInt(by) * 1_000n;
  const left = parseQty(line.left);
  return formatQty(next < 0n ? 0n : next > left ? left : next);
}

// Goods of a passed date start on "Can't be sold again".
export const sellableOf = (line: ReturnStateLine, picked: Picked[number] | undefined): boolean => picked?.sellable ?? line.passedDate === null;

export function chosenOf(state: ReturnState, picked: Picked): { lines: Chosen[]; problems: Record<number, string> } {
  const lines: Chosen[] = [];
  const problems: Record<number, string> = {};
  for (const line of state.lines) {
    const typed = picked[line.lineNo];
    const { qty, problem } = readQty(line, typed?.qty ?? "");
    if (problem !== null) problems[line.lineNo] = problem;
    else if (qty > 0n) lines.push({ lineNo: line.lineNo, qty: formatQty(qty), sellable: sellableOf(line, typed), line, thousandths: qty });
  }
  return { lines, problems };
}

// What returnFigures takes, from the state the API sent. `back` names lines by their numbers.
export function figuresOf(state: ReturnState, back: { lineNo: number; qty: bigint }[]) {
  const m = (text: string) => parseMoney(text);
  const bill = {
    lines: state.lines.map((l) => ({
      qty: parseQty(l.sold),
      back: parseQty(l.back),
      out: {
        amount: m(l.figures.amount),
        lineDiscount: m(l.figures.lineDiscount),
        billDiscount: m(l.figures.billDiscount),
        taxable: m(l.figures.taxable),
        cgst: m(l.figures.cgst),
        sgst: m(l.figures.sgst),
        igst: m(l.figures.igst),
        total: m(l.figures.total),
      },
    })),
    total: m(state.total),
    short: m(state.short),
    rounded: state.rounded,
    goodsBack: m(state.goodsBack),
    valueBack: m(state.valueBack),
  };
  const s = state.standing;
  const standing = { open: m(s.open), accountPaid: m(s.accountPaid), counterPaid: m(s.counterPaid), otherOpen: m(s.otherOpen) };
  const figures = returnFigures(
    bill,
    back.map((b) => ({ index: state.lines.findIndex((l) => l.lineNo === b.lineNo), qty: b.qty })),
  );
  return { bill, figures, standing };
}

/** `cut`: what the goods are worth above `value`, because the shop let it go when it sold them. */
export function worthOf(state: ReturnState, chosen: Chosen[]) {
  const { figures, standing } = figuresOf(
    state,
    chosen.map((c) => ({ lineNo: c.lineNo, qty: c.thousandths })),
  );
  return { value: figures.value, cut: figures.goods - figures.value, ...settle(figures.value, standing, 0n) };
}

/** A return state's points as returnPoints takes them. */
export const billPointsOf = (had: NonNullable<ReturnState["loyalty"]>): BillPoints => ({ ...had, earnPer: parseMoney(had.earnPer), paid: parseMoney(had.paid) });
