// Words the pay screens share.
import type { ReactNode } from "react";
import type { ApiError } from "@/lib/api.ts";
import { dayText } from "@/lib/receipt-text.ts";

export const wrap = "[overflow-wrap:anywhere]";

export const monthText = (month: string) => new Date(`${month}-01T00:00:00Z`).toLocaleDateString("en-IN", { timeZone: "UTC", month: "long", year: "numeric" });

/** "December 2026" for a whole month, else "20 Dec 2026 – 26 Dec 2026", or one day. */
export function periodText(from: string, to: string): string {
  const nextDay = new Date(Date.parse(to) + 86_400_000).getUTCDate();
  if (from.endsWith("-01") && from.slice(0, 7) === to.slice(0, 7) && nextDay === 1) return monthText(from.slice(0, 7));
  return from === to ? dayText(from) : `${dayText(from)} – ${dayText(to)}`;
}

/** "1.5" days -> "1½". */
export const halfText = (days: string) => days.replace(/^0\.50*$/, "½").replace(/\.50*$/, "½").replace(/\.0+$/, "");

export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** "1½ days off beyond 4". */
export const beyondText = (beyond: string, paidOff: string) => `${halfText(beyond)} ${Number(beyond) > 1 ? "days" : "day"} off beyond ${halfText(paidOff)}`;

// A question of the API, with its amounts written as the screen writes them.
export function askText(failure: ApiError, m: (amount: string) => string): string | undefined {
  const d = (failure.details ?? {}) as { due?: string; advance?: string; month?: string };
  if (failure.code === "MORE_THAN_DUE" && d.due && d.advance) return `Only ${m(d.due)} is due, so ${m(d.advance)} would be an advance. Pay anyway?`;
  if (failure.code === "BIG_ADVANCE" && d.advance) {
    return `That makes ${m(d.advance)} of advances, more than one month's pay${d.month ? ` of ${m(d.month)}` : ""}. Give it anyway?`;
  }
  return undefined;
}

// A label and its amount on one line; a long label wraps, an amount never breaks.
export function Line({ label, value, strong = false }: { label: ReactNode; value: string; strong?: boolean }) {
  return (
    <div className={`flex flex-wrap items-baseline justify-between gap-x-3 ${strong ? "text-[17px] font-bold" : ""}`}>
      <span className={`min-w-0 ${wrap}`}>{label}</span>
      <span className="num ml-auto whitespace-nowrap">{value}</span>
    </div>
  );
}
