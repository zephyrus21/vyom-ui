"use client";

import { useState } from "react";
import type { z } from "zod";
import { HereLoading } from "@/components/feature/cashbook/MoneyDialog.tsx";
import { ActionDialog } from "@/components/feature/customers/PaymentForm.tsx";
import { BELOW_ZERO } from "@/components/feature/expenses/ExpenseForm.tsx";
import { DayField, PayFields, WhenQuestion } from "@/components/feature/expenses/PayFields.tsx";
import { onRefused } from "@/components/feature/settings/form.ts";
import { TextBox } from "@/components/feature/stock/TextBox.tsx";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { useHere, useWhen } from "@/lib/cashbook.ts";
import { blankPay, firstDay, paymentOf, type PayValues } from "@/lib/expense-form.ts";
import { money } from "@/lib/receipt-text.ts";
import type { PersonDetail } from "@/lib/staff.ts";
import { toast } from "@/lib/ui-store.ts";
import { positiveMoney } from "@/shared/product-schemas.ts";
import type { staffPaymentAnswer } from "@/shared/staff-schemas.ts";
import { todayIn } from "@/shared/stock-rules.ts";
import { askText, wrap } from "./words.tsx";

const above = (amount: string | undefined) => (amount !== undefined && Number(amount) > 0 ? amount : "");

// Paying someone, giving them an advance, or taking one back in money: one form.
export function StaffPayForm({ person, kind, onClose, onDone }: { person: PersonDetail; kind: "pay" | "advance" | "back"; onClose: () => void; onDone: () => void }) {
  const { me, refresh } = useSession();
  const { currency, timezone } = me.shop;
  const today = todayIn(timezone);
  const { here, error: hereError, reload } = useHere();
  // null: not typed, so it follows what is open.
  const [typed, setTyped] = useState<string | null>(null);
  const [values, setValues] = useState<PayValues>(blankPay);
  const [note, setNote] = useState("");
  const [problem, setProblem] = useState<{ amount?: string; parts?: string; cash?: string }>({});
  // Each yes is for the amount it was asked about.
  const [asked, setAsked] = useState<{ anyway?: string; bigAdvance?: string }>({});
  const when = useWhen(reload);
  const amount = typed ?? (kind === "pay" ? above(person.due) : kind === "back" ? above(person.advance) : "");
  const date = values.date ?? today;
  const m = (text: string) => money(text, currency);
  const set = (patch: Partial<PayValues>) => {
    setValues((v) => ({ ...v, ...patch }));
    setProblem({});
  };
  const anyway = asked.anyway === amount;
  const big = asked.bigAdvance === amount;
  const open = kind === "pay" ? person.due : person.advance;

  return (
    <ActionDialog<z.infer<typeof staffPaymentAnswer>>
      title={kind === "pay" ? `Pay ${person.name}` : kind === "advance" ? `Give ${person.name} an advance` : `Advance paid back by ${person.name}`}
      path={`/pay/people/${person.id}/payments`}
      keyed
      check="the person's payments"
      submit={`${kind === "pay" ? "Pay" : kind === "advance" ? "Give advance" : "Save"}${anyway || big ? " anyway" : ""}`}
      dirty={typed !== null || note !== "" || values !== blankPay}
      draft={() => {
        const parsed = positiveMoney.safeParse(amount.trim());
        if (!parsed.success) return setProblem({ amount: parsed.error.issues[0]!.message }), null;
        if (here === null) return setProblem({ cash: hereError === null ? "Still loading the drawer's details. Press again in a moment." : "The drawer's details could not be loaded. Press Try again above." }), null;
        const made = paymentOf(values, parsed.data, date, { today, accounts: here.accounts.filter((a) => !a.archived).length, lastCountAt: here.lastCountAt, timezone, when: when.value(date, here.lastCountAt, timezone) });
        setProblem({ parts: made.problem, cash: made.cashProblem });
        if (!made.pay) return null;
        return { kind, note: note.trim(), amount: parsed.data, ...made.pay, ...(anyway && { anyway: true }), ...(big && { bigAdvance: true }) };
      }}
      // A lost answer may still have been saved.
      onClose={() => {
        onDone();
        onClose();
      }}
      onSaved={(paid) => {
        if (!paid?.number) throw new Error("no payment");
        if (paid.belowZero) toast(BELOW_ZERO, "error");
        onDone();
        onClose();
      }}
      say={(failure) => askText(failure, m)}
      onRefused={(failure) => {
        if (failure.code === "MORE_THAN_DUE") return setAsked((a) => ({ ...a, anyway: amount }));
        if (failure.code === "BIG_ADVANCE") return setAsked((a) => ({ ...a, bigAdvance: amount }));
        if (when.refused(failure)) return;
        onDone();
        onRefused(failure, refresh);
      }}
    >
      {open !== undefined && <p className={`text-[15px] font-medium text-ink ${wrap}`}>{`${kind === "pay" ? "Still to pay" : "Advance to get back"}: ${m(open)}`}</p>}
      <TextBox id="staff-amount" label="Amount" inputMode="decimal" autoComplete="off" value={amount} frozen={false} onChange={(v) => (setTyped(v), setProblem({}))} error={problem.amount} />
      <PayFields values={values} onChange={set} here={here} amount={amount.trim()} error={problem.parts} />
      {here === null && <HereLoading error={hereError} onRetry={reload} />}
      <DayField id="staff-day" label="Day" value={date} today={today} min={firstDay(today)} onChange={(day) => set({ date: day })} />
      <WhenQuestion values={values} date={date} here={here} when={when} />
      {problem.cash && (
        <p role="alert" className="text-[14px] font-semibold text-ink">
          {problem.cash}
        </p>
      )}
      <TextBox id="staff-note" label="Note (optional)" maxLength={200} autoComplete="off" value={note} frozen={false} onChange={setNote} />
    </ActionDialog>
  );
}
