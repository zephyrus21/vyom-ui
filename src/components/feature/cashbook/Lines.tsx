"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import type { z } from "zod";
import { ExpenseView } from "@/components/feature/expenses/ExpenseView.tsx";
import { BillView } from "@/components/feature/bills/BillView.tsx";
import { ReturnView } from "@/components/feature/returns/ReturnView.tsx";
import { labelClass, secondaryButton } from "@/components/feature/settings/Field.tsx";
import { RetryNotice } from "@/components/feature/stock/RetryNotice.tsx";
import { selectClass } from "@/components/feature/stock/TextBox.tsx";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { api, messageOf } from "@/lib/api.ts";
import { balanceText, kindText, signedMoneyText, type CashHere } from "@/lib/cashbook.ts";
import { dayText, timeText } from "@/lib/receipt-text.ts";
import type { CashLineRow, linesResponse } from "@/shared/cashbook-schemas.ts";
import { LINE_KINDS, type LineKind } from "@/shared/cashbook.ts";
import { hasPermission } from "@/shared/permissions.ts";

type Page = z.infer<typeof linesResponse>;
type Open = { bill: string } | { return: string } | { expense: string };
const wrap = "[overflow-wrap:anywhere]";
const link = "inline-flex min-h-11 items-center text-left text-[14px] font-bold text-ink underline [overflow-wrap:anywhere]";

const refText = (l: CashLineRow) =>
  l.returnId !== null ? `Return ${l.ref}` : l.billId !== null ? `Bill ${l.ref}` : l.expenseId !== null ? `Expense ${l.ref}` : l.entryId !== null ? `Receipt ${l.ref}` : l.ref;

/** Lines of the book. A line's number opens what it belongs to, for a person who may see that. */
export function LineRows({ lines, onUndo, onChanged }: { lines: CashLineRow[]; onUndo?: (line: CashLineRow) => void; onChanged?: () => void }) {
  const { me } = useSession();
  const { currency, timezone } = me.shop;
  const [open, setOpen] = useState<Open | null>(null);
  const bills = hasPermission(me.user, "bill.history");

  const source = (l: CashLineRow) => {
    if (l.ref === null && l.customerId === null) return null;
    const text = l.ref === null ? "Customer" : refText(l)!;
    const button = (next: Open) => (
      <button
        type="button"
        onClick={(event) => {
          event.currentTarget.focus();
          setOpen(next);
        }}
        className={link}
      >
        {text}
      </button>
    );
    if (l.returnId !== null && bills) return button({ return: l.returnId });
    if (l.billId !== null && l.returnId === null && bills) return button({ bill: l.billId });
    if (l.expenseId !== null && hasPermission(me.user, "expense.view")) return button({ expense: l.expenseId });
    if (l.customerId !== null && hasPermission(me.user, "customers.view")) {
      return (
        <Link href={`/customers?id=${l.customerId}`} className={link}>
          {text}
        </Link>
      );
    }
    return <span className={`text-[13px] text-ink-muted ${wrap}`}>{text}</span>;
  };

  return (
    <>
      <ul className="divide-y divide-line-soft">
        {lines.map((l) => (
          <li key={l.id} data-line className="py-2">
            <p className="flex flex-wrap items-baseline justify-between gap-x-3 text-[15px] font-bold text-ink">
              <span className={`min-w-0 ${wrap}`}>
                {kindText(l.kind, l.amount)}
                {l.undone && <span className="ml-2 text-[13px] font-semibold text-ink-muted">Undone</span>}
              </span>
              <span className="num ml-auto whitespace-nowrap">{signedMoneyText(l.amount, currency)}</span>
            </p>
            <p className={`text-[13px] text-ink-muted ${wrap}`}>
              {[l.accountName ?? "Drawer", me.branches.length > 1 && l.branchName, `${timeText(l.at, timezone)} by ${l.by}`].filter(Boolean).join(" · ")}
            </p>
            {l.note !== "" && <p className={`text-[13px] text-ink-muted ${wrap}`}>{l.note}</p>}
            <div className="flex flex-wrap items-center gap-x-4">
              {source(l)}
              {l.canUndo && onUndo && (
                <button
                  type="button"
                  onClick={(event) => {
                    event.currentTarget.focus();
                    onUndo(l);
                  }}
                  className={link}
                >
                  Undo
                </button>
              )}
            </div>
          </li>
        ))}
      </ul>
      {open !== null && "bill" in open && <BillView billId={open.bill} onClose={() => setOpen(null)} onChanged={onChanged} />}
      {open !== null && "expense" in open && <ExpenseView expenseId={open.expense} onClose={() => setOpen(null)} onChanged={() => onChanged?.()} />}
      {open !== null && "return" in open && <ReturnView returnId={open.return} onClose={() => setOpen(null)} onOpenBill={(bill) => setOpen({ bill })} />}
    </>
  );
}

const KIND_NAMES: Partial<Record<LineKind, string>> = { move: "Moves", count: "Missing or extra", undo: "Undo" };
type Filters = { from: string; to: string; place: string; direction: string; kind: string };
const NONE: Filters = { from: "", to: "", place: "", direction: "", kind: "" };

// Every line, newest first, by day. Without cashbook.view there is only the bank's part to choose from.
export function Lines({
  accounts,
  stamp,
  onUndo,
  onChanged,
}: {
  accounts: CashHere["accounts"];
  stamp: number;
  onUndo?: (line: CashLineRow) => void;
  onChanged: () => void;
}) {
  const { me } = useSession();
  const { currency } = me.shop;
  const views = hasPermission(me.user, "cashbook.view");
  const [filters, setFilters] = useState(NONE);
  const [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState<{ key: string; page: Page } | null>(null);
  const [failed, setFailed] = useState<{ key: string; message: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [moreError, setMoreError] = useState<string | null>(null);
  const generation = useRef(0);
  const body = {
    ...(filters.from && { from: filters.from }),
    ...(filters.to && { to: filters.to }),
    ...(filters.place ? { place: filters.place } : !views && { place: "bank" }),
    ...(filters.direction && { direction: filters.direction }),
    ...(filters.kind && { kinds: [filters.kind] }),
  };
  const asked = JSON.stringify(body);
  const key = JSON.stringify([asked, stamp, attempt]);

  useEffect(() => {
    const id = ++generation.current;
    api<Page>("POST", "/cashbook/lines/search", JSON.parse(asked)).then(
      (page) => {
        if (id !== generation.current) return;
        setLoaded({ key, page });
        setBusy(false);
        setMoreError(null);
      },
      (error: unknown) => id === generation.current && setFailed({ key, message: messageOf(error) }),
    );
  }, [asked, key]);

  const current = loaded?.key === key;
  const page = loaded?.page ?? null;
  const error = failed?.key === key ? failed.message : null;

  const older = async () => {
    if (busy || !current) return;
    const id = generation.current;
    setBusy(true);
    setMoreError(null);
    try {
      const next = await api<Page>("POST", "/cashbook/lines/search", { ...body, before: page!.lines.at(-1)!.id });
      if (id === generation.current) setLoaded({ key, page: { ...next, lines: [...page!.lines, ...next.lines] } });
    } catch (failure) {
      if (id === generation.current) setMoreError(messageOf(failure));
    } finally {
      setBusy(false);
    }
  };

  const select = (name: "place" | "direction" | "kind", label: string, options: [string, string][]) => (
    <div className="min-w-0">
      <label htmlFor={`lines-${name}`} className={labelClass}>
        {label}
      </label>
      <select id={`lines-${name}`} value={filters[name]} onChange={(event) => setFilters({ ...filters, [name]: event.target.value })} className={selectClass}>
        {options.map(([value, text]) => (
          <option key={value} value={value}>
            {text}
          </option>
        ))}
      </select>
    </div>
  );
  const date = (name: "from" | "to", label: string) => (
    <div className="min-w-0">
      <label htmlFor={`lines-${name}`} className={labelClass}>
        {label}
      </label>
      <input id={`lines-${name}`} type="date" value={filters[name]} onChange={(event) => setFilters({ ...filters, [name]: event.target.value })} />
    </div>
  );

  const days = new Map<string, CashLineRow[]>();
  for (const line of page?.lines ?? []) days.set(line.onDate, [...(days.get(line.onDate) ?? []), line]);

  return (
    <div className="min-w-0 space-y-3">
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-5">
        {date("from", "From")}
        {date("to", "To")}
        {select("place", "Where", [
          ...(views ? ([["", "Everywhere"], ["drawer", "Drawer"], ["bank", "All bank accounts"]] as [string, string][]) : ([["", "All bank accounts"]] as [string, string][])),
          ...accounts.map((a): [string, string] => [a.id, a.name]),
        ])}
        {select("direction", "In or out", [["", "Both"], ["in", "In"], ["out", "Out"]])}
        {select("kind", "Kind", [["", "All kinds"], ...LINE_KINDS.map((k): [string, string] => [k, KIND_NAMES[k] ?? kindText(k, "0")])])}
      </div>
      {error !== null && <RetryNotice message={error} onRetry={() => setAttempt((n) => n + 1)} />}
      {!current && error === null && (
        <p className="flex items-center gap-2 text-[14px] text-ink-muted">
          <Loader2 size={16} className="animate-spin" aria-hidden /> Loading…
        </p>
      )}
      {page !== null && (
        <div className={`space-y-3 ${current ? "" : "opacity-60"}`}>
          <p className="num flex flex-wrap gap-x-5 text-[15px] font-extrabold text-ink">
            <span>{`In ${balanceText(page.totalIn, currency)}`}</span>
            <span>{`Out ${balanceText(page.totalOut.replace("-", ""), currency)}`}</span>
          </p>
          {page.lines.length === 0 && <p className="text-[14px] text-ink-muted">No lines here.</p>}
          {[...days].map(([day, lines]) => (
            <section key={day} className="min-w-0 rounded-[20px] border border-line bg-panel px-4 py-2 shadow-card">
              <h3 className="pt-1 text-[13px] font-bold text-ink-muted">{dayText(day)}</h3>
              <LineRows lines={lines} onUndo={onUndo} onChanged={onChanged} />
            </section>
          ))}
          {moreError !== null && (
            <p role="alert" className="text-[14px] font-semibold text-ink">
              {moreError}
            </p>
          )}
          {current && page.more && (
            <button type="button" onClick={() => void older()} aria-disabled={busy} className={`${secondaryButton} w-full aria-disabled:opacity-60`}>
              {busy && <Loader2 size={16} className="animate-spin" aria-hidden />}
              Show older lines
            </button>
          )}
        </div>
      )}
    </div>
  );
}
