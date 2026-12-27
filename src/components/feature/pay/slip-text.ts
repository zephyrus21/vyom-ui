// What a payslip says on paper and in the WhatsApp text, so the two cannot disagree. Figures are the stored ones.
import type { z } from "zod";
import { dayText, joined, money, plain } from "@/lib/receipt-text.ts";
import { MARK_TEXT } from "@/lib/staff.ts";
import { parseMoney } from "@/shared/decimal.ts";
import type { Me } from "@/shared/schemas.ts";
import type { myPayslipResponse } from "@/shared/staff-schemas.ts";
import { todayIn } from "@/shared/stock-rules.ts";
import { beyondText, halfText, periodText, plural } from "./words.tsx";

/** The payslip of one's own page has no `later` and `settled`; the paper shows neither. */
export type Slip = z.infer<typeof myPayslipResponse>;
export type SlipRow = { label: string; value: string; strong?: boolean; notes?: string[] };

// Signed text such as "-0.35"; zero is left out.
const some = (amount: string) => /[1-9]/.test(amount);
const short = (day: string) => dayText(day).replace(/ \d{4}$/, "");

export const slipPeriod = (s: Slip) => (s.from !== null && s.to !== null ? periodText(s.from, s.to) : "Corrections");

/** The days by mark, and for daily pay the pay of a day. None on a payslip of corrections. */
export function dayLines(s: Slip, currency: string): string[] {
  if (s.kind === "correction") return [];
  const f = s.facts;
  const rates = s.rates.filter((r) => r.kind === "daily").map((r, i) => `${money(r.amount, currency)} a day${i > 0 ? ` from ${dayText(r.from)}` : ""}`);
  return [
    ...(s.kind === "daily" && rates.length > 0 ? [`Daily pay: ${rates.join(", ")}`] : []),
    `Present ${f.present} · Half days ${f.half} · Days off ${f.off} · Holidays ${f.holiday}`,
    ...(s.kind === "monthly" ? [`Paid days off: ${halfText(f.paidOff)}`] : []),
    ...(f.unmarked > 0 ? [`${plural(f.unmarked, "day")} not marked: ${s.kind === "daily" ? "not paid" : "paid"}`] : []),
  ];
}

/** From the salary to what there is to pay, which is the last row. */
export function payslipRows(s: Slip, currency: string): SlipRow[] {
  const rows: SlipRow[] = [];
  const add = (label: string, amount: string, more: Partial<SlipRow> = {}) => rows.push({ label, value: money(amount, currency), ...more });
  if (s.kind === "monthly") {
    add("Salary", s.facts.salary);
    if (some(s.facts.deduction)) add(beyondText(s.facts.beyond, s.facts.paidOff), `-${s.facts.deduction}`);
  }
  if (s.kind === "daily") add("Pay for the days", s.facts.earned);
  for (const line of s.lines) {
    if (line.kind !== "correction") {
      add(line.reason, line.amount);
      continue;
    }
    const of = s.corrections.find((c) => c.payslipId === line.forPayslipId);
    const changed = (of?.why ?? []).map((w) => `${short(w.day)}: ${w.was ? MARK_TEXT[w.was] : "Not marked"} → ${w.now ? MARK_TEXT[w.now] : "Not marked"}`);
    add([`Correction for ${of ? periodText(of.from, of.to) : "an earlier payslip"}`, line.number, line.reason].filter(Boolean).join(" · "), line.amount, {
      notes: of ? (changed.length > 0 ? [`Changed since payslip ${of.number}:`, ...changed] : [`No mark differs from payslip ${of.number}`]) : [],
    });
  }
  if (some(s.rounding)) add("Rounding", s.rounding);
  if (some(s.takenBack)) {
    add("Total", s.total);
    add("Advance taken back", `-${s.takenBack}`);
  }
  if (some(s.takenBack) || some(s.advanceLeft)) add("Advance left after it", s.advanceLeft);
  add("To pay", s.toPay, { strong: true });
  return rows;
}

export const inRupees = (s: Slip, currency: string) => (currency === "₹" ? parseMoney(s.toPay) : null);

/** What was paid by the day of printing; null on an undone payslip, which says so instead. */
export const paidRow = (s: Slip, { currency, timezone }: Pick<Me["shop"], "currency" | "timezone">): SlipRow | null =>
  s.undone ? null : { label: `Paid so far, on ${dayText(todayIn(timezone))}`, value: money(s.paid, currency) };

export const undoneText = (s: Slip, timezone: string): string | null =>
  s.undone ? `This payslip was undone on ${dayText(todayIn(timezone, new Date(s.undone.at)))}: ${s.undone.reason}` : null;

export function payslipText(s: Slip, shop: Pick<Me["shop"], "name" | "currency" | "timezone">): string {
  const paid = paidRow(s, shop);
  const undone = undoneText(s, shop.timezone);
  return joined([
    undone && plain(undone),
    plain(shop.name),
    `Payslip ${s.number}`,
    plain(s.name),
    slipPeriod(s),
    "",
    ...dayLines(s, shop.currency),
    ...payslipRows(s, shop.currency).map((r) => `${plain(r.label)}: ${r.value}`),
    paid && `${paid.label}: ${paid.value}`,
  ]);
}
