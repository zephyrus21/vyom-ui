"use client";

import { useCallback, useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { ActionDialog } from "@/components/feature/customers/PaymentForm.tsx";
import { CashQuestion } from "@/components/feature/cashbook/CashQuestion.tsx";
import { labelClass, primaryButton, secondaryButton, textareaClass, FieldNotes, fieldAria } from "@/components/feature/settings/Field.tsx";
import { onRefused } from "@/components/feature/settings/form.ts";
import { RetryNotice } from "@/components/feature/stock/RetryNotice.tsx";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { Modal } from "@/components/ui/Modal.tsx";
import { api, messageOf } from "@/lib/api.ts";
import { useBranch } from "@/lib/branch-store.ts";
import { useHere } from "@/lib/cashbook.ts";
import { blankPay, firstDay, paymentOf, WAY_TEXT, type PayValues } from "@/lib/expense-form.ts";
import { dayText, money, timeText } from "@/lib/receipt-text.ts";
import { MAX_EXPENSE_PHOTOS, type ExpenseDetail } from "@/shared/expense-schemas.ts";
import { hasPermission } from "@/shared/permissions.ts";
import { todayIn } from "@/shared/stock-rules.ts";
import { ExpenseForm, type Unsent } from "./ExpenseForm.tsx";
import { DayField, PayFields, WhenQuestion } from "./PayFields.tsx";
import { PhotoPicker } from "./PhotoPicker.tsx";
import { expensesChanged } from "./waiting.ts";

export function stateText(e: { state: ExpenseDetail["state"]; taken: boolean }): string {
  if (e.state === "waiting") return e.taken ? "Waiting, cash taken" : "Waiting";
  return e.state === "paid" ? "Paid" : e.state === "refused" ? "Refused" : "Cancelled";
}

type Doing = "edit" | "pay" | "refuse" | "cancel";

// One expense: what it is, its photos, and what may still be done with it.
export function ExpenseView({ expenseId, notice = null, unsent = [], onClose, onChanged }: { expenseId: string; notice?: string | null; unsent?: Unsent[]; onClose: () => void; onChanged: () => void }) {
  const { me } = useSession();
  const { currency, timezone } = me.shop;
  const branch = useBranch((s) => s.activeBranchId);
  const [expense, setExpense] = useState<ExpenseDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [doing, setDoing] = useState<Doing | null>(null);
  const [said, setSaid] = useState(notice);
  const [left, setLeft] = useState(unsent);
  const [busy, setBusy] = useState(false);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const reload = useCallback(() => setAttempt((n) => n + 1), []);

  useEffect(() => {
    let newest = true;
    api<ExpenseDetail>("GET", `/expenses/${expenseId}`).then(
      (read) => newest && (setExpense(read), setError(null)),
      (failed: unknown) => newest && setError(messageOf(failed)),
    );
    return () => {
      newest = false;
    };
  }, [expenseId, attempt]);

  const done = (next: ExpenseDetail, message: string | null = null) => {
    setExpense(next);
    setDoing(null);
    setSaid(message);
    expensesChanged();
    onChanged();
  };

  if (expense !== null && doing === "edit") return <ExpenseForm edit={expense} onClose={() => setDoing(null)} onDone={done} onStale={reload} />;
  if (expense !== null && doing === "pay") return <PayDialog expense={expense} onClose={() => setDoing(null)} onDone={done} onStale={reload} />;
  if (expense !== null && doing !== null) return <UndoDialog expense={expense} what={doing as "refuse" | "cancel"} onClose={() => setDoing(null)} onDone={done} onStale={reload} />;

  const e = expense;
  const canPay = hasPermission(me.user, "expense.pay");
  const here = e !== null && e.branchId === branch;
  const waiting = e?.state === "waiting";
  const mayEdit = e !== null && ((waiting && (e.mine || canPay)) || (e.state === "paid" && canPay));
  const mayPay = waiting && canPay;
  const mayRefuse = e !== null && waiting && (e.mine || canPay);
  const mayCancel = e?.state === "paid" && hasPermission(me.user, "expense.cancel");

  const photo = async (method: "PUT" | "DELETE", no: number, blob?: Blob) => {
    setBusy(true);
    setPhotoError(null);
    try {
      await api(method, `/expenses/${expenseId}/photos/${no}`, blob);
      const rest = left.filter((u) => u.no !== no);
      setLeft(rest);
      if (rest.length === 0) setSaid(null);
    } catch (failed) {
      setPhotoError(messageOf(failed));
    }
    reload();
    setBusy(false);
  };
  const freeNo = [1, 2, 3].slice(0, MAX_EXPENSE_PHOTOS).find((no) => !e?.photos.some((p) => p.no === no));

  const line = (label: string, value: string) => (
    <div className="flex flex-wrap justify-between gap-x-3">
      <dt className="text-ink-muted">{label}</dt>
      <dd className="ml-auto min-w-0 text-right font-semibold text-ink [overflow-wrap:anywhere]">{value}</dd>
    </div>
  );

  return (
    <Modal title={e ? e.number : "Expense"} onClose={onClose}>
      <div className="space-y-4">
        {said !== null && (
          <p role="alert" className="rounded-xl border border-line bg-warn-bg px-3.5 py-2.5 text-[14px] font-semibold text-ink [overflow-wrap:anywhere]">
            {said}
          </p>
        )}
        {error !== null && <RetryNotice message={error} onRetry={reload} />}
        {e === null ? (
          error === null && (
            <p role="status" className="flex items-center gap-2 text-[14px] text-ink-muted">
              <Loader2 size={16} className="animate-spin" aria-hidden /> Loading…
            </p>
          )
        ) : (
          <>
            <p className="num text-[22px] font-extrabold text-ink">{money(e.amount, currency)}</p>
            <dl className="space-y-1.5 text-[14px]">
              {line("For", e.categoryName)}
              {line("State", stateText(e))}
              {line("Day", dayText(e.costDate))}
              {e.paidDate !== null && e.paidDate !== e.costDate && line("Paid on", dayText(e.paidDate))}
              {e.parts.map((p) => (
                <div key={p.way} className="flex flex-wrap justify-between gap-x-3">
                  <dt className="min-w-0 text-ink-muted [overflow-wrap:anywhere]">{p.accountName ? `${WAY_TEXT[p.way]} · ${p.accountName}` : WAY_TEXT[p.way]}</dt>
                  <dd className="num ml-auto font-semibold text-ink">{money(p.amount, currency)}</dd>
                </div>
              ))}
              {e.payee !== "" && line("Paid to", e.payee)}
              {e.payeeBillNo !== "" && line("Their bill", e.payeeBillNo)}
              {e.gst !== null && line("GST in it", money(e.gst, currency))}
              {e.note !== "" && line("Note", e.note)}
              {line("Recorded by", `${e.recordedBy}, ${dayText(todayIn(timezone, new Date(e.at)))} ${timeText(e.at, timezone)}`)}
              {e.decidedBy !== null && line(`${stateText(e)} by`, e.decidedBy)}
              {e.reason !== "" && line("Reason", e.reason)}
            </dl>

            {(e.photos.length > 0 || (mayEdit && here)) && (
              <div className="space-y-2">
                <div className="flex flex-wrap gap-3">
                  {e.photos.map((p) => (
                    <div key={p.no} className="space-y-1">
                      <a href={`/api/expenses/${e.id}/photos/${p.no}?v=${p.version}`} target="_blank" rel="noreferrer">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={`/api/expenses/${e.id}/photos/${p.no}?v=${p.version}`} alt={`Photo ${p.no}`} width={96} height={96} className="h-24 w-24 rounded-xl border border-line object-cover" />
                      </a>
                      {mayEdit && here && (
                        <button type="button" aria-label={`Remove photo ${p.no}`} aria-disabled={busy} onClick={() => !busy && void photo("DELETE", p.no)} className="min-h-11 text-[13px] font-bold text-ink underline">
                          Remove
                        </button>
                      )}
                    </div>
                  ))}
                </div>
                {mayEdit &&
                  here &&
                  left.map((u) => (
                    <button key={u.no} type="button" aria-disabled={busy} onClick={() => !busy && void photo("PUT", u.no, u.blob)} className={`${secondaryButton} w-full`}>
                      {`Try photo ${u.no} again`}
                    </button>
                  ))}
                {mayEdit && here && freeNo !== undefined && <PhotoPicker label="Add a photo of the bill" onPick={(blob) => void photo("PUT", freeNo, blob)} />}
                {busy && (
                  <p role="status" className="text-[14px] text-ink-muted">
                    Saving the photo…
                  </p>
                )}
                {photoError !== null && (
                  <p role="alert" className="text-[14px] font-semibold text-ink">
                    {photoError}
                  </p>
                )}
              </div>
            )}

            {!here && (mayEdit || mayPay || mayCancel) && <p className="text-[14px] text-ink [overflow-wrap:anywhere]">{`This expense is from ${e.branchName}. Switch to that branch to change it.`}</p>}
            {here && (
              <div className="flex flex-wrap gap-2.5">
                {mayPay && (
                  <button type="button" onClick={() => setDoing("pay")} className={`${primaryButton} flex-1`}>
                    {e.taken ? "Approve" : "Approve and pay"}
                  </button>
                )}
                {mayEdit && (
                  <button type="button" onClick={() => setDoing("edit")} className={`${secondaryButton} flex-1`}>
                    Edit
                  </button>
                )}
                {mayRefuse && (
                  <button type="button" onClick={() => setDoing("refuse")} className={`${secondaryButton} flex-1`}>
                    {e.mine ? "Withdraw" : "Refuse"}
                  </button>
                )}
                {mayCancel && (
                  <button type="button" onClick={() => setDoing("cancel")} className={`${secondaryButton} flex-1`}>
                    Cancel expense
                  </button>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}

type ActionProps = { expense: ExpenseDetail; onClose: () => void; onDone: (next: ExpenseDetail) => void; onStale: () => void };

const summary = (e: ExpenseDetail, currency: string) => (
  <p className="text-[15px] font-bold text-ink [overflow-wrap:anywhere]">{`${money(e.amount, currency)} · ${e.categoryName}${e.payee ? ` · ${e.payee}` : ""}`}</p>
);

// Approving a waiting expense. With the cash already taken there is nothing to choose.
function PayDialog({ expense, onClose, onDone, onStale }: ActionProps) {
  const { me, refresh } = useSession();
  const { currency, timezone } = me.shop;
  const today = todayIn(timezone);
  const { here, error: hereError, reload } = useHere(!expense.taken);
  const [values, setValues] = useState<PayValues>(blankPay);
  const [problem, setProblem] = useState<string>();
  const set = (patch: Partial<PayValues>) => {
    setValues((v) => ({ ...v, ...patch }));
    setProblem(undefined);
  };
  const date = values.date ?? today;
  return (
    <ActionDialog<ExpenseDetail>
      title={`Approve ${expense.number}`}
      path={`/expenses/${expense.id}/pay`}
      keyed
      check="the expense"
      submit={expense.state !== "waiting" ? null : expense.taken ? "Approve" : "Pay"}
      dirty={values !== blankPay}
      draft={() => {
        if (expense.taken) return { version: expense.version, pay: null };
        if (here === null) {
          reload();
          return null;
        }
        const made = paymentOf(values, expense.amount, date, { today, accounts: here.accounts.filter((a) => !a.archived).length, lastCountAt: here.lastCountAt, timezone });
        setProblem(made.problem);
        return made.pay ? { version: expense.version, pay: made.pay } : null;
      }}
      onClose={onClose}
      onSaved={(next) => {
        if (!next?.number) throw new Error("no expense");
        onDone(next);
      }}
      onRefused={(failure) => {
        onStale();
        onRefused(failure, refresh);
      }}
    >
      {summary(expense, currency)}
      {expense.taken ? (
        <p className="text-[14px] text-ink-muted">The cash is already out of the drawer.</p>
      ) : (
        <>
          <PayFields values={values} onChange={set} here={here} amount={expense.amount} error={problem} />
          {hereError !== null && here === null && <RetryNotice message={hereError} onRetry={reload} />}
          <DayField id="expense-pay-day" label="Day it was paid" value={date} today={today} min={firstDay(today)} onChange={(day) => set({ date: day })} />
          <WhenQuestion values={values} date={date} here={here} onChange={(when) => set({ when })} />
        </>
      )}
    </ActionDialog>
  );
}

// Refusing, withdrawing or cancelling, with a reason. The API asks about the cash when a count already covered it.
function UndoDialog({ expense, what, onClose, onDone, onStale }: ActionProps & { what: "refuse" | "cancel" }) {
  const { me, refresh } = useSession();
  // One key: the answer to the cash question is the same request.
  const [requestKey] = useState(() => crypto.randomUUID());
  const [reason, setReason] = useState("");
  const [asked, setAsked] = useState<{ lastCountAt: string | null } | null>(null);
  const [cashBack, setCashBack] = useState<"now" | "wrong" | null>(null);
  const [errors, setErrors] = useState<{ reason?: string; cashBack?: string }>({});
  const verb = what === "cancel" ? "Cancel expense" : expense.mine ? "Withdraw" : "Refuse";
  const possible = expense.state === (what === "cancel" ? "paid" : "waiting");
  return (
    <ActionDialog<ExpenseDetail>
      title={`${what === "cancel" ? "Cancel" : verb} ${expense.number}`}
      path={`/expenses/${expense.id}/${what}`}
      keyed
      check="the expense"
      submit={possible ? verb : null}
      dirty={reason !== ""}
      draft={() => {
        const found = {
          reason: reason.trim() === "" ? "Say why." : undefined,
          cashBack: asked !== null && cashBack === null ? "Choose one." : undefined,
        };
        setErrors(found);
        if (found.reason || found.cashBack) return null;
        return { requestKey, version: expense.version, reason: reason.trim(), ...(cashBack !== null && { cashBack }) };
      }}
      onClose={onClose}
      onSaved={(next) => {
        if (!next?.number) throw new Error("no expense");
        onDone(next);
      }}
      onRefused={(failure) => {
        if (failure.code === "CASH_QUESTION") return setAsked({ lastCountAt: (failure.details?.lastCountAt as string | undefined) ?? null });
        onStale();
        onRefused(failure, refresh);
      }}
    >
      {summary(expense, me.shop.currency)}
      {what === "cancel" && <p className="text-[14px] text-ink-muted">The money goes back where it came from, today.</p>}
      <div className="min-w-0">
        <label htmlFor="expense-reason" className={labelClass}>
          Reason
        </label>
        <textarea id="expense-reason" rows={2} maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} className={textareaClass} {...fieldAria("expense-reason", { error: errors.reason })} />
        <FieldNotes id="expense-reason" error={errors.reason} />
      </div>
      {asked !== null && (
        <div>
          <CashQuestion kind="undo" legend="Has the cash come back now?" lastCountAt={asked.lastCountAt} value={cashBack} onChange={setCashBack} />
          <FieldNotes id="expense-cash-back" error={errors.cashBack} />
        </div>
      )}
    </ActionDialog>
  );
}
