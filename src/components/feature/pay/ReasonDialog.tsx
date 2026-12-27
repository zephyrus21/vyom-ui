"use client";

import { useState, type ReactNode } from "react";
import { useCashBack } from "@/components/feature/cashbook/CashQuestion.tsx";
import { ActionDialog } from "@/components/feature/customers/PaymentForm.tsx";
import { FieldNotes, fieldAria, labelClass, textareaClass } from "@/components/feature/settings/Field.tsx";
import { onRefused } from "@/components/feature/settings/form.ts";
import { TextBox } from "@/components/feature/stock/TextBox.tsx";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { positiveMoney } from "@/shared/product-schemas.ts";

// Every action that takes a reason: undoing a payslip, payment or let go, and ending a difference or an advance. The
// API asks about the cash when a count already covered it, and its refusals are shown as they are.
export function ReasonDialog({
  title,
  path,
  submit,
  check,
  optional = false,
  amount,
  body,
  cash,
  onClose,
  onDone,
  onStale,
  children,
}: {
  title: string;
  path: string;
  submit: string;
  check: string;
  optional?: boolean;
  // Filled in and asked for, when given.
  amount?: string;
  body?: object;
  cash?: { legend: string; toward: "from" | "to" };
  onClose: () => void;
  onDone: () => void;
  onStale?: () => void;
  children?: ReactNode;
}) {
  const { refresh } = useSession();
  const [reason, setReason] = useState("");
  const [typed, setTyped] = useState(amount ?? "");
  const [errors, setErrors] = useState<{ reason?: string; amount?: string }>({});
  const cashBack = useCashBack(cash?.legend, cash?.toward);
  return (
    <ActionDialog
      title={title}
      path={path}
      keyed
      check={check}
      submit={submit}
      dirty={reason !== "" || typed !== (amount ?? "") || cashBack.answered}
      draft={() => {
        const money = amount === undefined ? undefined : positiveMoney.safeParse(typed.trim());
        const found = {
          reason: !optional && reason.trim() === "" ? "Give a reason." : undefined,
          amount: money && !money.success ? money.error.issues[0]!.message : undefined,
        };
        setErrors(found);
        if (cashBack.missing() || found.reason || found.amount) return null;
        return { ...body, ...(money && { amount: money.data }), reason: reason.trim(), ...cashBack.body };
      }}
      // A lost answer may still have been saved.
      onClose={() => {
        onStale?.();
        onClose();
      }}
      onSaved={() => {
        onDone();
        onClose();
      }}
      onRefused={(failure) => {
        if (cashBack.refused(failure)) return;
        onStale?.();
        onRefused(failure, refresh);
      }}
    >
      {children}
      {amount !== undefined && (
        <TextBox id="reason-amount" label="Amount" inputMode="decimal" autoComplete="off" value={typed} frozen={false} onChange={setTyped} error={errors.amount} />
      )}
      <div className="min-w-0">
        <label htmlFor="reason-text" className={labelClass}>
          {optional ? "Reason (optional)" : "Reason"}
        </label>
        <textarea id="reason-text" rows={2} maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} className={textareaClass} {...fieldAria("reason-text", { error: errors.reason })} />
        <FieldNotes id="reason-text" error={errors.reason} />
      </div>
      {cashBack.question}
    </ActionDialog>
  );
}
