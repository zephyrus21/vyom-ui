"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft, Banknote, CreditCard, Ellipsis, Loader2, MessageCircle, NotebookPen, Smartphone, Undo2, X } from "lucide-react";
import type { z } from "zod";
import { card } from "@/components/ui/Page.tsx";
import { BillView } from "@/components/feature/bills/BillView.tsx";
import { dangerButton, primaryButton, secondaryButton } from "@/components/feature/settings/Field.tsx";
import { RetryNotice } from "@/components/feature/stock/RetryNotice.tsx";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { Columns } from "@/components/ui/charts.tsx";
import { Tabs } from "@/components/ui/Tabs.tsx";
import { api, messageOf } from "@/lib/api.ts";
import { monthText } from "@/lib/attendance.ts";
import { useBranch } from "@/lib/branch-store.ts";
import { monthDayText, pointsText } from "@/lib/loyalty.ts";
import { METHOD, NO_CASH, dayOf, dayText, money, reminderText, whatsAppUrl } from "@/lib/receipt-text.ts";
import { toast } from "@/lib/ui-store.ts";
import type { billSearchResponse } from "@/shared/billing-schemas.ts";
import type { customerPointsResponse, customerResponse, entriesResponse, receiptCopyResponse } from "@/shared/customer-schemas.ts";
import { todayIn } from "@/shared/stock-rules.ts";
import { shortDate } from "@/lib/short-date.ts";
import { stateText } from "@/shared/gst-states.ts";
import { hasPermission, type PermissionKey } from "@/shared/permissions.ts";
import { Avatar } from "./Avatar.tsx";
import { CustomerForm, DeleteForm, LimitForm, MoneyForm, UndoForm, type MoneyAction } from "./AccountForms.tsx";
import { PaymentForm, ReceiptDialog, nameOf, owesText, paiseOf } from "./PaymentForm.tsx";

type Customer = z.infer<typeof customerResponse>;
type Entries = z.infer<typeof entriesResponse>;
type Entry = Entries["items"][number];
type Bills = z.infer<typeof billSearchResponse>;
type Copy = z.infer<typeof receiptCopyResponse>;
type Points = z.infer<typeof customerPointsResponse>;
const POINTS_TYPE: Record<Points["items"][number]["type"], string> = { earn: "Earned on a bill", use: "Used on a bill", return: "Goods returned", cancel: "Bill cancelled" };
type Tab = "account" | "bills" | "points" | "details";
type Dialog = { kind: "pay" | "edit" | "delete" | "limit" } | { kind: MoneyAction } | { kind: "undo"; entry: Entry } | { kind: "copy"; entry: Copy } | { kind: "bill"; billId: string };

const TYPE: Record<Entry["type"], string> = {
  opening: "Opening balance",
  bill: "Bill on udhaar",
  payment: "Payment received",
  write_off: "Let go",
  bill_cancel: "Bill cancelled",
  reversal: "Undone",
  credit_used: "Credit used",
  credit_kept: "Credit kept",
  return: "Goods returned",
  return_used: "Used for exchange",
  refund: "Money handed back",
};
const PAID = { cash: "Paid in cash", upi: "Paid by UPI", card: "Paid by card" } as const;
// The entry's name inside a sentence.
const WHAT: Partial<Record<Entry["type"], string>> = { opening: "opening balance", payment: "payment", write_off: "let go" };
const wrap = "[overflow-wrap:anywhere]";
const rows = "divide-y divide-line border-y border-line";
const linkButton = "min-h-11 text-left text-[14px] text-link [overflow-wrap:anywhere]";
// Beside the list from 1024 px: a sheet of its own fill, its head and tabs fixed and only the tab's content scrolling. Alone below that.
// The minimum keeps the foot in sight on a short screen; on a very low one the panel itself scrolls.
const panel = `${card} flex flex-col gap-4 lg:h-[calc(100dvh-var(--bar)-28px)] lg:min-h-[min(480px,calc(100dvh-var(--bar)-56px))] lg:overflow-y-auto`;

// What an undo says: the entry it undid, when that entry is on a loaded page.
function undoText(e: Entry, items: Entry[], currency: string): string {
  const was = items.find((x) => x.id === e.reverses);
  const what = was && WHAT[was.type];
  return was && what ? `Undone: ${what} of ${money(was.amount.replace("-", ""), currency)}, ${dayText(was.on)}` : "Undone";
}
// The mark on an entry that an undo has reversed, once the undo is on a loaded page.
function undoneMark(e: Entry, items: Entry[]): string | null {
  const undos = items.filter((x) => x.reverses === e.id);
  if (undos.length === 0) return null;
  const undid = undos.reduce((sum, x) => sum + paiseOf(x.amount.replace("-", "")), 0n);
  return undid < paiseOf(e.amount.replace("-", "")) ? "Partly undone" : "Undone";
}

// One list that grows by "older" pages and starts again from the newest after a change. What is on screen stays while
// it loads, and an answer that comes after a newer load started is dropped.
function useNewest<P extends { items: unknown[]; next: string | null }>(load: ((before: string | null) => Promise<P>) | null, stamp: number) {
  const [page, setPage] = useState<P | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const generation = useRef(0);
  const loader = useRef(load);
  useEffect(() => {
    loader.current = load;
  });
  const wanted = load !== null;
  useEffect(() => {
    const id = ++generation.current;
    if (!wanted) return;
    loader.current!(null).then(
      (answer) => {
        if (id !== generation.current) return;
        setPage(answer);
        setError(null);
        setBusy(false);
      },
      (failed: unknown) => id === generation.current && setError(messageOf(failed)),
    );
  }, [stamp, attempt, wanted]);
  const older = () => {
    if (busy || page === null || page.next === null) return;
    const id = generation.current;
    setBusy(true);
    loader.current!(page.next).then(
      (answer) => {
        if (id !== generation.current) return;
        setPage({ ...answer, items: [...page.items, ...answer.items] });
        setError(null);
        setBusy(false);
      },
      (failed: unknown) => {
        if (id !== generation.current) return;
        setError(messageOf(failed));
        setBusy(false);
      },
    );
  };
  return { page, error, busy, older, retry: () => setAttempt((n) => n + 1) };
}

function Older({ busy, onClick, label }: { busy: boolean; onClick: () => void; label: string }) {
  return (
    <button type="button" onClick={onClick} aria-disabled={busy} className={`${secondaryButton} w-full aria-disabled:opacity-60`}>
      {busy && <Loader2 size={16} className="animate-spin" aria-hidden />}
      {label}
    </button>
  );
}

// A customer: details, the udhaar account and their bills. Buttons and data only with their rights.
export function CustomerPage({ id, onBack, onOpen, onChanged }: { id: string; onBack: () => void; onOpen: (id: string) => void; onChanged?: () => void }) {
  const { me } = useSession();
  const can = (key: PermissionKey) => hasPermission(me.user, key);
  const currency = me.shop.currency;
  const activeBranchId = useBranch((state) => state.activeBranchId);
  const branch = me.branches.find((b) => b.id === activeBranchId);
  // A closed branch takes payments; the other changes to an account are the Owner's there.
  const closed = branch !== undefined && !branch.isOpen && me.user.role !== "Owner";
  const manage = can("credit.manage") && !closed;

  const [stamp, setStamp] = useState(0);
  const [loaded, setLoaded] = useState<Customer | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [more, setMore] = useState(false);
  const [tab, setTab] = useState<Tab>("account");
  const heading = useRef<HTMLHeadingElement>(null);
  const reload = useCallback(() => {
    setStamp((n) => n + 1);
    onChanged?.();
  }, [onChanged]);
  const close = useCallback(() => setDialog(null), []);

  useEffect(() => {
    let stale = false;
    api<Customer>("GET", `/customers/${id}`).then(
      (answer) => {
        if (stale) return;
        setLoaded(answer);
        setError(null);
      },
      (failed: unknown) => !stale && setError(messageOf(failed)),
    );
    return () => {
      stale = true;
    };
  }, [id, stamp]);

  const entries = useNewest<Entries>((before) => api("GET", `/customers/${id}/entries${before ? `?before=${before}` : ""}`), stamp);
  // The points account, only while loyalty is on.
  const points = useNewest<Points>(loaded?.loyalty ? (before) => api("GET", `/customers/${id}/points${before ? `?before=${before}` : ""}`) : null, stamp);
  const bills = useNewest<Bills>(can("bill.history") ? (before) => api("POST", "/bills/search", { customerId: id, ...(before && { before }) }) : null, stamp);

  // The page starts at its top, and takes the focus back when a dialog's opener is gone.
  const ready = loaded !== null;
  useEffect(() => {
    if (ready) heading.current?.focus();
  }, [ready]);
  useEffect(() => {
    if (dialog === null && ready && (document.activeElement === null || document.activeElement === document.body)) heading.current?.focus({ preventScroll: true });
  });

  const printCopy = (entryId: string) =>
    api<Copy>("GET", `/customers/${id}/entries/${entryId}/receipt`).then(
      (entry) => setDialog({ kind: "copy", entry }),
      (failed: unknown) => toast(messageOf(failed), "error"),
    );

  const allCustomers = (
    // Stays under the top bar as the page scrolls.
    <div className="sticky top-[var(--bar)] z-10 -mx-4 -mt-4 rounded-t-[18px] bg-panel px-4 py-2 lg:hidden">
      <button type="button" onClick={onBack} className={secondaryButton}>
        <ArrowLeft size={18} aria-hidden />
        All customers
      </button>
    </div>
  );
  const closeButton = (
    <button type="button" onClick={onBack} aria-label="Close" className="ml-auto hidden h-11 w-11 shrink-0 items-center justify-center rounded-control bg-ink/5 text-ink-muted lg:flex">
      <X size={18} aria-hidden />
    </button>
  );
  if (loaded === null) {
    return (
      <div className={panel}>
        <div className="flex justify-between gap-2">
          {allCustomers}
          {closeButton}
        </div>
        {error !== null ? (
          <RetryNotice message={error} onRetry={reload} />
        ) : (
          <p className="flex items-center gap-2 text-[14px] text-ink-muted">
            <Loader2 size={16} className="animate-spin" aria-hidden /> Loading…
          </p>
        )}
      </div>
    );
  }

  const c = loaded;
  const today = todayIn(me.shop.timezone);
  const balance = paiseOf(c.balance);
  const items = entries.page?.items ?? [];
  // Only what is drawn depends on the tab: every list is read whatever the tab.
  const tabs: [Tab, string][] = [["account", "Account"]];
  if (can("bill.history")) tabs.push(["bills", "Bills"]);
  if (c.loyalty) tabs.push(["points", "Points"]);
  tabs.push(["details", "Details"]);
  // A tab no longer offered (after a reload) shows Account.
  const shown = tabs.some(([key]) => key === tab) ? tab : "account";
  // The foot holds only what the rights and the balance allow: Receive, Remind and Let go need money owed; Hand back and Old balance need rights.
  const foot = balance > 0n || manage || closed;
  const action = (kind: "pay" | "edit" | "delete" | "limit" | MoneyAction, label: string, primary = false) => (
    <button
      type="button"
      // Focus moves here first, so the dialog gives it back to this button.
      onClick={(event) => {
        event.currentTarget.focus();
        setDialog({ kind });
      }}
      className={primary ? primaryButton : kind === "delete" ? dangerButton : secondaryButton}
    >
      {label}
    </button>
  );
  const facts: [string, string][] = [
    ["Phone", c.phone],
    ["Address", c.address],
    ["GSTIN", c.gstin],
    ["State", c.stateCode ? stateText(c.stateCode) : ""],
    ["Note", c.note],
    ["Birthday", c.loyalty?.birthday ? monthDayText(c.loyalty.birthday) : ""],
    ["Anniversary", c.loyalty?.anniversary ? monthDayText(c.loyalty.anniversary) : ""],
    ["Udhaar limit", c.creditLimit === null ? "No limit" : money(c.creditLimit, currency)],
    ["Spent", money(c.spend, currency)],
    ["Visits", String(c.visits)],
    ["Last visit", c.lastVisit ? dayText(c.lastVisit) : "Never"],
  ];

  return (
    <div className={panel}>
      {allCustomers}
      <div className="flex items-center gap-3">
        <Avatar id={id} name={c.name} className="size-[60px] text-[22px]" />
        <div className={`min-w-0 flex-1 ${wrap}`}>
          <h2 ref={heading} tabIndex={-1} className="text-[22px] leading-tight font-bold text-ink focus:outline-none">
            {nameOf(c)}
          </h2>
          {c.name && <p className="text-ink-muted">{c.phone}</p>}
        </div>
        {closeButton}
      </div>
      <div className="space-y-3">
        {error !== null && <RetryNotice message={error} onRetry={reload} />}
        {balance > 0n ? (
          <p className={`flex flex-wrap items-center justify-between gap-x-3 rounded-[14px] bg-warn-bg px-4 py-3 text-warn ${wrap}`}>
            <span className="font-semibold">Owes </span>
            <span className="num text-[28px] leading-none font-bold">{money(c.balance, currency)}</span>
          </p>
        ) : (
          <p className={`num rounded-[14px] bg-surface px-4 py-3 text-lg font-bold text-ink ${wrap}`}>{owesText(balance, currency)}</p>
        )}
      </div>
      <Tabs id="customer-tab" label="Customer" options={tabs} value={shown} onPick={setTab} />

      {shown === "account" ? (
        <div className="flex min-h-0 flex-1 flex-col gap-3">
          {entries.error !== null && <RetryNotice message={entries.error} onRetry={entries.retry} />}
          <div role="region" tabIndex={0} aria-labelledby="customer-tab-account" className="min-h-0 flex-1 overflow-y-auto max-lg:max-h-[46dvh] lg:min-h-40">
            <div className="space-y-3">
              {entries.page?.items.length === 0 && <p className="text-[14px] text-ink-muted">Nothing on this account yet.</p>}
              {items.length > 0 && (
                // A line of time, the newest first.
                <ul>
                  {items.map((e) => {
                    const down = e.amount.startsWith("-");
                    const mark = undoneMark(e, items);
                    return (
                      <li key={e.id} data-entry data-side={down ? "got" : "gave"} className="relative pb-4 pl-[46px] before:absolute before:top-9 before:-bottom-0.5 before:left-4 before:w-0.5 before:bg-line last:before:hidden">
                        <span aria-hidden className={`absolute top-0.5 left-0 grid size-[34px] place-items-center rounded-full ${e.type === "payment" ? "bg-primary text-on-primary" : e.type === "reversal" || e.type === "bill_cancel" ? "bg-surface-dark text-ink-muted" : "bg-warn-bg text-warn"}`}>
                          {e.type !== "payment" ? e.type === "reversal" || e.type === "bill_cancel" ? <Undo2 size={17} /> : <NotebookPen size={17} /> : e.method === "upi" ? <Smartphone size={17} /> : e.method === "card" ? <CreditCard size={17} /> : <Banknote size={17} />}
                        </span>
                        {/* In few words; the rest, and what can be done with it, once it is pressed. */}
                        <details>
                          <summary className="flex min-h-11 cursor-pointer list-none items-start justify-between gap-3 rounded-lg [&::-webkit-details-marker]:hidden">
                            <span className={`min-w-0 ${wrap}`}>
                              <span className="block font-semibold text-ink">
                                {e.type === "reversal" ? undoText(e, items, currency) : e.noCash ? NO_CASH : e.type === "payment" && e.method ? PAID[e.method] : TYPE[e.type]}
                                {mark !== null && <span className="ml-2 text-[13px] text-ink-muted">{mark}</span>}
                              </span>
                              <span className="block text-sm text-ink-muted">{[e.billNumber, shortDate(e.on, today), e.receiptNo && `receipt ${e.receiptNo}`].filter(Boolean).join(", ")}</span>
                            </span>
                            <span className={`num shrink-0 font-bold ${down ? "text-success" : "text-ink"}`}>{`${down ? "−" : "+"}${money(down ? e.amount.slice(1) : e.amount, currency)}`}</span>
                          </summary>
                          <p className="num text-sm text-ink-muted">{`Then ${owesText(paiseOf(e.balance), currency).replace(/^./, (first) => first.toLowerCase())}`}</p>
                          <p className={`text-[13px] text-ink-muted ${wrap}`}>{`${dayText(e.on)} · by ${e.actorName} · ${e.branchName}`}</p>
                          {e.note !== "" && <p className={`text-[13px] text-ink-muted ${wrap}`}>{e.note}</p>}
                          {(e.billNumber !== null || (e.type === "payment" && can("bill.print")) || (manage && e.reversible !== null)) && (
                            <div className="flex flex-wrap items-center gap-x-4">
                              {e.billNumber !== null &&
                                (e.billId !== null ? (
                                  <button type="button" onClick={() => setDialog({ kind: "bill", billId: e.billId! })} className={linkButton}>
                                    {e.billNumber}
                                  </button>
                                ) : (
                                  <span className={`text-[14px] text-ink-muted ${wrap}`}>{e.billNumber}</span>
                                ))}
                              {e.type === "payment" && can("bill.print") && (
                                <button
                                  type="button"
                                  onClick={(event) => {
                                    event.currentTarget.focus();
                                    void printCopy(e.id);
                                  }}
                                  className={linkButton}
                                >
                                  Print a copy
                                </button>
                              )}
                              {manage && e.reversible !== null && (
                                <button
                                  type="button"
                                  onClick={(event) => {
                                    event.currentTarget.focus();
                                    setDialog({ kind: "undo", entry: e });
                                  }}
                                  className={linkButton}
                                >
                                  Undo
                                </button>
                              )}
                            </div>
                          )}
                        </details>
                      </li>
                    );
                  })}
                </ul>
              )}
              {entries.page?.next != null && <Older busy={entries.busy} onClick={entries.older} label="Show older entries" />}
            </div>
          </div>
          {foot && (
            <div className="flex shrink-0 flex-wrap items-center gap-2.5">
              {balance > 0n && (
                <a href={whatsAppUrl(c.phone, reminderText(c, me.shop))} target="_blank" rel="noopener noreferrer" aria-label="Remind on WhatsApp" className={secondaryButton}>
                  <MessageCircle size={19} aria-hidden />
                  Remind
                </a>
              )}
              {can("credit.receive") && balance > 0n && <div className="grid flex-1 [&>button]:px-3 [&>button]:whitespace-nowrap">{action("pay", "Receive payment", true)}</div>}
              {manage && (
                <button type="button" aria-label="More for this account" aria-expanded={more} onClick={() => setMore(!more)} className={`${secondaryButton} w-12 px-0!`}>
                  <Ellipsis size={20} aria-hidden />
                </button>
              )}
              {manage && (
                <div className={`w-full flex-wrap gap-2.5 ${more ? "flex" : "hidden"}`}>
                  {balance > 0n && action("writeOff", "Let go")}
                  {balance < 0n && action("refund", "Hand back")}
                  {action("opening", "Old balance")}
                </div>
              )}
              {closed && <p className="w-full font-medium text-ink">This branch is closed. Payments can still be received here.</p>}
            </div>
          )}
        </div>
      ) : (
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto">
          {shown === "details" && (
            <>
              <div className="flex flex-wrap gap-2">
                {manage && action("limit", "Limit")}
                {can("customers.edit") && action("edit", "Edit")}
                {can("customers.edit") && action("delete", "Delete")}
              </div>
              <dl className="grid grid-cols-2 gap-x-6 gap-y-3 border-t border-line pt-4">
                {facts
                  .filter(([, value]) => value !== "")
                  .map(([label, value]) => (
                    <div key={label} className="min-w-0">
                      <dt className="text-sm text-ink-muted">{label}</dt>
                      <dd className={`text-ink ${wrap}`}>{value}</dd>
                    </div>
                  ))}
              </dl>
              {c.months.some((m) => /[1-9]/.test(m.spent)) && (
                <section className="space-y-2 border-t border-line pt-4">
                  <h3 className="font-semibold text-ink">Spent in the last 12 months</h3>
                  <Columns
                    label="Spent in the last 12 months"
                    currency={currency}
                    series={["Spent"]}
                    items={c.months.map((m) => ({ key: m.month, short: monthText(m.month).slice(0, 3), name: monthText(m.month), values: [m.spent] }))}
                  />
                </section>
              )}
            </>
          )}

          {shown === "points" && c.loyalty && (
            <section aria-labelledby="points-title" className="space-y-2">
              <h2 id="points-title" className="text-xl font-semibold text-ink">
                Points
              </h2>
              <p className="num text-2xl font-bold text-ink">{pointsText(c.loyalty.points)}</p>
              {points.error !== null && <RetryNotice message={points.error} onRetry={points.retry} />}
              {points.page !== null && points.page.items.length > 0 && (
                <ul className={rows}>
                  {points.page.items.map((e) => (
                    <li key={e.id} className="space-y-1 py-2.5">
                      <p className="flex flex-wrap items-baseline justify-between gap-x-3 font-semibold text-ink">
                        <span>{POINTS_TYPE[e.type]}</span>
                        <span className="num text-lg font-bold">{`${e.points < 0 ? "−" : "+"}${Math.abs(e.points)}`}</span>
                      </p>
                      <p className="num text-[14px] font-semibold text-ink-muted">{`Then ${pointsText(e.balance)}`}</p>
                      <p className={`text-[13px] text-ink-muted ${wrap}`}>{[dayOf(e.at, me.shop.timezone), `by ${e.actorName}`, e.branchName, e.returnNumber && `Return ${e.returnNumber}`].filter(Boolean).join(" · ")}</p>
                      {e.billId !== null ? (
                        <button type="button" onClick={() => setDialog({ kind: "bill", billId: e.billId! })} className={linkButton}>
                          {e.billNumber}
                        </button>
                      ) : (
                        <span className={`text-[14px] text-ink-muted ${wrap}`}>{e.billNumber}</span>
                      )}
                    </li>
                  ))}
                </ul>
              )}
              {points.page?.next != null && <Older busy={points.busy} onClick={points.older} label="Show older points" />}
            </section>
          )}

          {shown === "bills" && (
            <section aria-labelledby="bills-title" className="space-y-2">
              <h2 id="bills-title" className="text-xl font-semibold text-ink">
                Bills
              </h2>
              {bills.error !== null && <RetryNotice message={bills.error} onRetry={bills.retry} />}
              {bills.page?.items.length === 0 && <p className="text-[14px] text-ink-muted">No bills yet.</p>}
              {bills.page !== null && bills.page.items.length > 0 && (
                <ul className={rows}>
                  {bills.page.items.map((b) => (
                    <li key={b.id} className="py-1.5">
                      <p className="flex flex-wrap items-center justify-between gap-x-3">
                        <button type="button" onClick={() => setDialog({ kind: "bill", billId: b.id })} className={linkButton}>
                          {b.number}
                        </button>
                        <span className="num text-lg font-bold text-ink">{money(b.total, currency)}</span>
                      </p>
                      <p className={`text-[13px] text-ink-muted ${wrap}`}>
                        {[dayText(b.date), b.branchName, paiseOf(b.udhaar) > 0n && `Udhaar ${money(b.udhaar, currency)}`, b.cancelled && "Cancelled"].filter(Boolean).join(" · ")}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
              {bills.page?.next != null && <Older busy={bills.busy} onClick={bills.older} label="Show older bills" />}
            </section>
          )}
        </div>
      )}

      {dialog?.kind === "pay" && <PaymentForm person={c} onClose={close} onDone={reload} />}
      {(dialog?.kind === "writeOff" || dialog?.kind === "refund" || dialog?.kind === "opening") && <MoneyForm action={dialog.kind} person={c} onClose={close} onDone={reload} />}
      {dialog?.kind === "undo" && (
        <UndoForm person={c} entry={{ ...dialog.entry, reversible: dialog.entry.reversible! }} what={WHAT[dialog.entry.type]!} onClose={close} onDone={reload} />
      )}
      {dialog?.kind === "limit" && <LimitForm person={c} limit={c.creditLimit} onClose={() => { close(); reload(); }} onDone={reload} />}
      {dialog?.kind === "delete" && <DeleteForm person={c} points={c.loyalty?.points} onClose={() => { close(); reload(); }} onDone={reload} onDeleted={onBack} />}
      {dialog?.kind === "edit" && (
        <CustomerForm
          stored={c}
          onClose={() => {
            close();
            reload();
          }}
          onSaved={() => {
            close();
            reload();
          }}
          onOpen={onOpen}
        />
      )}
      {dialog?.kind === "copy" && <ReceiptDialog title="Receipt" entry={dialog.entry} copy cancelled={dialog.entry.reversed} onClose={close} />}
      {dialog?.kind === "bill" && <BillView billId={dialog.billId} onClose={close} onChanged={reload} />}
    </div>
  );
}
