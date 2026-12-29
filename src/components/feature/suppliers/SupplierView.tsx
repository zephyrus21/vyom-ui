"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import type { z } from "zod";
import { HereLoading } from "@/components/feature/cashbook/MoneyDialog.tsx";
import { ActionDialog } from "@/components/feature/customers/PaymentForm.tsx";
import { BELOW_ZERO, type Unsent } from "@/components/feature/expenses/ExpenseForm.tsx";
import { PurchaseForm } from "@/components/feature/purchases/PurchaseForm.tsx";
import { PurchaseView } from "@/components/feature/purchases/PurchaseView.tsx";
import { partTitle, dangerButton, primaryButton, secondaryButton } from "@/components/feature/settings/Field.tsx";
import { onRefused } from "@/components/feature/settings/form.ts";
import { RetryNotice } from "@/components/feature/stock/RetryNotice.tsx";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { Modal } from "@/components/ui/Modal.tsx";
import { useWide } from "@/components/ui/Page.tsx";
import { api, messageOf } from "@/lib/api.ts";
import { useBranch } from "@/lib/branch-store.ts";
import { balanceText, signedMoneyText } from "@/lib/cashbook.ts";
import { dayText, money } from "@/lib/receipt-text.ts";
import { billName, ENTRY_TEXT, isAbove, owedText, STATE_TEXT, type SupplierDetail } from "@/lib/supplier.ts";
import { toast } from "@/lib/ui-store.ts";
import { stateText } from "@/shared/gst-states.ts";
import { hasPermission, type PermissionKey } from "@/shared/permissions.ts";
import type { supplierEntriesResponse } from "@/shared/supplier-schemas.ts";
import { PayForm, type Paid } from "./PayForm.tsx";
import { PaymentView } from "./PaymentView.tsx";
import { OpeningForm, SupplierForm } from "./SupplierForm.tsx";

type Entries = z.infer<typeof supplierEntriesResponse>;
type Doing =
  | { kind: "pay" | "buy" | "edit" | "opening" | "putAway" | "delete" }
  | { kind: "purchase"; id: string; notice?: string | null; unsent?: Unsent[] }
  | { kind: "payment"; id: string; known?: Paid; notice?: string | null };
const wrap = "[overflow-wrap:anywhere]";
const rowButton = `min-h-11 min-w-0 text-left text-link ${wrap}`;

// One supplier: what is owed, their bills and payments, what was bought, the account and the details.
// `place="beside"` as in PurchaseView.
export function SupplierView({ id, place = "window", onClose, onChanged, onOpen }: { id: string; place?: "window" | "beside"; onClose: () => void; onChanged: () => void; onOpen: (id: string) => void }) {
  const wide = useWide();
  const { me, refresh } = useSession();
  const { currency } = me.shop;
  const can = (key: PermissionKey) => hasPermission(me.user, key);
  const branchId = useBranch((s) => s.activeBranchId);
  const branch = me.branches.find((b) => b.id === branchId);
  const closed = branch !== undefined && !branch.isOpen && me.user.role !== "Owner";
  const [supplier, setSupplier] = useState<SupplierDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [stamp, setStamp] = useState(0);
  const [doing, setDoing] = useState<Doing | null>(null);
  const reload = useCallback(() => setStamp((n) => n + 1), []);
  const close = useCallback(() => setDoing(null), []);
  const changed = () => {
    reload();
    onChanged();
  };

  useEffect(() => {
    let newest = true;
    api<SupplierDetail>("GET", `/suppliers/${id}`).then(
      (read) => newest && (setSupplier(read), setError(null)),
      (failed: unknown) => newest && setError(messageOf(failed)),
    );
    return () => {
      newest = false;
    };
  }, [id, stamp]);

  const s = supplier;
  const books = s?.money;
  const m = (amount: string) => money(amount, currency);
  const ask = (button: HTMLElement, next: Doing) => {
    button.focus();
    setDoing(next);
  };
  const act = (kind: "pay" | "buy" | "edit" | "opening" | "putAway" | "delete", label: string, primary = false) => (
    <button type="button" aria-haspopup="dialog" onClick={(e) => ask(e.currentTarget, { kind })} className={`${primary ? primaryButton : kind === "delete" ? dangerButton : secondaryButton} grow basis-[45%] whitespace-nowrap`}>
      {label}
    </button>
  );

  let asked: ReactNode = null;
  if (s !== null && doing !== null) {
    if (doing.kind === "pay") {
      asked = (
        <PayForm
          supplier={s}
          onClose={close}
          onStale={changed}
          onPaid={(paid) => {
            changed();
            const notice = paid.belowZero ? BELOW_ZERO : null;
            // Without the account, this window is all that shows what was paid.
            if (notice !== null || !books) setDoing({ kind: "payment", id: paid.id, known: paid, notice });
            else {
              setDoing(null);
              toast(`${paid.number} saved.`, "success");
            }
          }}
        />
      );
    } else if (doing.kind === "buy") {
      asked = (
        <PurchaseForm
          kind="purchase"
          supplierId={s.id}
          onClose={close}
          onSaved={(saved, notice, unsent) => {
            changed();
            if (notice !== null || unsent?.length) setDoing({ kind: "purchase", id: saved.id, notice, unsent });
            else {
              setDoing(null);
              toast(`${saved.number} saved.`, "success");
            }
          }}
        />
      );
    } else if (doing.kind === "purchase") {
      asked = <PurchaseView id={doing.id} notice={doing.notice} unsent={doing.unsent} onClose={close} onChanged={changed} />;
    } else if (doing.kind === "payment") {
      asked = <PaymentView id={doing.id} known={doing.known} notice={doing.notice} onClose={close} onChanged={changed} />;
    } else if (doing.kind === "edit") {
      asked = (
        <SupplierForm
          editing={s}
          onClose={close}
          onStale={changed}
          onOther={(other) => {
            setDoing(null);
            onOpen(other);
          }}
          onSaved={() => {
            setDoing(null);
            changed();
          }}
        />
      );
    } else if (doing.kind === "opening") {
      asked = (
        <OpeningForm
          supplier={s}
          onClose={close}
          onStale={changed}
          onSaved={() => {
            setDoing(null);
            changed();
          }}
        />
      );
    } else {
      const remove = doing.kind === "delete";
      asked = (
        <ActionDialog
          title={remove ? `Delete ${s.name}?` : s.archived ? `Take ${s.name} back?` : `Put ${s.name} away?`}
          method={remove ? "DELETE" : "POST"}
          path={remove ? `/suppliers/${s.id}` : `/suppliers/${s.id}/archive`}
          gone={remove}
          check="the suppliers"
          submit={remove ? "Delete" : s.archived ? "Take back" : "Put away"}
          dirty={false}
          // The API's words advise to put them away, which is already done.
          say={(failure) => (s.archived && (failure.code as string) === "SUPPLIER_IN_USE" ? "This supplier has been used, so it can't be deleted." : undefined)}
          draft={() => (remove ? undefined : { archived: !s.archived })}
          onClose={close}
          onRefused={(failure) => {
            changed();
            onRefused(failure, refresh);
          }}
          onSaved={() => {
            setDoing(null);
            if (remove) {
              onChanged();
              onClose();
            } else changed();
          }}
        >
          <p className="text-[14px] text-ink-muted">
            {remove ? "Only a supplier that was never used can be deleted." : s.archived ? "They can be chosen again for purchases." : "They stay in old records, and are not offered for new ones."}
          </p>
        </ActionDialog>
      );
    }
  }

  const facts: [string, string][] = s
    ? [
        ["Contact", s.contact],
        ["Phone", s.phone],
        ["Email", s.email],
        ["Address", s.address],
        ["State", s.stateCode ? stateText(s.stateCode) : ""],
        ["GSTIN", s.gstin],
        ["Days to pay", s.daysToPay === null ? "" : String(s.daysToPay)],
        ["Note", s.note],
        ["Owed before Vyom", books?.opening ? `${m(books.opening.amount)} on ${dayText(books.opening.date)}` : ""],
      ]
    : [];

  return (
    <>
      {(asked === null || (place === "beside" && wide)) && (
        <Modal title={s ? s.name : "Supplier"} onClose={onClose} place={place}>
          <div className="space-y-4">
            {error !== null && s !== null && <RetryNotice message={error} onRetry={reload} />}
            {s === null ? (
              <HereLoading error={error} onRetry={reload} />
            ) : (
              <>
                {s.archived && <p className="text-[14px] font-semibold text-ink">Put away</p>}
                {books && (
                  <div>
                    <p className={`num text-[30px] leading-tight font-bold text-ink ${wrap}`}>{owedText(books.balance, currency)}</p>
                    {!books.final && <p className="text-[14px] font-medium text-warn">The balance is not final: a price is missing.</p>}
                    {isAbove(books.overdue) && <p className="num text-[15px] font-semibold text-danger">{`Overdue ${m(books.overdue)}`}</p>}
                    {isAbove(books.advance) && <p className="num text-[15px] font-semibold text-ink">{`Advance ${m(books.advance)}`}</p>}
                  </div>
                )}
                {!s.archived && !closed && (can("purchases.pay") || can("purchases.create")) && (
                  <div className="flex flex-wrap gap-2.5">
                    {can("purchases.pay") && act("pay", "Pay", true)}
                    {can("purchases.create") && act("buy", "New purchase")}
                  </div>
                )}

                {books && books.bills.length > 0 && (
                  <section aria-label="Bills" className="border-t border-line pt-3">
                    <h3 className={`mb-2 ${partTitle}`}>Bills</h3>
                    <ul className="divide-y divide-line-soft text-[14px]">
                      {books.bills.map((b) => (
                        <li key={b.purchaseId} className="py-2">
                          <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                            {b.opens ? (
                              <button type="button" aria-haspopup="dialog" onClick={(e) => ask(e.currentTarget, { kind: "purchase", id: b.purchaseId })} className={rowButton}>
                                {billName(b)}
                              </button>
                            ) : (
                              <span className={`min-w-0 font-medium text-ink ${wrap}`}>{billName(b)}</span>
                            )}
                            <span className="num ml-auto font-bold whitespace-nowrap text-ink">{b.state === "paid" ? m(b.amount) : `${m(b.left)} left of ${m(b.amount)}`}</span>
                          </div>
                          <p className={`text-ink-muted ${wrap}`}>
                            <span className={b.state === "overdue" ? "font-semibold text-danger" : ""}>{STATE_TEXT[b.state]}</span>
                            {[b.dueDate && b.state !== "paid" ? `due ${dayText(b.dueDate)}` : "", b.branchName, b.final ? "" : "not final"].filter(Boolean).map((t) => ` · ${t}`).join("")}
                          </p>
                        </li>
                      ))}
                    </ul>
                  </section>
                )}

                {s.toCome && s.toCome.length > 0 && (
                  <section aria-label="Still to come" className="border-t border-line pt-3 text-[14px]">
                    <h3 className={`mb-2 ${partTitle}`}>Goods still to come</h3>
                    <ul>
                      {s.toCome.map((t) => {
                        const what = `${Number(t.qty)} ${t.unitName} of ${t.name} · ${t.number}`;
                        return (
                          <li key={`${t.returnId}-${t.lineNo}`}>
                            {t.opens ? (
                              <button type="button" aria-haspopup="dialog" onClick={(e) => ask(e.currentTarget, { kind: "purchase", id: t.purchaseId })} className={rowButton}>
                                {what}
                              </button>
                            ) : (
                              <span className={`text-ink-muted ${wrap}`}>{what}</span>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  </section>
                )}

                {books && books.payments.length > 0 && (
                  <section aria-label="Payments" className="border-t border-line pt-3">
                    <h3 className={`mb-2 ${partTitle}`}>Payments</h3>
                    <ul className="divide-y divide-line-soft text-[14px]">
                      {books.payments.map((p) => {
                        const what = `${p.number} · ${dayText(p.paidOn)} · ${p.branchName}${p.undone ? " · undone" : ""}`;
                        return (
                          <li key={p.id} className="flex flex-wrap items-center justify-between gap-x-3 py-1">
                            {p.opens ? (
                              <button type="button" aria-haspopup="dialog" onClick={(e) => ask(e.currentTarget, { kind: "payment", id: p.id })} className={rowButton}>
                                {what}
                              </button>
                            ) : (
                              <span className={`min-w-0 text-ink-muted ${wrap}`}>{what}</span>
                            )}
                            <span className={`num ml-auto font-semibold whitespace-nowrap text-ink ${p.undone ? "line-through" : ""}`}>{m(p.amount)}</span>
                          </li>
                        );
                      })}
                    </ul>
                  </section>
                )}

                {s.products.length > 0 && (
                  <section aria-label="Products bought" className="border-t border-line pt-3">
                    <h3 className={`mb-2 ${partTitle}`}>Products bought from them</h3>
                    <ul className="divide-y divide-line-soft text-[14px]">
                      {s.products.map((p) => (
                        <li key={p.variantId} className="flex flex-wrap items-baseline justify-between gap-x-3 py-2">
                          <span className={`min-w-0 font-medium text-ink ${wrap}`}>{p.name}</span>
                          <span className="num ml-auto text-ink-muted">{p.price != null ? `${m(p.price)} per ${p.unitName} · ${dayText(p.on)}` : dayText(p.on)}</span>
                        </li>
                      ))}
                    </ul>
                  </section>
                )}

                {books && <Account key={s.id} id={s.id} stamp={stamp} onPurchase={(button, purchase) => ask(button, { kind: "purchase", id: purchase })} />}

                <section aria-label="Details" className="space-y-3 border-t border-line pt-3">
                  <dl className="space-y-1 text-[15px]">
                    {facts
                      .filter(([, value]) => value !== "")
                      .map(([label, value]) => (
                        <div key={label} className="flex flex-wrap justify-between gap-x-3">
                          <dt className="text-ink-muted">{label}</dt>
                          <dd className={`ml-auto min-w-0 text-right font-semibold text-ink ${wrap}`}>{value}</dd>
                        </div>
                      ))}
                  </dl>
                  <div className="flex flex-wrap gap-2.5">
                    {can("suppliers.edit") && act("edit", "Edit")}
                    {books && !s.archived && !closed && (can("suppliers.edit") || can("suppliers.create")) && act("opening", "Owed before Vyom")}
                    {can("suppliers.status") && act("putAway", s.archived ? "Take back" : "Put away")}
                    {can("suppliers.edit") && act("delete", "Delete")}
                  </div>
                </section>
              </>
            )}
          </div>
        </Modal>
      )}
      {asked}
    </>
  );
}

// The supplier's entries, newest first, each with the balance just after it.
function Account({ id, stamp, onPurchase }: { id: string; stamp: number; onPurchase: (button: HTMLElement, purchaseId: string) => void }) {
  const { me } = useSession();
  const { currency } = me.shop;
  const [page, setPage] = useState<Entries | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let newest = true;
    api<Entries>("GET", `/suppliers/${id}/entries`).then(
      (read) => newest && (setPage(read), setError(null)),
      (failed: unknown) => newest && setError(messageOf(failed)),
    );
    return () => {
      newest = false;
    };
  }, [id, stamp, attempt]);
  const older = async () => {
    if (busy || !page?.next) return;
    setBusy(true);
    try {
      const next = await api<Entries>("GET", `/suppliers/${id}/entries?before=${page.next}`);
      setPage((p) => p && { items: [...p.items, ...next.items], next: next.next });
      setError(null);
    } catch (failed) {
      setError(messageOf(failed));
    }
    setBusy(false);
  };
  return (
    <section aria-label="Account" className="border-t border-line pt-3">
      <h3 className={`mb-2 ${partTitle}`}>Account</h3>
      {error !== null && <RetryNotice message={error} onRetry={() => setAttempt((n) => n + 1)} />}
      {page?.items.length === 0 && <p className="text-[14px] text-ink-muted">Nothing yet.</p>}
      <ul className="divide-y divide-line-soft text-[14px]">
        {page?.items.map((e) => (
          <li key={e.id} className="py-2">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3">
              <span className="min-w-0 font-medium text-ink">{ENTRY_TEXT[e.kind]}</span>
              <span className="num ml-auto font-bold whitespace-nowrap text-ink">{signedMoneyText(e.amount, currency)}</span>
            </div>
            <p className="num text-right text-[13px] whitespace-nowrap text-ink-muted">{`Balance ${balanceText(e.balance, currency)}`}</p>
            <p className={`text-[13px] text-ink-muted ${wrap}`}>{[dayText(e.on), e.branchName, e.actorName, e.note].filter(Boolean).join(" · ")}</p>
            {e.number !== "" &&
              (e.opens && e.purchaseId ? (
                <button type="button" aria-haspopup="dialog" onClick={(event) => onPurchase(event.currentTarget, e.purchaseId!)} className={rowButton}>
                  {e.number}
                </button>
              ) : (
                <p className={`text-[13px] text-ink-muted ${wrap}`}>{e.number}</p>
              ))}
          </li>
        ))}
      </ul>
      {page?.next && (
        <button type="button" onClick={() => void older()} aria-disabled={busy} className={`${secondaryButton} w-full aria-disabled:opacity-60`}>
          Show older
        </button>
      )}
    </section>
  );
}
