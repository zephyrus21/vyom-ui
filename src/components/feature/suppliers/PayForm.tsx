"use client";

import { useState } from "react";
import type { z } from "zod";
import { HereLoading } from "@/components/feature/cashbook/MoneyDialog.tsx";
import { ActionDialog } from "@/components/feature/customers/PaymentForm.tsx";
import { DayField, PayFields, WhenQuestion } from "@/components/feature/expenses/PayFields.tsx";
import { secondaryButton } from "@/components/feature/settings/Field.tsx";
import { onRefused } from "@/components/feature/settings/form.ts";
import { TextBox } from "@/components/feature/stock/TextBox.tsx";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { useHere, useWhen } from "@/lib/cashbook.ts";
import { blankPay, firstDay, paymentOf, type PayValues } from "@/lib/expense-form.ts";
import { money } from "@/lib/receipt-text.ts";
import { billName, isAbove, previewPayment, type SupplierDetail } from "@/lib/supplier.ts";
import { positiveMoney } from "@/shared/product-schemas.ts";
import { todayIn } from "@/shared/stock-rules.ts";
import type { supplierPaymentAnswer } from "@/shared/supplier-payment-schemas.ts";

export type Paid = z.infer<typeof supplierPaymentAnswer>;

// Paying a supplier. Without suppliers.financial the page has no `money`, and so neither does this: no bills, no
// balance, no preview.
export function PayForm({ supplier, onClose, onPaid, onStale }: { supplier: SupplierDetail; onClose: () => void; onPaid: (paid: Paid) => void; onStale: () => void }) {
  const { me, refresh } = useSession();
  const { currency, timezone } = me.shop;
  const today = todayIn(timezone);
  const { here, error: hereError, reload } = useHere();
  const [amount, setAmount] = useState("");
  const [values, setValues] = useState<PayValues>(blankPay);
  const [picks, setPicks] = useState<string[]>([]);
  const [note, setNote] = useState("");
  const [problem, setProblem] = useState<{ amount?: string; parts?: string; cash?: string }>({});
  // The amount the API said is more than is owed: saying yes is for that amount only.
  const [over, setOver] = useState<string | null>(null);
  const when = useWhen(reload);
  const date = values.date ?? today;
  const books = supplier.money;
  const picking = books?.bills.filter((b) => b.purchaseId !== "opening" && isAbove(b.left)) ?? [];
  const preview = books ? previewPayment(books.bills, amount.trim(), picks) : null;
  const m = (text: string) => money(text, currency);
  const set = (patch: Partial<PayValues>) => {
    setValues((v) => ({ ...v, ...patch }));
    setProblem({});
  };

  return (
    <ActionDialog<Paid>
      title={`Pay ${supplier.name}`}
      path={`/suppliers/${supplier.id}/payments`}
      keyed
      check="the supplier's payments"
      submit={over === amount ? "Pay anyway" : "Pay"}
      dirty={amount !== "" || note !== "" || picks.length > 0 || values !== blankPay}
      draft={() => {
        const typed = positiveMoney.safeParse(amount.trim());
        if (!typed.success) return setProblem({ amount: typed.error.issues[0]!.message }), null;
        if (here === null) return setProblem({ cash: hereError === null ? "Still loading the drawer's details. Press Pay again in a moment." : "The drawer's details could not be loaded. Press Try again above." }), null;
        const made = paymentOf(values, typed.data, date, { today, accounts: here.accounts.filter((a) => !a.archived).length, lastCountAt: here.lastCountAt, timezone, when: when.value(date, here.lastCountAt, timezone) });
        setProblem({ parts: made.problem, cash: made.cashProblem });
        if (!made.pay) return null;
        return { amount: typed.data, ...made.pay, picks: picks.filter((id) => picking.some((b) => b.purchaseId === id)), note: note.trim(), ...(over === amount && { anyway: true }) };
      }}
      onClose={onClose}
      onSaved={(paid) => {
        if (!paid?.number) throw new Error("no payment");
        onPaid(paid);
      }}
      // The API writes money without its sign.
      say={(failure) => {
        const d = failure.details as { owed?: string; advance?: string } | undefined;
        if ((failure.code as string) !== "MORE_THAN_OWED" || !d?.owed || !d.advance) return undefined;
        return `So far you owe them ${Number(d.owed) > 0 ? m(d.owed) : "nothing"}, so ${m(d.advance)} would be an advance. Pay anyway?`;
      }}
      onRefused={(failure) => {
        if ((failure.code as string) === "MORE_THAN_OWED") return setOver(amount);
        if (when.refused(failure)) return;
        onStale();
        onRefused(failure, refresh);
      }}
    >
      <TextBox id="pay-amount" label="Amount" inputMode="decimal" autoComplete="off" value={amount} frozen={false} onChange={(v) => (setAmount(v), setProblem({}))} error={problem.amount} />
      {books && isAbove(books.balance) && (
        <button type="button" onClick={() => setAmount(books.balance)} className={secondaryButton}>
          {`Pay all ${m(books.balance)}`}
        </button>
      )}
      <PayFields values={values} onChange={set} here={here} amount={amount.trim()} error={problem.parts} />
      {here === null && <HereLoading error={hereError} onRetry={reload} />}
      <DayField id="pay-day" label="Day it was paid" value={date} today={today} min={firstDay(today)} onChange={(day) => set({ date: day })} />
      <WhenQuestion values={values} date={date} here={here} when={when} />
      {problem.cash && (
        <p role="alert" className="text-[14px] font-semibold text-ink">
          {problem.cash}
        </p>
      )}
      {picking.length > 0 && (
        <fieldset className="min-w-0 border-0 p-0">
          <legend className="mb-1 text-[15px] font-semibold text-ink">For these bills first (else the oldest)</legend>
          {[...picking].reverse().map((b) => (
            <label key={b.purchaseId} className="flex min-h-11 cursor-pointer items-center gap-3 text-[14px] text-ink">
              <input
                type="checkbox"
                id={`pick-${b.purchaseId}`}
                className="!h-5 !w-5 shrink-0 accent-primary-ink"
                checked={picks.includes(b.purchaseId)}
                onChange={(e) => setPicks((all) => (e.target.checked ? [...all, b.purchaseId] : all.filter((x) => x !== b.purchaseId)))}
              />
              <span className="min-w-0 [overflow-wrap:anywhere]">{billName(b)}</span>
              <span className="num ml-auto whitespace-nowrap">{m(b.left)}</span>
            </label>
          ))}
        </fieldset>
      )}
      {preview !== null && (preview.bills.length > 0 || isAbove(preview.advance)) && (
        <section aria-label="What this pays" className="space-y-1 rounded-xl border border-line p-3 text-[14px] text-ink">
          <h3 className="text-[15px] font-semibold text-ink">What this pays</h3>
          <ul>
            {preview.bills.map((b) => (
              <li key={b.purchaseId} className="[overflow-wrap:anywhere]">
                {`${m(b.pays)} to ${billName(b)}${isAbove(b.left) ? `, ${m(b.left)} stays` : ", paid"}`}
              </li>
            ))}
          </ul>
          {isAbove(preview.advance) && <p className="font-semibold">{`${m(preview.advance)} becomes an advance.`}</p>}
          {!books!.final && <p className="text-ink-muted">Some prices are missing, so what is owed is not final.</p>}
        </section>
      )}
      <TextBox id="pay-note" label="Note (optional)" maxLength={200} autoComplete="off" value={note} frozen={false} onChange={setNote} />
    </ActionDialog>
  );
}
