import { dayText } from "@/lib/receipt-text.ts";

const format = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

/** A day as it is said: "today", "24 Dec", and with its year where that is another. */
export function shortDate(day: string, today: string): string {
  if (day === today) return "today";
  return day.slice(0, 4) === today.slice(0, 4) ? format.format(new Date(`${day}T00:00:00Z`)) : dayText(day);
}
