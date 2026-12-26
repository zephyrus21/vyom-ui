"use client";

import { useEffect, useState } from "react";
import type { z } from "zod";
import { useCashBack } from "@/components/feature/cashbook/CashQuestion.tsx";
import { HereLoading } from "@/components/feature/cashbook/MoneyDialog.tsx";
import { ActionDialog } from "@/components/feature/customers/PaymentForm.tsx";
import { labelClass, secondaryButton, textareaClass, FieldNotes, fieldAria } from "@/components/feature/settings/Field.tsx";
import { onRefused } from "@/components/feature/settings/form.ts";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { Modal } from "@/components/ui/Modal.tsx";
import { api, messageOf } from "@/lib/api.ts";
import { useBranch } from "@/lib/branch-store.ts";
import { WAY_TEXT } from "@/lib/expense-form.ts";
import { dayOf, dayText, money, timeText } from "@/lib/receipt-text.ts";
import { hasPermission } from "@/shared/permissions.ts";
import type { supplierPaymentAnswer, supplierPaymentDetail } from "@/shared/supplier-payment-schemas.ts";

export type Payment = z.infer<typeof supplierPaymentDetail>;

// One payment to a supplier, and undoing it. `known`: the answer of paying it, shown without reading it again, which
// only suppliers.financial may. A question takes the window's place.
export function PaymentView({ id, known, notice = null, onClose, onChanged }: { id: string; known?: Payment; notice?: string | null; onClose: () => void; onChanged?: () => void }) {
  const { me, refresh } = useSession();
  const { currency, timezone } = me.shop;
  const branch = useBranch((s) => s.activeBranchId);
  const [payment, setPayment] = useState<Payment | null>(known ?? null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [undoing, setUndoing] = useState(false);
  const reads = known === undefined;

  useEffect(() => {
    if (!reads) return;
    let newest = true;
    api<Payment>("GET", `/supplier-payments/${id}`).then(
      (read) => newest && (setPayment(read), setError(null)),
      (failed: unknown) => newest && setError(messageOf(failed)),
    );
    return () => {
      newest = false;
    };
  }, [id, reads, attempt]);

  const p = payment;
  if (undoing && p !== null) {
    return (
      <UndoDialog
        payment={p}
        onClose={() => setUndoing(false)}
        onDone={(next) => {
          setPayment(next);
          setUndoing(false);
          onChanged?.();
        }}
        onRefused={(failure) => {
          if (hasPermission(me.user, "suppliers.financial")) setAttempt((n) => n + 1);
          onChanged?.();
          onRefused(failure, refresh);
        }}
      />
    );
  }

  // A branch that is archived can't be switched to: its payments are undone from another one.
  const gone = p !== null && !me.branches.some((b) => b.id === p.branchId);
  const mayUndo = p !== null && p.undone === null && hasPermission(me.user, "purchases.pay");
  const line = (label: string, value: string) => (
    <div className="flex flex-wrap justify-between gap-x-3">
      <dt className="text-ink-muted">{label}</dt>
      <dd className="ml-auto min-w-0 text-right font-semibold text-ink [overflow-wrap:anywhere]">{value}</dd>
    </div>
  );

  return (
    <Modal title={p ? p.number : "Payment"} onClose={onClose}>
      <div className="space-y-4">
        {notice !== null && (
          <p role="alert" className="rounded-2xl bg-warn-bg px-3.5 py-2.5 text-[14px] font-semibold text-ink [overflow-wrap:anywhere]">
            {notice}
          </p>
        )}
        {p === null ? (
          <HereLoading error={error} onRetry={() => setAttempt((n) => n + 1)} />
        ) : (
          <>
            <p className={`num text-[40px] leading-none font-bold text-ink [overflow-wrap:anywhere] ${p.undone ? "line-through" : ""}`}>{money(p.amount, currency)}</p>
            {p.undone && (
              <p className="text-[14px] font-semibold text-ink [overflow-wrap:anywhere]">{`Undone by ${p.undone.by}, ${dayOf(p.undone.at, timezone)}: ${p.undone.reason}`}</p>
            )}
            <dl className="space-y-1.5 border-t border-line pt-3 text-[15px]">
              {line("Paid to", p.supplierName)}
              {line("Day", dayText(p.paidOn))}
              {line("Branch", p.branchName)}
              {p.parts.map((part, i) => (
                <div key={i} className="flex flex-wrap justify-between gap-x-3">
                  <dt className="min-w-0 text-ink-muted [overflow-wrap:anywhere]">{part.accountName ? `${WAY_TEXT[part.way]} · ${part.accountName}` : WAY_TEXT[part.way]}</dt>
                  <dd className="num ml-auto font-semibold text-ink">{money(part.amount, currency)}</dd>
                </div>
              ))}
              {p.bills.length > 0 && line("For the bills", p.bills.map((b) => b.number).join(", "))}
              {p.note !== "" && line("Note", p.note)}
              {line("Recorded by", `${p.actorName}, ${dayOf(p.at, timezone)} ${timeText(p.at, timezone)}`)}
            </dl>
            {mayUndo && (p.branchId === branch || gone) && (
              <button
                type="button"
                onClick={(event) => {
                  event.currentTarget.focus();
                  setUndoing(true);
                }}
                className={`${secondaryButton} w-full`}
              >
                Undo payment
              </button>
            )}
            {mayUndo && p.branchId !== branch && !gone && <p className="text-[14px] text-ink [overflow-wrap:anywhere]">{`This payment is from ${p.branchName}. Switch to that branch to undo it.`}</p>}
          </>
        )}
      </div>
    </Modal>
  );
}

// The API asks about the cash when a count already covered it.
function UndoDialog({ payment, onClose, onDone, onRefused }: { payment: Payment; onClose: () => void; onDone: (next: Payment) => void; onRefused: (failure: unknown) => void }) {
  const { me } = useSession();
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string>();
  const cashBack = useCashBack("Has the cash come back now?", "to");
  return (
    <ActionDialog<z.infer<typeof supplierPaymentAnswer>>
      title={`Undo ${payment.number}`}
      path={`/supplier-payments/${payment.id}/undo`}
      keyed
      check="the payment"
      submit="Undo payment"
      dirty={reason !== ""}
      draft={() => {
        const missing = reason.trim() === "" ? "Say why." : undefined;
        setError(missing);
        if (cashBack.missing() || missing) return null;
        return { reason: reason.trim(), ...cashBack.body };
      }}
      onClose={onClose}
      onSaved={(next) => {
        if (!next?.number) throw new Error("no payment");
        onDone(next);
      }}
      onRefused={(failure) => {
        if (!cashBack.refused(failure)) onRefused(failure);
      }}
    >
      <p className="text-[15px] font-semibold text-ink [overflow-wrap:anywhere]">{`${money(payment.amount, me.shop.currency)} · ${payment.supplierName}`}</p>
      {cashBack.body.cashBack === "wrong" ? (
        <p className="text-[14px] text-ink-muted">{`No cash is expected back.${payment.parts.some((p) => p.way !== "cash") ? " What was paid from an account returns to it today." : ""}`}</p>
      ) : (
        <p className="text-[14px] text-ink-muted">The money goes back where it came from, today.</p>
      )}
      <div className="min-w-0">
        <label htmlFor="undo-reason" className={labelClass}>
          Reason
        </label>
        <textarea id="undo-reason" rows={2} maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} className={textareaClass} {...fieldAria("undo-reason", { error })} />
        <FieldNotes id="undo-reason" error={error} />
      </div>
      {cashBack.question}
    </ActionDialog>
  );
}
