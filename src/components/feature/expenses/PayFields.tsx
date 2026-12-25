"use client";

import { X } from "lucide-react";
import { labelClass, secondaryButton, FieldNotes, fieldAria } from "@/components/feature/settings/Field.tsx";
import { selectClass } from "@/components/feature/stock/TextBox.tsx";
import { CashQuestion } from "@/components/feature/cashbook/CashQuestion.tsx";
import { useSession } from "@/components/system/SessionProvider.tsx";
import type { CashHere, useWhen } from "@/lib/cashbook.ts";
import { money } from "@/lib/receipt-text.ts";
import { formatMoney } from "@/shared/decimal.ts";
import { paiseOf, WAY_TEXT, type Part, type PayValues } from "@/lib/expense-form.ts";
import { EXPENSE_WAYS, MAX_EXPENSE_PARTS, type ExpenseWay } from "@/shared/expense-schemas.ts";

export const chip = "flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-line bg-panel px-3 text-[14px] font-bold text-ink has-[:checked]:border-primary has-[:checked]:bg-surface";
export const radio = "!h-5 !w-5 shrink-0 accent-primary";

// The branch's account is filled in; it is asked only when the shop has several.
function Account({ id, label, way, value, here, onChange }: { id: string; label: string; way: ExpenseWay; value: string | null; here: CashHere | null; onChange: (id: string) => void }) {
  const accounts = here?.accounts.filter((a) => !a.archived) ?? [];
  if (way === "cash" || here === null || accounts.length < 2) return null;
  return (
    <div className="min-w-0">
      <label htmlFor={id} className={labelClass}>
        {label}
      </label>
      <select id={id} className={selectClass} value={value ?? (way === "card" ? here.cardAccountId : here.upiAccountId)} onChange={(e) => onChange(e.target.value)}>
        {accounts.map((a) => (
          <option key={a.id} value={a.id}>
            {a.name}
          </option>
        ))}
      </select>
    </div>
  );
}

// The way (or ways) an expense is paid.
export function PayFields({ values, onChange, here, amount, error }: { values: PayValues; onChange: (patch: Partial<PayValues>) => void; here: CashHere | null; amount: string; error?: string }) {
  const { split } = values;
  const { me } = useSession();
  const total = paiseOf(amount);
  const change = (i: number, patch: Partial<Part>) => onChange({ split: split!.map((p, n) => (n === i ? { ...p, ...patch } : p)) });
  return (
    <fieldset className="min-w-0 space-y-2 border-0 p-0" aria-describedby={error ? "expense-parts-error" : undefined}>
      <legend className={labelClass}>Paid by</legend>
      {split === null ? (
        <>
          <div className="flex flex-wrap gap-2">
            {EXPENSE_WAYS.map((way) => (
              <label key={way} className={chip}>
                <input type="radio" name="expense-way" className={radio} checked={values.way === way} onChange={() => onChange({ way, accountId: null })} />
                {WAY_TEXT[way]}
              </label>
            ))}
            <button
              type="button"
              className="min-h-11 px-2 text-[14px] font-bold text-ink underline"
              onClick={() => onChange({ split: [{ way: values.way, accountId: values.accountId, amount: "" }, { way: values.way === "cash" ? "upi" : "cash", accountId: null, amount: "" }] })}
            >
              Split
            </button>
          </div>
          <Account id="expense-account" label="Account" way={values.way} value={values.accountId} here={here} onChange={(accountId) => onChange({ accountId })} />
        </>
      ) : (
        <>
          {split.map((part, i) => (
            <div key={i} className="space-y-2">
              <div className="flex items-center gap-2">
                <select aria-label={`Way of part ${i + 1}`} className={selectClass} value={part.way} onChange={(e) => change(i, { way: e.target.value as ExpenseWay, accountId: null })}>
                  {EXPENSE_WAYS.map((way) => (
                    <option key={way} value={way}>
                      {WAY_TEXT[way]}
                    </option>
                  ))}
                </select>
                <input aria-label={`Amount of part ${i + 1}`} inputMode="decimal" autoComplete="off" className="num w-full min-w-0" value={part.amount} onChange={(e) => change(i, { amount: e.target.value })} />
                <button
                  type="button"
                  aria-label={`Remove part ${i + 1}`}
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-line text-ink"
                  onClick={() => onChange(split.length > 2 ? { split: split.filter((_, n) => n !== i) } : { split: null, way: split[i === 0 ? 1 : 0]!.way })}
                >
                  <X size={18} aria-hidden />
                </button>
              </div>
              <Account id={`expense-account-${i}`} label={`Account of part ${i + 1}`} way={part.way} value={part.accountId} here={here} onChange={(accountId) => change(i, { accountId })} />
            </div>
          ))}
          {split.length < MAX_EXPENSE_PARTS && (
            <button
              type="button"
              className={secondaryButton}
              onClick={() => onChange({ split: [...split, { way: EXPENSE_WAYS.find((w) => !split.some((p) => p.way === w)) ?? "cash", accountId: null, amount: "" }] })}
            >
              Add a part
            </button>
          )}
          {total !== null && !error && <p className="text-[13px] text-ink-muted">{`The parts must add up to ${money(formatMoney(total), me.shop.currency)}.`}</p>}
        </>
      )}
      <FieldNotes id="expense-parts" error={error} />
    </fieldset>
  );
}

// Asked only when cash moves and this drawer has been counted before.
export function WhenQuestion({ values, date, here, when }: { values: PayValues; date: string; here: CashHere | null; when: ReturnType<typeof useWhen> }) {
  const { me } = useSession();
  const cash = values.split === null ? values.way === "cash" : values.split.some((p) => p.way === "cash");
  if (!cash || here === null || here.lastCountAt === null) return null;
  return <CashQuestion kind="late" lastCountAt={here.lastCountAt} value={when.value(date, here.lastCountAt, me.shop.timezone)} onChange={when.pick} />;
}

export function DayField({ id, label, value, today, min, onChange, error }: { id: string; label: string; value: string; today: string; min: string; onChange: (day: string) => void; error?: string }) {
  return (
    <div className="min-w-0">
      <label htmlFor={id} className={labelClass}>
        {label}
      </label>
      <input id={id} type="date" min={min} max={today} value={value} onChange={(e) => onChange(e.target.value)} className="w-full min-w-0 aria-invalid:border-danger" {...fieldAria(id, { error })} />
      <FieldNotes id={id} error={error} />
    </div>
  );
}
