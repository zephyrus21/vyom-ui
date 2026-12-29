// What the cash book, expense and other screens share: the drawer's state here and the words for lines.
import { useCallback, useEffect, useState } from "react";
import type { z } from "zod";
import { api, ApiError, messageOf } from "@/lib/api.ts";
import { useBranch } from "@/lib/branch-store.ts";
import { dayText, money } from "@/lib/receipt-text.ts";
import type { cashHereResponse } from "@/shared/cashbook-schemas.ts";
import type { LineKind } from "@/shared/cashbook.ts";
import { todayIn } from "@/shared/stock-rules.ts";

export type CashHere = z.infer<typeof cashHereResponse>;

/**
 * A GET for this branch. `path` null asks nothing; a new `stamp` asks again. What is there stays while it is asked
 * again; another branch's or another path's answer is never given.
 */
export function useGet<T>(path: string | null, stamp = 0): { data: T | null; error: string | null; reload: () => void } {
  const branch = useBranch((state) => state.activeBranchId);
  const [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState<{ of: string; data: T } | null>(null);
  const [failed, setFailed] = useState<{ key: string; message: string } | null>(null);
  const of = `${branch} ${path}`;
  const key = `${of} ${stamp} ${attempt}`;
  useEffect(() => {
    if (path === null) return;
    let newest = true;
    api<T>("GET", path).then(
      (data) => newest && (setLoaded({ of, data }), setFailed(null)),
      (failure: unknown) => newest && setFailed({ key, message: messageOf(failure) }),
    );
    return () => {
      newest = false;
    };
  }, [path, of, key]);
  const reload = useCallback(() => setAttempt((n) => n + 1), []);
  return { data: loaded?.of === of ? loaded.data : null, error: failed?.key === key ? failed.message : null, reload };
}

/** GET /cashbook/here: today, when this drawer was last counted, the accounts. No amounts. `on` false asks nothing. */
export function useHere(on = true): { here: CashHere | null; error: string | null; reload: () => void } {
  const { data, error, reload } = useGet<CashHere>(on ? "/cashbook/here" : null);
  return { here: data, error, reload };
}

const WORDS: Record<Exclude<LineKind, "move" | "count">, string> = {
  bill: "Bill",
  cancel: "Bill cancelled",
  return: "Return",
  payment: "Udhaar paid back",
  reversal: "Udhaar payment reversed",
  refund: "Credit handed back",
  expense: "Expense",
  expense_undone: "Expense undone",
  supplier: "Supplier paid",
  supplier_undone: "Supplier payment undone",
  supplier_back: "Money back from supplier",
  supplier_back_undone: "Supplier return undone",
  staff_pay: "Staff pay",
  staff_pay_undone: "Staff pay undone",
  staff_advance: "Staff advance",
  staff_advance_undone: "Staff advance undone",
  staff_back: "Advance paid back",
  staff_back_undone: "Advance repayment undone",
  asset_sold: "Asset sold",
  asset_sold_undone: "Asset sale undone",
  owner_in: "Owner put in",
  loan_in: "Loan received",
  other_in: "Other income",
  owner_out: "Owner took out",
  loan_out: "Loan repaid",
  undo: "Undo",
  start: "Start",
  bank_difference: "Bank difference",
  already_counted: "Already counted",
};

/** What a line, or a sum of lines of one kind, is called. `amount` is signed decimal text. */
export function kindText(kind: LineKind, amount: string): string {
  const out = amount.startsWith("-");
  if (kind === "move") return out ? "Moved out" : "Moved in";
  if (kind === "count") return out ? "Missing" : "Extra";
  return WORDS[kind];
}

/** "+ ₹500" or "− ₹400". */
export const signedMoneyText = (amount: string, currency: string): string =>
  amount.startsWith("-") ? `− ${money(amount.slice(1), currency)}` : `+ ${money(amount, currency)}`;

/** A balance, which may be below zero: "− ₹50". */
export const balanceText = (amount: string, currency: string): string =>
  amount.startsWith("-") ? `− ${money(amount.slice(1), currency)}` : money(amount, currency);

/** What the dates of a filter cover, for a figure's label. "" is no date. */
export function periodText(from: string, to: string, today: string): string {
  if (from && to) return from !== to ? `${dayText(from)} – ${dayText(to)}` : from === today ? "Today" : dayText(from);
  if (from) return `From ${dayText(from)}`;
  return to ? `Up to ${dayText(to)}` : "All time";
}

export const DAY = 86_400_000;

/** "Thu 9:00 pm"; with the date when a weekday alone could be taken for this week's. */
export function countedAtText(at: string, timeZone: string, now: Date = new Date()): string {
  const when = new Date(at);
  const part = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-IN", { timeZone, ...options }).format(when);
  const time = part({ hour: "numeric", minute: "2-digit", hour12: true }).toLowerCase();
  const weekday = part({ weekday: "short" });
  return now.getTime() - when.getTime() < 6 * DAY ? `${weekday} ${time}` : `${weekday} ${part({ day: "numeric", month: "short" })}, ${time}`;
}

/** Where "When did the cash move?" starts: "before" only for a day earlier than the last count's day. */
export const whenFor = (date: string, lastCountAt: string | null, timeZone: string): "now" | "before" =>
  lastCountAt !== null && date < todayIn(timeZone, new Date(lastCountAt)) ? "before" : "now";

export type When = "now" | "before";

/**
 * The answer to "When did the cash move?". It starts by the date; once the server has refused with CASH_QUESTION (the
 * drawer was counted while the form was open) nothing is chosen until the person chooses, and `here` is read again.
 * Send `lastCountAt` as the form showed it along with the answer.
 */
export function useWhen(reload: () => void) {
  const [picked, pick] = useState<When | null>(null);
  const [again, setAgain] = useState(false);
  return {
    picked,
    again,
    pick,
    value: (date: string, lastCountAt: string | null, timeZone: string): When | null => picked ?? (again ? null : whenFor(date, lastCountAt, timeZone)),
    /** True when this failure was that refusal. */
    refused(failure: unknown): boolean {
      if (!(failure instanceof ApiError && failure.code === "CASH_QUESTION")) return false;
      pick(null);
      setAgain(true);
      reload();
      return true;
    },
  };
}
