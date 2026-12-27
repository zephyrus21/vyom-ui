// Words and rights of the Staff screens.
import type { z } from "zod";
import { dayText, money } from "@/lib/receipt-text.ts";
import { hasPermission, type Access } from "@/shared/permissions.ts";
import type { personListResponse, personResponse } from "@/shared/staff-schemas.ts";

export type PersonRow = z.infer<typeof personListResponse>["people"][number];
export type Rate = NonNullable<PersonRow["rate"]>;
// The four lists of GET /people/:id below the person: each is there only with its right.
export type Payslip = { id: string; number: string; kind: "monthly" | "daily" | "correction"; from: string | null; to: string | null; madeAt: string; toPay: string; takenBack: string; undone: boolean };
export type Payment = { id: string; number: string; kind: "pay" | "advance" | "back"; paidOn: string; amount: string; toAdvance?: string; ways: string[]; note: string; undone: boolean };
export type LetGo = { id: string; amount: string; onDate: string; note: string; undone: boolean };
export type PersonDetail = z.infer<typeof personResponse> & { payslips?: Payslip[]; payments?: Payment[]; advancesLetGo?: LetGo[]; older?: boolean };

// `mayTouchPay` is false for one's own record, unless one is the Owner.
type Theirs = Pick<PersonRow, "mayTouchPay">;
export const maySetPay = (who: Access, p: Theirs) => p.mayTouchPay && hasPermission(who, "salary.edit") && hasPermission(who, "salary.view");
export const mayPay = (who: Access, p: Theirs) => p.mayTouchPay && hasPermission(who, "salary.pay") && hasPermission(who, "salary.view");
export const mayGiveAdvance = (who: Access, p: Theirs) =>
  p.mayTouchPay && hasPermission(who, "advance.approve") && (hasPermission(who, "advance.view") || hasPermission(who, "salary.view"));

/** Where a first pay starts: the first day, or this month's 1st for someone who was there before. */
export const payStart = (firstDay: string, today: string) => (firstDay > `${today.slice(0, 8)}01` ? firstDay : `${today.slice(0, 8)}01`);

export function payText(rate: Rate, currency: string): string {
  const amount = money(rate.amount, currency);
  if (rate.kind === "daily") return `${amount} a day, shop holidays ${rate.holidaysPaid ? "paid" : "not paid"}`;
  const off = Number(rate.daysOff);
  return `${amount} a month, ${off === 0 ? "no paid days off" : `${off} paid ${off === 1 ? "day" : "days"} off`}`;
}

/** What a pay starting on `from` does to those there are (oldest first). Null: nothing to say. */
export function rateNote(rates: Rate[], from: string, currency: string): string | null {
  if (from === "") return null;
  const named = (r: Rate) => `${money(r.amount, currency)} a ${r.kind === "daily" ? "day" : "month"}`;
  const same = rates.find((r) => r.from === from);
  if (same) return `Replaces ${named(same)} from ${dayText(from)}.`;
  const before = rates.filter((r) => r.from < from).at(-1);
  const after = rates.find((r) => r.from > from);
  if (!before) return after ? `Counts until ${named(after)} starts on ${dayText(after.from)}.` : null;
  return `Follows ${named(before)} from ${dayText(before.from)}.${after ? ` ${named(after)} still starts on ${dayText(after.from)}.` : ""}`;
}

export const MARK_TEXT = { present: "Present", half: "Half day", off: "Day off", holiday: "Holiday" } as const;
