// The dashboard's dates, counts and comparisons in words.
import { paiseOf } from "@/components/feature/customers/PaymentForm.tsx";
import type { Period } from "@/components/ui/PeriodPicker.tsx";
import { periodText } from "@/lib/cashbook.ts";
import { money } from "@/lib/receipt-text.ts";
import { formatSignedMoney, parseQty } from "@/shared/decimal.ts";

const format = (day: string, options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-GB", { ...options, timeZone: "UTC" }).format(new Date(`${day}T00:00:00Z`));
/** "December 2026", of a month or a day in it. */
export const monthText = (month: string) => format(`${month.slice(0, 7)}-01`, { month: "long", year: "numeric" });
/** "1 Dec" */
export const shortDay = (day: string) => format(day, { day: "numeric", month: "short" });
/** "Wed" */
export const shortWeekday = (day: string) => format(day, { weekday: "short" });
/** "Tuesday 1 December" */
export const fullDay = (day: string) => `${format(day, { weekday: "long" })} ${format(day, { day: "numeric", month: "long" })}`;
/** "Tuesday" */
export const weekday = (day: string) => format(day, { weekday: "long" });
/** 9 → "9 am", 13 → "1 pm" */
export const hourText = (hour: number) => `${hour % 12 || 12} ${hour < 12 ? "am" : "pm"}`;
export const shortMonth = (day: string) => format(day, { month: "short", year: "numeric" });

/** The day `n` days before. */
export const dayBefore = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10);

export function periodWords(period: Period, today: string): string {
  if (period.kind === "today" && period.from === today) return "today";
  if (period.kind === "month") return monthText(period.from);
  return periodText(period.from, period.to, today);
}

/** When the figures compared with were sold, after "nothing was sold" or "Compared with". */
export function beforeWords(period: Period, today: string): { when: string; what: string } {
  if (period.kind === "month") {
    const last = dayBefore(period.from, 1);
    const month = format(last, { month: "long" });
    return { when: `on the same days of ${month}`, what: `the same days of ${month}` };
  }
  if (period.kind === "today" && period.from === today) return { when: "yesterday", what: "yesterday" };
  const days = (Date.parse(period.to) - Date.parse(period.from)) / 86_400_000 + 1;
  return days === 1 ? { when: "on the day before", what: "the day before" } : { when: `in the ${days} days before`, what: `the ${days} days before` };
}

/** What the large figure of the dashboard is: "Sold today, Wed 30 Dec". */
export function soldWords(period: Period, today: string, short: boolean): string {
  if (period.kind === "today" && period.from === today) return short ? "Sold today" : `Sold today, ${shortWeekday(today)} ${shortDay(today)}`;
  if (period.kind === "week") return "Sold in 7 days";
  if (period.kind === "month") return `Sold in ${monthText(period.from)}`;
  return `Sold, ${periodText(period.from, period.to, today)}`;
}

/** "₹6,150 more than yesterday" */
export function differenceWords(now: string, before: string | null, period: Period, today: string, currency: string): string {
  const { when, what } = beforeWords(period, today);
  if (before === null) return `Nothing was sold ${when}`;
  const diff = paiseOf(now) - paiseOf(before);
  return diff === 0n ? `Same as ${what}` : `${money(formatSignedMoney(diff < 0n ? -diff : diff), currency)} ${diff > 0n ? "more" : "less"} than ${what}`;
}

/** The change between two sums in whole percents, or null where there is nothing to divide by. */
export function percentChange(now: bigint, before: bigint): number | null {
  return before <= 0n ? null : Math.round((Number(now - before) / Number(before)) * 100);
}

// The screen knows only the person's own branches: just the Owner's are surely all of the shop's.
export const allBranches = (role: string) => (role === "Owner" ? "All branches" : "All your branches");

const COUNT = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 3 });
export const countText = (n: number | string) => COUNT.format(n as number);

/** Who owes udhaar: the same words on the card and in the strip. */
export const udhaarWords = (customers: number) =>
  customers === 0 ? "No customer owes udhaar." : `Owed by ${customers === 1 ? "1 customer" : `${countText(customers)} customers`}, in the whole shop.`;

export const isZero = (amount: string) => !/[1-9]/.test(amount);
export const negated = (amount: string) => formatSignedMoney(-paiseOf(amount));
export { paiseOf };

// "120.5" and, below zero, "-2": as thousandths.
const thousandths = (qty: string) => (qty.startsWith("-") ? -parseQty(qty.slice(1)) : parseQty(qty));

/** How a figure stands to the one before. A percentage only where there is something to divide by. */
function compared(now: bigint, before: bigint, shown: string): string {
  if (now === before) return `Same as before: ${shown}`;
  if (before <= 0n) return `Before: ${shown}`;
  // In tenths of a percent, so that a small change is not "0%".
  const tenths = ((now > before ? now - before : before - now) * 1000n) / before;
  const percent = tenths < 10n ? "less than 1" : String((tenths + 5n) / 10n);
  return `${now > before ? "Up" : "Down"} ${percent}% from ${shown}`;
}
export const moneyCompared = (now: string, before: string, currency: string) => compared(paiseOf(now), paiseOf(before), money(before, currency));
export const countCompared = (now: number | string, before: number | string) => compared(thousandths(String(now)), thousandths(String(before)), countText(before));
