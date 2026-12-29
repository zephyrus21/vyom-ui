"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type RefObject } from "react";
import { Loader2 } from "lucide-react";
import type { z } from "zod";
import { ExpenseView } from "@/components/feature/expenses/ExpenseView.tsx";
import { BillView } from "@/components/feature/bills/BillView.tsx";
import { ReturnView } from "@/components/feature/returns/ReturnView.tsx";
import { PaymentView } from "@/components/feature/suppliers/PaymentView.tsx";
import { labelClass, secondaryButton, selectClass } from "@/components/feature/settings/Field.tsx";
import { RetryNotice } from "@/components/feature/stock/RetryNotice.tsx";
import { Filters } from "@/components/ui/Filters.tsx";
import { useWide } from "@/components/ui/Page.tsx";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { api, messageOf } from "@/lib/api.ts";
import { useBranch } from "@/lib/branch-store.ts";
import { balanceText, kindText, signedMoneyText, type CashHere } from "@/lib/cashbook.ts";
import { dayOf, dayText, timeText } from "@/lib/receipt-text.ts";
import type { CashLineRow, linesResponse } from "@/shared/cashbook-schemas.ts";
import { LINE_KINDS, type LineKind } from "@/shared/cashbook.ts";
import { hasPermission } from "@/shared/permissions.ts";
import { todayIn } from "@/shared/stock-rules.ts";

type Page = z.infer<typeof linesResponse>;
// What is open from a line; `from` is that line.
type Opened = { from: string } & ({ bill: string } | { return: string } | { expense: string } | { payment: string });
const wrap = "[overflow-wrap:anywhere]";
// A line of a count has no balance; a line of the book has, and it may be unknown.
type Line = CashLineRow & { balance?: string | null };
/** The sales and expenses of the dates of the answer on screen. `stale` while another answer is on its way. */
export type Figures = { branch: string | null; from: string; to: string; sales: string | null; expenses: string | null; stale: boolean };
const amountTone = (amount: string) => (amount.startsWith("-") ? "text-danger" : "text-success");
const link = "inline-flex min-h-11 items-center text-left text-[14px] text-link [overflow-wrap:anywhere]";

const refText = (l: CashLineRow) =>
  l.returnId !== null ? `Return ${l.ref}` : l.billId !== null ? `Bill ${l.ref}` : l.expenseId !== null ? `Expense ${l.ref}` : l.entryId !== null ? `Receipt ${l.ref}` : l.ref;

/** What a line's number opened. The focus goes back to that line's button, or to `fallback` when the line is gone. */
export function useOpened(fallback?: RefObject<HTMLElement | null>) {
  const [opened, setOpened] = useState<Opened | null>(null);
  const last = useRef<string | null>(null);
  useEffect(() => {
    if (opened !== null) {
      last.current = opened.from;
      return;
    }
    if (last.current === null) return;
    (document.getElementById(last.current) ?? fallback?.current)?.focus();
    last.current = null;
  }, [opened, fallback]);
  return [opened, setOpened] as const;
}

// The bill, return or expense itself. Inside a dialog it takes that dialog's place: never one over another.
export function OpenedView({ opened, setOpened, onChanged }: { opened: Opened; setOpened: (next: Opened | null) => void; onChanged?: () => void }) {
  const close = () => setOpened(null);
  if ("bill" in opened) return <BillView billId={opened.bill} onClose={close} onChanged={onChanged} />;
  if ("expense" in opened) return <ExpenseView expenseId={opened.expense} onClose={close} onChanged={() => onChanged?.()} />;
  if ("payment" in opened) return <PaymentView id={opened.payment} onClose={close} onChanged={() => onChanged?.()} />;
  return <ReturnView returnId={opened.return} onClose={close} onOpenBill={(bill) => setOpened({ from: opened.from, bill })} />;
}

// What a line says on a phone and in the wide table alike: when, its number (which opens its source), and Undo.
// `ids` tells apart the same line shown twice: in the book and, over it, in a count.
function useLineParts(ids: string, onOpen: (opened: Opened) => void, onUndo?: (line: CashLineRow) => void) {
  const { me } = useSession();
  const { timezone } = me.shop;
  const bills = hasPermission(me.user, "bill.history");
  // A line dated back says on which day it was recorded.
  const recorded = (l: CashLineRow) => (todayIn(timezone, new Date(l.at)) === l.onDate ? timeText(l.at, timezone) : `recorded ${dayOf(l.at, timezone)}, ${timeText(l.at, timezone)}`);

  const source = (l: CashLineRow) => {
    if (l.ref === null && l.customerId === null) return null;
    const text = l.ref === null ? "Customer" : refText(l)!;
    const button = (next: { bill: string } | { return: string } | { expense: string } | { payment: string }) => (
      <button
        id={`${ids}-${l.id}`}
        type="button"
        onClick={(event) => {
          event.currentTarget.focus();
          onOpen({ from: `${ids}-${l.id}`, ...next });
        }}
        className={link}
      >
        {text}
      </button>
    );
    // The line of a sale names its asset by number.
    if ((l.kind === "asset_sold" || l.kind === "asset_sold_undone") && hasPermission(me.user, "assets.view")) {
      return (
        <Link href={`/assets?search=${l.ref}`} className={link}>
          {text}
        </Link>
      );
    }
    if (l.returnId !== null && bills) return button({ return: l.returnId });
    if (l.billId !== null && l.returnId === null && bills) return button({ bill: l.billId });
    if (l.expenseId !== null && hasPermission(me.user, "expense.view")) return button({ expense: l.expenseId });
    if (l.supplierPaymentId !== null && hasPermission(me.user, "suppliers.financial")) return button({ payment: l.supplierPaymentId });
    // The server names the person only to someone who may see whose it is.
    if (l.personId !== null) {
      return (
        <Link href={`/staff?tab=people&person=${l.personId}`} className={link}>
          {text}
        </Link>
      );
    }
    if (l.customerId !== null && hasPermission(me.user, "customers.view")) {
      return (
        <Link href={`/customers?id=${l.customerId}`} className={link}>
          {text}
        </Link>
      );
    }
    return <span className={`text-[13px] text-ink-muted ${wrap}`}>{text}</span>;
  };

  const undo = (l: CashLineRow) =>
    l.canUndo && onUndo ? (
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
    ) : null;

  return { recorded, source, undo };
}

/** Lines of the book as rows. A line's number opens what it belongs to, for a person who may see that. */
export function LineRows({ lines, onUndo, onOpen, ids = "line" }: { lines: Line[]; onUndo?: (line: CashLineRow) => void; onOpen: (opened: Opened) => void; ids?: string }) {
  const { me } = useSession();
  const { currency } = me.shop;
  const { recorded, source, undo } = useLineParts(ids, onOpen, onUndo);
  return (
    <ul className="divide-y divide-line-soft">
      {lines.map((l) => (
        <li key={l.id} data-line className="py-2">
          <p className="flex flex-wrap items-baseline justify-between gap-x-3 font-semibold text-ink">
            <span className={`min-w-0 ${wrap}`}>
              {kindText(l.kind, l.amount)}
              {l.undone && <span className="ml-2 text-[13px] font-semibold text-ink-muted">Undone</span>}
            </span>
            <span className={`num ml-auto text-lg font-bold whitespace-nowrap ${amountTone(l.amount)}`}>{signedMoneyText(l.amount, currency)}</span>
          </p>
          {l.balance != null && <p className="num text-right text-[13px] whitespace-nowrap text-ink-muted">{`Balance ${balanceText(l.balance, currency)}`}</p>}
          {l.note !== "" && <p className={`text-[13px] text-ink-muted ${wrap}`}>{l.note}</p>}
          {/* Where, when and who, with what it belongs to at the right end of the same line where there is room. */}
          <div className="flex flex-wrap items-center gap-x-4">
          <p className={`mr-auto text-[13px] text-ink-muted ${wrap}`}>
            {[l.accountName ?? "Drawer", me.branches.length > 1 && l.branchName, `${recorded(l)} by ${l.by}`].filter(Boolean).join(" · ")}
          </p>
            {source(l)}
            {undo(l)}
          </div>
        </li>
      ))}
    </ul>
  );
}

const HEADINGS = ["Date", "Type", "Details", "Where", "By", "Amount", "Balance", "Undo"];

// The same lines from 1024 px: one table, the date a column. Money keeps its width; names and notes wrap.
function LineTable({ lines, onUndo, onOpen }: { lines: Line[]; onUndo?: (line: CashLineRow) => void; onOpen: (opened: Opened) => void }) {
  const { me } = useSession();
  const { currency } = me.shop;
  const branchId = useBranch((state) => state.activeBranchId);
  const { recorded, source, undo } = useLineParts("book", onOpen, onUndo);
  const cell = "px-2 py-2.5 align-top first:pl-0 last:pr-0";
  const money = `${cell} num text-right text-[15px] whitespace-nowrap`;
  // A link keeps its 44 px to press, centred on the row's first line.
  const onLine = "[&_a]:-my-3 [&_a]:flex [&_button]:-my-3 [&_button]:flex";
  return (
    <table className="w-full text-left text-sm text-ink">
      <thead>
        <tr className="border-b border-line font-semibold text-ink">
          {HEADINGS.map((h) => (
            <th key={h} className={`px-2 pb-2 font-semibold first:pl-0 last:pr-0 ${h === "Amount" || h === "Balance" ? "text-right" : ""}`}>
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {lines.map((l) => (
          <tr key={l.id} data-line className="border-b border-line-soft">
            <td className={cell}>
              <span className="block whitespace-nowrap">{dayText(l.onDate)}</span>
              <span className="block text-[13px] text-ink-muted">{recorded(l)}</span>
            </td>
            <td className={`${cell} whitespace-nowrap`}>
              {kindText(l.kind, l.amount)}
              {l.undone && <span className="block text-[13px] font-semibold text-ink-muted">Undone</span>}
            </td>
            <td className={`${cell} w-[24%]`}>
              <div className={`min-w-24 ${wrap} ${onLine}`}>
                {l.note !== "" && <p>{l.note}</p>}
                {source(l)}
              </div>
            </td>
            <td className={cell}>
              <div className={`min-w-20 ${wrap}`}>
                {l.accountName ?? "Drawer"}
                {l.branchId !== branchId && ` · ${l.branchName}`}
              </div>
            </td>
            <td className={cell}>
              <div className={`min-w-16 ${wrap}`}>{l.by}</div>
            </td>
            <td className={`${money} font-bold ${amountTone(l.amount)}`}>{signedMoneyText(l.amount, currency)}</td>
            <td className={money}>{l.balance == null ? "—" : balanceText(l.balance, currency)}</td>
            <td className={`${cell} ${onLine}`}>{undo(l)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

const KIND_NAMES: Partial<Record<LineKind, string>> = { move: "Moves", count: "Missing or extra", undo: "Undo" };
type Chosen = { from: string; to: string; place: string; direction: string; kind: string };
const NONE: Chosen = { from: "", to: "", place: "", direction: "", kind: "" };

// Every line, newest first: a table on a wide screen, else rows by day. Without cashbook.view there is only the bank's part to choose from.
export function Lines({
  accounts,
  stamp,
  onUndo,
  onChanged,
  onFigures,
}: {
  accounts: CashHere["accounts"];
  stamp: number;
  onUndo?: (line: CashLineRow) => void;
  onChanged: () => void;
  /** Told the dates' figures with every answer shown, so that the tiles and the list describe the same one. */
  onFigures: (figures: Figures | null) => void;
}) {
  const { me } = useSession();
  const branch = useBranch((state) => state.activeBranchId);
  const wide = useWide();
  const { currency } = me.shop;
  const views = hasPermission(me.user, "cashbook.view");
  // Without cashbook.bank the server gives only this branch's lines of an account.
  const allBanks = hasPermission(me.user, "cashbook.bank") ? "All bank accounts" : "Bank accounts, this branch";
  const top = useRef<HTMLDivElement>(null);
  const [opened, setOpened] = useOpened(top);
  const [filters, setFilters] = useState(NONE);
  const [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState<{ key: string; page: Page } | null>(null);
  const [failed, setFailed] = useState<{ key: string; message: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [moreError, setMoreError] = useState<string | null>(null);
  const generation = useRef(0);
  // The oldest line on screen, and for which filters: reading again goes back as far as it.
  const oldest = useRef<{ asked: string; id?: string }>({ asked: "" });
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
    const search = (before?: string) => api<Page>("POST", "/cashbook/lines/search", { ...JSON.parse(asked), ...(before && { before }) });
    const until = oldest.current.asked === asked ? oldest.current.id : undefined;
    const read = async () => {
      let page = await search();
      while (until !== undefined && page.more && id === generation.current && !page.lines.some((l) => l.id === until)) {
        const next = await search(page.lines.at(-1)!.id);
        page = { ...next, lines: [...page.lines, ...next.lines] };
      }
      return page;
    };
    read().then(
      (page) => {
        if (id !== generation.current) return;
        setLoaded({ key, page });
        setBusy(false);
        setMoreError(null);
      },
      (error: unknown) => id === generation.current && setFailed({ key, message: messageOf(error) }),
    );
  }, [asked, key]);

  useEffect(() => {
    if (loaded !== null) oldest.current = { asked: JSON.parse(loaded.key)[0], id: loaded.page.lines.at(-1)?.id };
  }, [loaded]);

  const current = loaded?.key === key;
  const page = loaded?.page ?? null;
  const error = failed?.key === key ? failed.message : null;
  // The same lines read again say nothing, so that the list does not jump each time the window is looked at.
  const [was, , tried] = loaded === null ? [] : (JSON.parse(loaded.key) as [string, number, number]);
  const loading = !current && error === null && (was !== asked || tried !== attempt);
  useEffect(() => {
    if (loaded === null) return;
    const { from = "", to = "" } = JSON.parse(JSON.parse(loaded.key)[0]);
    onFigures({ branch, from, to, sales: loaded.page.sales, expenses: loaded.page.expenses, stale: !current });
  }, [loaded, current, branch, onFigures]);
  // Another branch starts afresh: its tiles must not show what this one had.
  useEffect(() => () => onFigures(null), [onFigures]);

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
    <div className={name === "place" ? "min-w-0" : "flex-1 basis-36 sm:flex-none"}>
      <label htmlFor={`lines-${name}`} className="sr-only">
        {label}
      </label>
      <select id={`lines-${name}`} value={filters[name]} onChange={(event) => setFilters({ ...filters, [name]: event.target.value })} className={`${selectClass} !rounded-full`}>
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
    <div ref={top} tabIndex={-1} className="min-w-0 space-y-3 focus:outline-none">
      <Filters
        id="lines"
        search={select("place", "Where", [
          ...(views ? ([["", "Everywhere"], ["drawer", "Drawer"], ["bank", allBanks]] as [string, string][]) : ([["", allBanks]] as [string, string][])),
          ...accounts.map((a): [string, string] => [a.id, a.name]),
        ])}
        tuck
        quick={
          <>
            {select("direction", "In or out", [["", "In and out"], ["in", "In"], ["out", "Out"]])}
            {select("kind", "Kind", [["", "All kinds"], ...LINE_KINDS.map((k): [string, string] => [k, KIND_NAMES[k] ?? kindText(k, "0")])])}
          </>
        }
        more={
          <>
            {date("from", "From")}
            {date("to", "To")}
          </>
        }
        chosen={Object.values(filters).filter(Boolean).length}
        onClear={() => setFilters(NONE)}
      />
      {error !== null && <RetryNotice message={error} onRetry={() => setAttempt((n) => n + 1)} />}
      {loading && (
        <p className="flex items-center gap-2 text-[14px] text-ink-muted">
          <Loader2 size={16} className="animate-spin" aria-hidden /> Loading…
        </p>
      )}
      {page !== null && (
        <div className={`space-y-3 ${current ? "" : "opacity-60"}`}>
          <p className="num flex flex-wrap gap-x-10 text-2xl font-bold text-ink">
            <span>{`In ${balanceText(page.totalIn, currency)}`}</span>
            <span>{`Out ${balanceText(page.totalOut.replace("-", ""), currency)}`}</span>
          </p>
          {page.lines.length === 0 && <p className="text-[14px] text-ink-muted">No lines here.</p>}
          {wide && page.lines.length > 0 && <LineTable lines={page.lines} onUndo={onUndo} onOpen={setOpened} />}
          {!wide &&
            [...days].map(([day, lines]) => (
              <section key={day} className="min-w-0">
                <h3 className="border-b border-line pt-3 pb-1.5 text-[15px] font-semibold text-ink">{dayText(day)}</h3>
                <LineRows lines={lines} onUndo={onUndo} onOpen={setOpened} ids="book" />
              </section>
            ))}
          {moreError !== null && (
            <p role="alert" className="text-[14px] font-semibold text-ink">
              {moreError}
            </p>
          )}
          {page.more && (
            <button type="button" onClick={() => void older()} aria-disabled={busy || !current} className={`${secondaryButton} w-full aria-disabled:opacity-60`}>
              {busy && <Loader2 size={16} className="animate-spin" aria-hidden />}
              Show older lines
            </button>
          )}
        </div>
      )}
      {/* Kept here, not with its line: reading the list again must not close it. */}
      {opened !== null && <OpenedView opened={opened} setOpened={setOpened} onChanged={onChanged} />}
    </div>
  );
}
