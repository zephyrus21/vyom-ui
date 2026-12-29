"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useCashBack } from "@/components/feature/cashbook/CashQuestion.tsx";
import { HereLoading } from "@/components/feature/cashbook/MoneyDialog.tsx";
import { ActionDialog } from "@/components/feature/customers/PaymentForm.tsx";
import { dangerSubmit, dangerButton, labelClass, primaryButton, secondaryButton, textareaClass, FieldNotes, fieldAria } from "@/components/feature/settings/Field.tsx";
import { onRefused } from "@/components/feature/settings/form.ts";
import { RetryNotice } from "@/components/feature/stock/RetryNotice.tsx";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { Modal } from "@/components/ui/Modal.tsx";
import { useWide } from "@/components/ui/Page.tsx";
import { api, messageOf } from "@/lib/api.ts";
import { useBranch } from "@/lib/branch-store.ts";
import { useHere, useWhen } from "@/lib/cashbook.ts";
import { blankPay, firstDay, monthsOf, paymentOf, WAY_TEXT, type PayValues } from "@/lib/expense-form.ts";
import { monthText } from "@/lib/attendance.ts";
import { dayText, money, timeText } from "@/lib/receipt-text.ts";
import { assetNo } from "@/shared/asset-rules.ts";
import { MAX_EXPENSE_PHOTOS, MONTHS_PROBLEM, type ExpenseDetail } from "@/shared/expense-schemas.ts";
import { hasPermission } from "@/shared/permissions.ts";
import { todayIn } from "@/shared/stock-rules.ts";
import { BELOW_ZERO, ExpenseForm, MonthsBox, type Unsent } from "./ExpenseForm.tsx";
import { DayField, PayFields, WhenQuestion } from "./PayFields.tsx";
import { PhotoPicker } from "./PhotoPicker.tsx";
import { expensesChanged } from "./waiting.ts";

export function stateText(e: { state: ExpenseDetail["state"]; taken: boolean }): string {
  if (e.state === "waiting") return e.taken ? "Waiting, cash taken" : "Waiting";
  return e.state === "paid" ? "Paid" : e.state === "refused" ? "Refused" : "Cancelled";
}

type Doing = "edit" | "months" | "pay" | "refuse" | "cancel";

// One expense: what it is, its photos, and what may still be done with it.
// `place="beside"` is for the Expenses page: there, on a wide screen, it lies beside the list and stays while something
// is asked over it. Everywhere else it is a window whose place the question takes.
export function ExpenseView({ expenseId, notice = null, unsent = [], onClose, onChanged, place = "window" }: { expenseId: string; notice?: string | null; unsent?: Unsent[]; onClose: () => void; onChanged: () => void; place?: "window" | "beside" }) {
  const wide = useWide();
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
  const [removing, setRemoving] = useState<number | null>(null);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const reload = useCallback(() => setAttempt((n) => n + 1), []);
  // Beside the list, what was asked may take its button away with it: the focus goes to what the expense now says,
  // which also brings that into view.
  const outcome = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (doing === null && place === "beside" && wide && document.activeElement === document.body) outcome.current?.focus();
  }, [doing, expense, place, wide]);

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

  const stale = () => {
    reload();
    expensesChanged();
    onChanged();
  };

  const done = (next: ExpenseDetail, message: string | null = null) => {
    setExpense(next);
    setDoing(null);
    setSaid(message);
    expensesChanged();
    onChanged();
  };

  // The button takes the focus first, so that it comes back to it when what was asked is closed.
  const ask = (button: HTMLElement, next: Doing) => {
    button.focus();
    setDoing(next);
  };
  const asked =
    expense === null || doing === null ? null : doing === "edit" ? (
      <ExpenseForm edit={expense} onClose={() => setDoing(null)} onDone={done} onStale={stale} />
    ) : doing === "months" ? (
      <MonthsDialog expense={expense} onClose={() => setDoing(null)} onDone={done} onStale={stale} />
    ) : doing === "pay" ? (
      <PayDialog expense={expense} onClose={() => setDoing(null)} onDone={done} onStale={stale} />
    ) : (
      <UndoDialog expense={expense} what={doing} onClose={() => setDoing(null)} onDone={done} onStale={stale} />
    );

  const e = expense;
  const canPay = hasPermission(me.user, "expense.pay");
  // A branch that is archived can't be switched to: its paid expenses are cancelled from another one.
  const gone = e !== null && !me.branches.some((b) => b.id === e.branchId);
  const here = e !== null && e.branchId === branch;
  const waiting = e?.state === "waiting";
  const mayEdit = e !== null && ((waiting && (e.mine || canPay)) || (e.state === "paid" && canPay));
  const mayPay = waiting && canPay;
  const maySpread = canPay && (waiting || e?.state === "paid");
  const mayRefuse = e !== null && waiting && (e.mine || canPay);
  const mayCancel = e?.state === "paid" && hasPermission(me.user, "expense.cancel");

  const photo = async (method: "PUT" | "DELETE", no: number, blob?: Blob) => {
    setBusy(true);
    setPhotoError(null);
    try {
      await api(method, `/expenses/${expenseId}/photos/${no}`, blob);
      setLeft((all) => all.filter((u) => u.no !== no));
    } catch (failed) {
      setPhotoError(messageOf(failed));
    }
    reload();
    setBusy(false);
  };
  const freeNo = [1, 2, 3].slice(0, MAX_EXPENSE_PHOTOS).find((no) => !e?.photos.some((p) => p.no === no));

  const line = (label: string, value: ReactNode) => (
    <div className="flex flex-wrap justify-between gap-x-3">
      <dt className="text-ink-muted">{label}</dt>
      <dd className="ml-auto min-w-0 text-right font-semibold text-ink [overflow-wrap:anywhere]">{value}</dd>
    </div>
  );

  // The question keeps its place in the tree, so turning the screen does not lose what was typed in it.
  return (
    <>
    {(asked === null || (place === "beside" && wide)) && (
    <Modal title={e ? e.number : "Expense"} onClose={onClose} place={place} busy={place === "beside" && busy}>
      <div className="space-y-4">
        {left.length > 0 && (
          <p role="alert" className="rounded-2xl bg-warn-bg px-3.5 py-2.5 text-[14px] font-semibold text-ink">
            The expense is saved, but not every photo. Try again below.
          </p>
        )}
        {said !== null && (
          <p ref={outcome} tabIndex={-1} role="alert" className="rounded-2xl bg-warn-bg px-3.5 py-2.5 text-[14px] font-semibold text-ink [overflow-wrap:anywhere]">
            {said}
          </p>
        )}
        {error !== null && e !== null && <RetryNotice message={error} onRetry={reload} />}
        {e === null ? (
          <HereLoading error={error} onRetry={reload} />
        ) : (
          <>
            <p ref={said === null ? outcome : undefined} tabIndex={-1} className="num text-[44px] leading-none font-bold text-ink [overflow-wrap:anywhere]">
              {money(e.amount, currency)}
            </p>
            <dl className="space-y-1.5 border-t border-line pt-3 text-[15px]">
              {line("For", e.categoryName)}
              {e.asset &&
                line(
                  "Asset",
                  // The name comes only with assets.view, and so does the way there.
                  e.asset.name === undefined ? (
                    assetNo(e.asset.no)
                  ) : (
                    <Link href={`/assets?search=${assetNo(e.asset.no)}`} className="inline-flex min-h-11 items-center text-link">
                      {`${assetNo(e.asset.no)} ${e.asset.name}`}
                    </Link>
                  ),
                )}
              {line("State", stateText(e))}
              {line("Day", dayText(e.costDate))}
              {e.months !== null && line("Cost spread", `over ${e.months} months`)}
              {e.paidDate !== null && e.paidDate !== e.costDate && line("Paid on", dayText(e.paidDate))}
              {e.parts.map((p, i) => (
                <div key={i} className="flex flex-wrap justify-between gap-x-3">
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
                      {mayEdit && here && removing !== p.no && (
                        <button type="button" aria-label={`Remove photo ${p.no}`} onClick={() => setRemoving(p.no)} className="min-h-11 text-[13px] text-link">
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
                      <button
                        type="button"
                        aria-disabled={busy}
                        className={dangerSubmit}
                        onClick={() => {
                          if (busy) return;
                          setRemoving(null);
                          void photo("DELETE", removing);
                        }}
                      >
                        {`Yes, remove photo ${removing}`}
                      </button>
                      <button autoFocus type="button" className={secondaryButton} onClick={() => setRemoving(null)}>
                        Keep it
                      </button>
                    </div>
                  </div>
                )}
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

            {!here && !gone && (mayEdit || mayPay || maySpread || mayCancel) && <p className="text-[14px] text-ink [overflow-wrap:anywhere]">{`This expense is from ${e.branchName}. Switch to that branch to change it.`}</p>}
            {(here || (gone && mayCancel)) && (
              <div className="flex flex-wrap gap-2.5">
                {here && mayPay && (
                  <button type="button" onClick={(event) => ask(event.currentTarget, "pay")} className={`${primaryButton} grow`}>
                    {e.taken ? "Approve" : "Approve and pay"}
                  </button>
                )}
                {here && mayEdit && (
                  <button type="button" onClick={(event) => ask(event.currentTarget, "edit")} className={`${secondaryButton} grow`}>
                    Edit
                  </button>
                )}
                {here && maySpread && (
                  <button type="button" onClick={(event) => ask(event.currentTarget, "months")} className={`${secondaryButton} grow`}>
                    {e.months === null ? "Spread over months" : "Change months"}
                  </button>
                )}
                {here && mayRefuse && (
                  <button type="button" onClick={(event) => ask(event.currentTarget, "refuse")} className={`${dangerButton} grow`}>
                    {e.mine ? "Withdraw" : "Refuse"}
                  </button>
                )}
                {mayCancel && (
                  <button type="button" onClick={(event) => ask(event.currentTarget, "cancel")} className={`${dangerButton} grow`}>
                    Cancel expense
                  </button>
                )}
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

type ActionProps = { expense: ExpenseDetail; onClose: () => void; onDone: (next: ExpenseDetail, message?: string | null) => void; onStale: () => void };

const summary = (e: ExpenseDetail, currency: string) => (
  <p className="text-[15px] font-semibold text-ink [overflow-wrap:anywhere]">{`${money(e.amount, currency)} · ${e.categoryName}${e.payee ? ` · ${e.payee}` : ""}`}</p>
);

// Approving a waiting expense. With the cash already taken there is nothing to choose.
function PayDialog({ expense, onClose, onDone, onStale }: ActionProps) {
  const { me, refresh } = useSession();
  const { currency, timezone } = me.shop;
  const today = todayIn(timezone);
  const { here, error: hereError, reload } = useHere(!expense.taken);
  const [values, setValues] = useState<PayValues>(blankPay);
  const [problem, setProblem] = useState<{ parts?: string; cash?: string }>({});
  const when = useWhen(reload);
  const set = (patch: Partial<PayValues>) => {
    setValues((v) => ({ ...v, ...patch }));
    setProblem({});
  };
  const date = values.date ?? today;
  return (
    <ActionDialog<ExpenseDetail>
      title={`Approve ${expense.number}`}
      path={`/expenses/${expense.id}/pay`}
      keyed
      check="the expense"
      submit={expense.state !== "waiting" ? null : expense.taken ? "Approve" : "Pay"}
      dirty={values !== blankPay || when.picked !== null}
      draft={() => {
        if (expense.taken) return { version: expense.version, pay: null };
        if (here === null) {
          setProblem({ cash: hereError === null ? "Still loading the drawer's details. Press Pay again in a moment." : "The drawer's details could not be loaded. Press Try again above." });
          return null;
        }
        const made = paymentOf(values, expense.amount, date, { today, accounts: here.accounts.filter((a) => !a.archived).length, lastCountAt: here.lastCountAt, timezone, when: when.value(date, here.lastCountAt, timezone) });
        setProblem({ parts: made.problem, cash: made.cashProblem });
        return made.pay ? { version: expense.version, pay: made.pay } : null;
      }}
      onClose={onClose}
      onSaved={(next) => {
        if (!next?.number) throw new Error("no expense");
        onDone(next, "belowZero" in next && next.belowZero ? BELOW_ZERO : null);
      }}
      onRefused={(failure) => {
        if (when.refused(failure)) return;
        onStale();
        onRefused(failure, refresh);
      }}
    >
      {summary(expense, currency)}
      {expense.taken ? (
        <p className="text-[14px] text-ink-muted">The cash is already out of the drawer.</p>
      ) : (
        <>
          <PayFields values={values} onChange={set} here={here} amount={expense.amount} error={problem.parts} />
          {here === null && <HereLoading error={hereError} onRetry={reload} />}
          <DayField id="expense-pay-day" label="Day it was paid" value={date} today={today} min={firstDay(today)} onChange={(day) => set({ date: day })} />
          <WhenQuestion values={values} date={date} here={here} when={when} />
          {problem.cash && (
            <p role="alert" className="text-[14px] font-semibold text-ink">
              {problem.cash}
            </p>
          )}
        </>
      )}
    </ActionDialog>
  );
}

// Over how many months the cost counts, also once paid. No money moves.
function MonthsDialog({ expense, onClose, onDone, onStale }: ActionProps) {
  const { me, refresh } = useSession();
  const was = expense.months === null ? "" : String(expense.months);
  const [text, setText] = useState(was);
  const [error, setError] = useState<string>();
  const month = monthText(expense.costDate.slice(0, 7));
  return (
    <ActionDialog<ExpenseDetail>
      title={`Months of ${expense.number}`}
      method="PATCH"
      path={`/expenses/${expense.id}/months`}
      check="the expense"
      submit={expense.state === "waiting" || expense.state === "paid" ? "Save" : null}
      dirty={text !== was}
      draft={() => {
        const months = monthsOf(text);
        setError(months === undefined ? MONTHS_PROBLEM : undefined);
        return months === undefined ? null : { version: expense.version, months };
      }}
      say={(failure) => (failure.code === "EXPENSE_CHANGED" ? "This expense has changed since you opened it. Close it and look: your change may already be saved." : undefined)}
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
      {summary(expense, me.shop.currency)}
      <MonthsBox value={text} onChange={(next) => (setText(next), setError(undefined))} error={error} />
      <p className="text-[14px] text-ink-muted">{`The cost is shared evenly over these months, from ${month}. Left empty, it all counts in ${month}.`}</p>
      {expense.state === "paid" && <p className="text-[14px] text-ink-muted">{"The cash book isn't changed."}</p>}
    </ActionDialog>
  );
}

// Refusing, withdrawing or cancelling, with a reason. The API asks about the cash when a count already covered it.
function UndoDialog({ expense, what, onClose, onDone, onStale }: ActionProps & { what: "refuse" | "cancel" }) {
  const { me, refresh } = useSession();
  const [reason, setReason] = useState("");
  const cashBack = useCashBack("Has the cash come back now?", "to");
  const [error, setError] = useState<string>();
  const verb = what === "cancel" ? "Cancel expense" : expense.mine ? "Withdraw" : "Refuse";
  const possible = expense.state === (what === "cancel" ? "paid" : "waiting");
  return (
    <ActionDialog<ExpenseDetail>
      title={`${what === "cancel" ? "Cancel" : verb} ${expense.number}`}
      path={`/expenses/${expense.id}/${what}`}
      keyed
      check="the expense"
      submit={possible ? verb : null}
      danger
      dirty={reason !== ""}
      draft={() => {
        const missing = reason.trim() === "" ? "Say why." : undefined;
        setError(missing);
        if (cashBack.missing() || missing) return null;
        return { version: expense.version, reason: reason.trim(), ...cashBack.body };
      }}
      onClose={onClose}
      onSaved={(next) => {
        if (!next?.number) throw new Error("no expense");
        onDone(next);
      }}
      onRefused={(failure) => {
        if (cashBack.refused(failure)) return;
        onStale();
        onRefused(failure, refresh);
      }}
    >
      {summary(expense, me.shop.currency)}
      {cashBack.body.cashBack === "wrong" ? (
        <p className="text-[14px] text-ink-muted">{`No cash is expected back.${expense.parts.some((p) => p.way !== "cash") ? " What was paid from an account returns to it today." : ""}`}</p>
      ) : (
        what === "cancel" && <p className="text-[14px] text-ink-muted">The money goes back where it came from, today.</p>
      )}
      <div className="min-w-0">
        <label htmlFor="expense-reason" className={labelClass}>
          Reason
        </label>
        <textarea id="expense-reason" rows={2} maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} className={textareaClass} {...fieldAria("expense-reason", { error })} />
        <FieldNotes id="expense-reason" error={error} />
      </div>
      {cashBack.question}
    </ActionDialog>
  );
}
