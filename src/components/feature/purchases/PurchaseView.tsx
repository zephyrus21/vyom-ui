"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { HereLoading } from "@/components/feature/cashbook/MoneyDialog.tsx";
import { ActionDialog } from "@/components/feature/customers/PaymentForm.tsx";
import type { Unsent } from "@/components/feature/expenses/ExpenseForm.tsx";
import { PhotoPicker } from "@/components/feature/expenses/PhotoPicker.tsx";
import { dangerSubmit, partTitle, dangerButton, labelClass, secondaryButton, textareaClass, FieldNotes, fieldAria } from "@/components/feature/settings/Field.tsx";
import { onRefused } from "@/components/feature/settings/form.ts";
import { RetryNotice } from "@/components/feature/stock/RetryNotice.tsx";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { BELOW_ZERO } from "@/components/feature/expenses/ExpenseForm.tsx";
import { Modal } from "@/components/ui/Modal.tsx";
import { useWide } from "@/components/ui/Page.tsx";
import { api, messageOf } from "@/lib/api.ts";
import { useBranch } from "@/lib/branch-store.ts";
import { billText, changeNotes, countText, mayRecordPurchases, type Changed, type PurchaseDetail } from "@/lib/purchase-form.ts";
import { dayOf, dayText, money, percent, timeText } from "@/lib/receipt-text.ts";
import { assetNo } from "@/shared/asset-rules.ts";
import { hasPermission } from "@/shared/permissions.ts";
import { returnable, type ReturnAnswer } from "@/lib/supplier-return.ts";
import { MAX_PURCHASE_PHOTOS } from "@/shared/purchase-schemas.ts";
import { PaymentView } from "@/components/feature/suppliers/PaymentView.tsx";
import { PurchaseForm } from "./PurchaseForm.tsx";
import { Arrived, GivenUp, UndoReturn } from "./Arrived.tsx";
import { ReturnForm } from "./ReturnForm.tsx";
import { Returns, type ReturnAct } from "./Returns.tsx";
import { SlipView } from "./ReturnSlip.tsx";
import { purchasesChanged } from "./unpriced.ts";

const STATE = { paid: "Paid", unpaid: "Unpaid", overdue: "Overdue" } as const;
const FIELD: Record<string, string> = {
  qty: "Quantity", price: "Price", gstRate: "GST rate", expiryDate: "Expiry date", billNo: "Bill number", billState: "Bill", billDate: "Bill date",
  note: "Note", supplier: "Supplier", inPieces: "Counted in pieces", cancelled: "Cancelled", line: "Line", discount: "Discount", charges: "Other charges", typedTotal: "Their bill says", dueDate: "Due date", pricesWithGst: "Prices include GST",
};
const AMOUNTS = ["price", "discount", "charges", "typedTotal"];
const DATES = ["billDate", "dueDate", "expiryDate"];
const BILL_STATE: Record<string, string> = { has: "has a number", later: "comes later", none: "no bill" };

export const chips = (p: { kind: PurchaseDetail["kind"]; cancelled: boolean; pricesMissing: boolean; billMissing: boolean; stillToCome: boolean }) =>
  [p.cancelled && "Cancelled", p.pricesMissing && (p.kind === "made" ? "Costs missing" : "Prices missing"), p.billMissing && "Bill missing", p.stillToCome && "Still to come"].filter((x): x is string => !!x);

// One purchase: what came in and what is left of it, its bill, and what may still be done with it.
// `place="beside"` is for the Purchases page; everywhere else it is a window whose place a question takes.
export function PurchaseView({
  id,
  place = "window",
  onClose,
  onChanged,
  notice = null,
  unsent = [],
}: {
  id: string;
  place?: "window" | "beside";
  onClose: () => void;
  onChanged: () => void;
  notice?: string | null;
  unsent?: Unsent[];
}) {
  const wide = useWide();
  const { me, refresh } = useSession();
  const { currency, timezone } = me.shop;
  const branch = useBranch((s) => s.activeBranchId);
  const [purchase, setPurchase] = useState<PurchaseDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [doing, setDoing] = useState<"edit" | "cancel" | "return" | { payment: string } | { act: ReturnAct; id: string; notice?: string | null } | null>(null);
  const [said, setSaid] = useState(notice);
  const [left, setLeft] = useState(unsent);
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState<number | null>(null);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const reload = useCallback(() => setAttempt((n) => n + 1), []);
  // Back from a dialog: where the button that asked is gone, to what was said about it, else to the purchase.
  const asker = useRef<HTMLElement | null>(null);
  const saidRef = useRef<HTMLParagraphElement>(null);
  const top = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (doing !== null || asker.current === null) return;
    const gone = !asker.current.isConnected;
    asker.current = null;
    if (gone) (saidRef.current ?? top.current)?.focus();
  }, [doing]);

  useEffect(() => {
    let newest = true;
    api<PurchaseDetail>("GET", `/purchases/${id}`).then(
      (read) => newest && (setPurchase(read), setError(null)),
      (failed: unknown) => newest && setError(messageOf(failed)),
    );
    return () => {
      newest = false;
    };
  }, [id, attempt]);

  const stale = () => {
    reload();
    onChanged();
  };
  const done = (next: PurchaseDetail, message: string | null = null) => {
    setPurchase(next);
    setDoing(null);
    setSaid(message);
    onChanged();
  };

  const p = purchase;
  const cost = hasPermission(me.user, "items.cost");
  const mayRecord = mayRecordPurchases(me.user);
  const here = p !== null && p.branchId === branch;
  const live = p !== null && !p.cancelled;
  const gone = p !== null && p.lines.some((l) => Number(l.gone) > 0);
  // The API cancels nothing while goods of it are returned; a return with goods arrived can't be undone.
  const backs = p?.returns.filter((r) => !r.undone) ?? [];
  const arrived = backs.some((r) => r.lines.some((l) => Number(l.arrived) > 0));
  const financial = hasPermission(me.user, "suppliers.financial");
  const m = (amount: string) => money(amount, currency);
  const mayReturn = hasPermission(me.user, "purchases.return") && cost;
  // The API takes no change from one who sees no prices once one is stored.
  const mayChange = cost || p?.somePriced === false;
  // A purchase of assets: they are its lines, and it is changed and cancelled from them, not here.
  const bought = p?.kind === "assets";
  const assetNos = p?.assetLines?.flatMap((l) => l.assets.map((a) => a.no)) ?? [];

  const photo = async (method: "PUT" | "DELETE", no: number, blob?: Blob) => {
    setBusy(true);
    setPhotoError(null);
    try {
      await api(method, `/purchases/${id}/photos/${no}`, blob);
      setLeft((all) => all.filter((u) => u.no !== no));
    } catch (failed) {
      setPhotoError(messageOf(failed));
    }
    reload();
    setBusy(false);
  };
  const freeNo = [1, 2, 3].slice(0, MAX_PURCHASE_PHOTOS).find((no) => !p?.photos.some((x) => x.no === no));
  const mayPhoto = live && here && mayRecord && p!.kind === "purchase";

  const row = (label: string, value: string, strong = false) => (
    <div className="flex flex-wrap justify-between gap-x-3">
      <dt className="text-ink-muted">{label}</dt>
      <dd className={`num ml-auto min-w-0 text-right [overflow-wrap:anywhere] ${strong ? "font-bold" : "font-semibold"} text-ink`}>{value}</dd>
    </div>
  );
  const changeText = (w: PurchaseDetail["history"][number]["what"][number]) => {
    const show = (v: unknown) => {
      if (v === null || v === undefined || v === "") return "nothing";
      if (typeof v === "boolean") return v ? "yes" : "no";
      if (w.field === "billState") return BILL_STATE[String(v)] ?? String(v);
      return AMOUNTS.includes(w.field) ? m(String(v)) : DATES.includes(w.field) ? dayText(String(v)) : String(v);
    };
    // A line added or removed: the value is its product.
    if (w.field === "line") return w.old === null || w.old === undefined ? `Added: ${show(w.new)}` : `Removed: ${show(w.old)}`;
    const field = w.field === "price" && p?.kind === "made" ? "Cost" : (FIELD[w.field] ?? w.field);
    const name = w.line === undefined ? field : `${w.name ?? `Line ${w.line}`} · ${field}`;
    // A cancellation has only its reason.
    return w.field === "cancelled" ? `${name}: ${show(w.new)}` : `${name}: ${show(w.old)} → ${show(w.new)}`;
  };

  const returned = (answer: ReturnAnswer) => done(answer.purchase, answer.belowZero ? BELOW_ZERO : null);
  const onReturn = () => {
    if (p === null || typeof doing !== "object" || doing === null || !("act" in doing)) return null;
    const row = p.returns.find((r) => r.id === doing.id);
    if (!row) return null;
    const props = { purchase: p, row, onClose: () => setDoing(null), onSaved: returned, onStale: stale };
    if (doing.act === "slip") return <SlipView returnId={row.id} billDate={p.billDate} notice={doing.notice} onClose={() => setDoing(null)} />;
    if (doing.act === "arrived") return <Arrived {...props} />;
    if (doing.act === "givenUp") return <GivenUp {...props} />;
    return <UndoReturn {...props} />;
  };
  const asked =
    p === null || doing === null ? null : typeof doing === "object" && "act" in doing ? (
      onReturn()
    ) : doing === "return" ? (
      <ReturnForm
        purchase={p}
        onClose={() => setDoing(null)}
        onStale={stale}
        onSaved={(answer) => {
          returned(answer);
          // The slip goes with the goods.
          setDoing({ act: "slip", id: answer.return.id, notice: `${answer.return.number} saved.` });
        }}
      />
    ) : typeof doing === "object" ? (
      <PaymentView id={doing.payment} onClose={() => setDoing(null)} onChanged={stale} />
    ) : doing === "edit" ? (
      <PurchaseForm kind={p.kind} editing={p} onClose={() => setDoing(null)} onSaved={done} onStale={stale} />
    ) : (
      <CancelDialog purchase={p} onClose={() => setDoing(null)} onDone={done} onStale={stale} />
    );
  const ask = (button: HTMLElement, next: NonNullable<typeof doing>) => {
    button.focus();
    asker.current = button;
    setDoing(next);
  };

  return (
    <>
      {(asked === null || (place === "beside" && wide)) && (
        <Modal title={p ? p.number : "Purchase"} onClose={onClose} place={place} busy={place === "beside" && busy}>
          <div className="space-y-4">
            {left.length > 0 && (
              <p role="alert" className="rounded-2xl bg-warn-bg px-3.5 py-2.5 text-[14px] font-semibold text-ink">
                The purchase is saved, but not every photo. Try again below.
              </p>
            )}
            {said !== null && (
              <p ref={saidRef} tabIndex={-1} role="alert" className="rounded-2xl bg-warn-bg px-3.5 py-2.5 text-[14px] font-semibold text-ink [overflow-wrap:anywhere]">
                {said}
              </p>
            )}
            {error !== null && p !== null && <RetryNotice message={error} onRetry={reload} />}
            {p === null ? (
              <HereLoading error={error} onRetry={reload} />
            ) : (
              <>
                <div ref={top} tabIndex={-1}>
                  <p className={`text-[19px] font-semibold text-ink [overflow-wrap:anywhere] ${p.cancelled ? "line-through" : ""}`}>{p.kind === "made" ? "Made here" : p.supplierName}</p>
                  <p className="text-[14px] text-ink-muted [overflow-wrap:anywhere]">{`${billText(p)} · ${p.branchName}`}</p>
                  {bought && <p className="text-[14px] font-semibold text-ink">Assets bought</p>}
                  {chips(p).length > 0 && (
                    <p className="mt-1 flex flex-wrap gap-1.5">
                      {chips(p).map((c) => (
                        <span key={c} className={`rounded-full px-2.5 py-0.5 text-sm font-medium ${c === "Cancelled" ? "bg-danger-bg text-danger" : "bg-warn-bg text-warn"}`}>
                          {c}
                        </span>
                      ))}
                    </p>
                  )}
                  {p.reason !== "" && <p className="text-[14px] text-ink [overflow-wrap:anywhere]">{`Reason: ${p.reason}`}</p>}
                </div>

                {p.amounts && (
                  <dl className="space-y-1 text-[15px]">
                    {p.kind !== "made" && row(bought ? "Assets" : "Goods", m(p.amounts.net))}
                    {p.kind !== "made" && Number(p.amounts.discount) > 0 && row("Discount, taken off the goods", m(p.amounts.discount))}
                    {p.kind !== "made" && row("GST", m(p.amounts.gst))}
                    {Number(p.amounts.charges) > 0 && row("Other charges", m(p.amounts.charges))}
                    {Number(p.amounts.rounding) !== 0 && row("Rounding", p.amounts.rounding.startsWith("-") ? `− ${m(p.amounts.rounding.slice(1))}` : m(p.amounts.rounding))}
                    {row(p.amounts.final ? "Total" : "Total, not final", m(p.amounts.total), true)}
                    {p.money && row(STATE[p.money.state], p.money.state === "paid" ? m(p.money.owed) : `${m(p.money.left)} left to pay`)}
                    {p.money?.dueDate && p.money.state !== "paid" && row("Due", dayText(p.money.dueDate))}
                  </dl>
                )}

                {bought && (
                  <section aria-label="Assets" className="space-y-1 border-t border-line pt-2">
                    <ul className="divide-y divide-line-soft">
                      {p.assetLines?.map((l) => (
                        <li key={l.lineNo} className="py-2 text-[14px]">
                          <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                            <span className="min-w-0 text-[15px] font-semibold text-ink [overflow-wrap:anywhere]">{l.name}</span>
                            {l.total !== undefined && <span className="num ml-auto font-bold whitespace-nowrap text-ink">{m(l.total)}</span>}
                          </div>
                          <p className="text-ink-muted">{[`${l.howMany} bought`, l.price === undefined ? "" : `${m(l.price)} each`, l.price === undefined ? "" : `GST ${percent(l.gstRate)}`].filter(Boolean).join(" · ")}</p>
                          <p className="flex flex-wrap gap-x-4">
                            {l.assets.map((a) => (
                              <Link key={a.id} href={`/assets?search=${assetNo(a.no)}`} className="inline-flex min-h-11 items-center font-semibold text-primary-ink underline underline-offset-4">
                                {assetNos.length === 1 ? "Open in Assets" : `Open ${assetNo(a.no)} in Assets`}
                              </Link>
                            ))}
                          </p>
                        </li>
                      ))}
                    </ul>
                    {live && assetNos.length > 0 && mayRecord && me.branches.some((b) => b.id === p.branchId && (me.user.role === "Owner" || b.isOpen)) && <p className="text-[14px] text-ink-muted">To change or cancel this purchase, open one of its assets.</p>}
                  </section>
                )}
                {!bought && <section aria-label="Products" className="border-t border-line pt-2">
                  <ul className="divide-y divide-line-soft">
                    {p.lines.map((l) => (
                      <li key={l.lineNo} className="py-2 text-[14px]">
                        <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                          <span className="min-w-0 text-[15px] font-semibold text-ink [overflow-wrap:anywhere]">{l.name}</span>
                          {l.total !== undefined && l.price !== null && <span className="num ml-auto font-bold whitespace-nowrap text-ink">{m(l.total)}</span>}
                        </div>
                        <p className="text-ink-muted [overflow-wrap:anywhere]">
                          {[
                            `${Number(l.qty)} ${l.inPieces ? l.pieceName ?? l.unitName : l.unitName}`,
                            l.price === undefined ? "" : l.price === null ? `${p.kind === "made" ? "cost" : "price"} missing` : `${p.kind === "made" ? "cost " : ""}${m(l.price)} each`,
                            p.kind === "purchase" && l.price !== undefined ? `GST ${percent(l.gstRate)}` : "",
                            l.expiryDate ? `expires ${dayText(l.expiryDate)}` : "",
                          ].filter(Boolean).join(" · ")}
                        </p>
                        {live && (
                          <p className="text-ink">
                            {[
                              `Left: ${countText(l.onHand, l)}`,
                              Number(l.replacementOnHand ?? 0) > 0 ? `from replacements: ${countText(l.replacementOnHand!, l)}` : "",
                              Number(l.gone) > 0 ? `gone: ${countText(l.gone, l)}` : "",
                              Number(l.settled) > 0 ? `went to sales that had waited: ${countText(l.settled, l)}` : "",
                            ].filter(Boolean).join(" · ")}
                          </p>
                        )}
                      </li>
                    ))}
                  </ul>
                </section>}
                {p.note !== "" && <p className="text-[14px] text-ink [overflow-wrap:anywhere]">{`Note: ${p.note}`}</p>}

                {(p.photos.length > 0 || mayPhoto) && (
                  <div className="space-y-2">
                    {!cost && p.photos.length > 0 && <p className="text-[14px] text-ink-muted">{`Photos of the bill added: ${p.photos.length}.`}</p>}
                    <div className="flex flex-wrap gap-3">
                      {cost &&
                        p.photos.map((x) => (
                          <div key={x.no} className="space-y-1">
                            <a href={`/api/purchases/${p.id}/photos/${x.no}?v=${x.version}`} target="_blank" rel="noreferrer">
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img src={`/api/purchases/${p.id}/photos/${x.no}?v=${x.version}`} alt={`Photo ${x.no}`} width={96} height={96} className="h-24 w-24 rounded-xl border border-line object-cover" />
                            </a>
                            {mayPhoto && removing !== x.no && (
                              <button type="button" aria-label={`Remove photo ${x.no}`} onClick={() => setRemoving(x.no)} className="min-h-11 text-[13px] text-link">
                                Remove
                              </button>
                            )}
                          </div>
                        ))}
                    </div>
                    {removing !== null && (
                      <div className="space-y-2 rounded-xl border border-line bg-surface p-3">
                        <p role="alert" className="text-[14px] font-semibold text-ink">{`Remove photo ${removing} for good?`}</p>
                        <div className="flex flex-wrap gap-2">
                          <button type="button" aria-disabled={busy} className={dangerSubmit} onClick={() => !busy && (setRemoving(null), void photo("DELETE", removing))}>
                            {`Yes, remove photo ${removing}`}
                          </button>
                          <button autoFocus type="button" className={secondaryButton} onClick={() => setRemoving(null)}>
                            Keep it
                          </button>
                        </div>
                      </div>
                    )}
                    {mayPhoto &&
                      left.map((u) => (
                        <button key={u.no} type="button" aria-disabled={busy} onClick={() => !busy && void photo("PUT", u.no, u.blob)} className={`${secondaryButton} w-full`}>
                          {`Try photo ${u.no} again`}
                        </button>
                      ))}
                    {mayPhoto && freeNo !== undefined && <PhotoPicker label="Add a photo of the bill" onPick={(blob) => void photo("PUT", freeNo, blob)} />}
                    {busy && <p role="status" className="text-[14px] text-ink-muted">Saving the photo…</p>}
                    {photoError !== null && <p role="alert" className="text-[14px] font-semibold text-ink">{photoError}</p>}
                  </div>
                )}

                {p.payments.length > 0 && (
                  <section aria-label="Payments" className="space-y-1 text-[14px]">
                    <h3 className={`mb-2 ${partTitle}`}>Payments</h3>
                    <ul>
                      {p.payments.map((x) => (
                        <li key={x.id} className={`flex flex-wrap items-center justify-between gap-x-3 ${x.undone ? "line-through" : ""}`}>
                          {financial && x.opens ? (
                            <button type="button" aria-haspopup="dialog" onClick={(event) => ask(event.currentTarget, { payment: x.id })} className="min-h-11 min-w-0 text-left text-link [overflow-wrap:anywhere]">
                              {`${x.number} · ${dayText(x.paidOn)} · ${x.branchName}`}
                            </button>
                          ) : (
                            <span className="min-w-0 text-ink-muted [overflow-wrap:anywhere]">{`${x.number} · ${dayText(x.paidOn)} · ${x.branchName}`}</span>
                          )}
                          <span className="num ml-auto font-semibold text-ink">{m(x.amount)}</span>
                        </li>
                      ))}
                    </ul>
                  </section>
                )}

                {p.returns.length > 0 && <Returns purchase={p} may={live && here && mayReturn} onAct={(button, act, row) => ask(button, { act, id: row.id })} />}

                {p.cancelled && financial && hasPermission(me.user, "purchases.pay") && p.payments.some((x) => !x.undone) && (
                  <div className="space-y-2 rounded-2xl bg-warn-bg px-3.5 py-2.5 text-[14px] text-ink">
                    <p className="font-semibold">{"What was paid for it now pays other bills, or is an advance. If it never happened, undo it."}</p>
                    <div className="flex flex-wrap gap-2">
                      {p.payments
                        .filter((x) => !x.undone && x.opens)
                        .map((x) => (
                          <button key={x.id} type="button" aria-haspopup="dialog" onClick={(event) => ask(event.currentTarget, { payment: x.id })} className={`${secondaryButton} min-w-0 [overflow-wrap:anywhere]`}>
                            {`Undo ${x.number}`}
                          </button>
                        ))}
                    </div>
                  </div>
                )}

                <p className="text-[13px] text-ink-muted [overflow-wrap:anywhere]">{`Recorded by ${p.actorName}, ${dayOf(p.at, timezone)} ${timeText(p.at, timezone)}`}</p>
                {p.history.length > 0 && (
                  <details>
                    <summary className="flex min-h-11 cursor-pointer items-center text-[15px] font-medium text-ink">{`History (${p.history.length})`}</summary>
                    <ul className="space-y-2 text-[14px]">
                      {p.history.map((h) => (
                        <li key={h.at}>
                          <p className="text-ink-muted [overflow-wrap:anywhere]">{`${h.actorName}, ${dayOf(h.at, timezone)} ${timeText(h.at, timezone)}`}</p>
                          {h.what.map((w, i) => (
                            <p key={i} className="text-ink [overflow-wrap:anywhere]">
                              {changeText(w)}
                            </p>
                          ))}
                        </li>
                      ))}
                    </ul>
                  </details>
                )}

                {live && !bought && (mayRecord || mayReturn) && !here && <p className="text-[14px] text-ink [overflow-wrap:anywhere]">{`This purchase is from ${p.branchName}. Switch to that branch to change it.`}</p>}
                {live && !bought && (mayRecord || mayReturn) && here && (
                  <div className="space-y-2">
                    {mayRecord && (gone || backs.length > 0) && (
                      <p className="text-[14px] text-ink-muted">
                        {backs.length === 0
                          ? "Some of it is already gone, so it can't be cancelled."
                          : arrived
                            ? "Goods of it were returned and a replacement arrived, so it can't be cancelled."
                            : `It can't be cancelled before the ${backs.length === 1 ? "return is" : "returns are"} undone.`}
                      </p>
                    )}
                    {mayRecord && !mayChange && <p className="text-[14px] text-ink-muted">{`${p.kind === "made" ? "Costs" : "Prices"} are entered, so only someone who sees ${p.kind === "made" ? "costs" : "prices"} can change it.`}</p>}
                    <div className="flex flex-wrap gap-2.5">
                      {mayReturn && p.kind === "purchase" && p.lines.some((l) => returnable(l) > 0n) && (
                        <button type="button" aria-haspopup="dialog" onClick={(event) => ask(event.currentTarget, "return")} className={`${secondaryButton} grow`}>
                          Return goods
                        </button>
                      )}
                      {mayRecord && mayChange && (
                        <button type="button" onClick={(event) => ask(event.currentTarget, "edit")} className={`${secondaryButton} grow`}>
                          Change
                        </button>
                      )}
                      {mayRecord && !gone && backs.length === 0 && (
                        <button type="button" onClick={(event) => ask(event.currentTarget, "cancel")} className={`${dangerButton} grow`}>
                          Cancel purchase
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </Modal>
      )}
      {asked}
    </>
  );
}

function CancelDialog({ purchase, onClose, onDone, onStale }: { purchase: PurchaseDetail; onClose: () => void; onDone: (next: PurchaseDetail, message?: string | null) => void; onStale: () => void }) {
  const { refresh } = useSession();
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string>();
  // What was on screen when this was opened: a later read behind it must not be cancelled unseen.
  const [version] = useState(purchase.version);
  const paid = purchase.payments.some((x) => !x.undone);
  return (
    <ActionDialog<Changed>
      title={`Cancel ${purchase.number}`}
      path={`/purchases/${purchase.id}/cancel`}
      keyed
      check="the purchases"
      submit="Cancel purchase"
      danger
      dirty={reason !== ""}
      draft={() => {
        const missing = reason.trim() === "" ? "Say why." : undefined;
        setError(missing);
        return missing ? null : { version, reason: reason.trim() };
      }}
      onClose={onClose}
      say={(failure) => ((failure.code as string) === "PURCHASE_CHANGED" ? "This purchase was changed by someone else. Close this and look." : undefined)}
      onSaved={(answer) => {
        if (!answer?.purchase) throw new Error("no purchase");
        purchasesChanged();
        onDone(answer.purchase, ["Cancelled.", ...changeNotes(answer)].join(" "));
      }}
      onRefused={(failure) => {
        onStale();
        onRefused(failure, refresh);
      }}
    >
      <p className="text-[14px] text-ink-muted">{`${purchase.kind === "purchase" ? "Its stock and what is owed for it go" : "Its stock goes"}. The purchase stays in the list, crossed out.`}</p>
      {paid && <p className="text-[14px] text-ink">What was paid for it pays the oldest bills, or becomes an advance. A payment that never happened has to be undone separately.</p>}
      <div className="min-w-0">
        <label htmlFor="purchase-reason" className={labelClass}>
          Reason
        </label>
        <textarea id="purchase-reason" rows={2} maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} className={textareaClass} {...fieldAria("purchase-reason", { error })} />
        <FieldNotes id="purchase-reason" error={error} />
      </div>
    </ActionDialog>
  );
}
