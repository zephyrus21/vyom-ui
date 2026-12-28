// How a report's cells read, by the column's kind. Numbers arrive as decimal strings and go to Intl as text.
import { monthText } from "@/lib/attendance.ts";
import { moneyText } from "@/lib/money.ts";
import { dayText } from "@/lib/receipt-text.ts";
import type { Cell, Column, ReportAnswer } from "@/shared/report-schemas.ts";

const NUMBER = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 3 });
const number = (value: string | number) => NUMBER.format(value as number);

export function cellText(value: Cell, kind: Column["kind"], currency: string): string {
  if (value === null) return "";
  const text = String(value);
  if (kind === "money") return text.startsWith("-") ? `-${moneyText(text.slice(1), currency)}` : moneyText(text, currency);
  if (kind === "qty" || kind === "count") return number(value);
  if (kind === "percent") return `${number(value)}%`;
  if (kind === "date") return dayText(text);
  if (kind === "time") return `${dayText(text.slice(0, 10))}, ${text.slice(11)}`;
  return text;
}

export const isFigure = (kind: Column["kind"]) => kind === "money" || kind === "qty" || kind === "count" || kind === "percent";

/** The dates a report is of. One without a choice of dates is of the moment it was made. */
export function datesText({ from, to, month }: ReportAnswer): string {
  if (from && to) return from === to ? dayText(from) : `${dayText(from)} to ${dayText(to)}`;
  return month ? monthText(month) : "As of now";
}

export const madeText = (answer: ReportAnswer) => `Made ${cellText(answer.madeAt, "time", "")}`;

export function shownText({ rows, more, total }: ReportAnswer["tables"][number]): string | null {
  return more > 0 ? `Showing ${number(rows.length)} of ${number(rows.length + more)}${total ? ", the totals are of all" : ""}.` : null;
}
