"use client";

import { useState } from "react";
import { HereLoading } from "@/components/feature/cashbook/MoneyDialog.tsx";
import { ActionDialog } from "@/components/feature/customers/PaymentForm.tsx";
import { DayField, PayFields, radio, chip, WhenQuestion } from "@/components/feature/expenses/PayFields.tsx";
import { partTitle, FieldNotes, fieldAria, labelClass, selectClass, textareaClass } from "@/components/feature/settings/Field.tsx";
import { onRefused, withoutKeys, type Errors } from "@/components/feature/settings/form.ts";
import { TextBox } from "@/components/feature/stock/TextBox.tsx";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { useHere, useWhen } from "@/lib/cashbook.ts";
import { blankPay, firstDay, paymentOf, type PayValues } from "@/lib/expense-form.ts";
import type { PurchaseDetail } from "@/lib/purchase-form.ts";
import { money } from "@/lib/receipt-text.ts";
import { goodsValue, piecesText, returnable, returnLines, SETTLE_TEXT, type ReturnAnswer, type Settle, type Typed } from "@/lib/supplier-return.ts";
import { formatMoney, parseMoney } from "@/shared/decimal.ts";
import { money as moneyText } from "@/shared/product-schemas.ts";
import { todayIn } from "@/shared/stock-rules.ts";

const say = "text-[14px] font-semibold text-ink [overflow-wrap:anywhere]";

/** What is taken off `value` when they give less, and what they then give. `value` null: not known. */
export function useLess(value: bigint | null) {
  const { me } = useSession();
  const { currency } = me.shop;
  const [typed, setTyped] = useState("");
  const [error, setError] = useState<string>();
  const parsed = typed.trim() === "" ? null : moneyText.safeParse(typed.trim());
  const off = parsed?.success ? parseMoney(parsed.data) : 0n;
  const m = (paise: bigint) => money(formatMoney(paise), currency);
  const problem = parsed && !parsed.success ? parsed.error.issues[0]!.message : value !== null && off > value ? `At most ${m(value)} can be taken off.` : undefined;
  return {
    typed,
    check(): string | null {
      setError(problem);
      return problem === undefined ? formatMoney(off) : null;
    },
    given: value === null || off > value ? null : value - off,
    fields: (
      <>
        <TextBox id="return-less" label="They give less (optional)" inputMode="decimal" autoComplete="off" value={typed} frozen={false} onChange={(v) => (setTyped(v), setError(undefined))} error={error} />
        {value !== null && off > 0n && off <= value && <p className={say}>{`They give ${m(value - off)}`}</p>}
      </>
    ),
  };
}

/** How money came back: the same fields, and the same question about the drawer's count, as for a payment. */
export function useMoneyBack(on: boolean, amount: bigint | null) {
  const { me } = useSession();
  const { timezone } = me.shop;
  const today = todayIn(timezone);
  const { here, error: hereError, reload } = useHere(on);
  const when = useWhen(reload);
  const [values, setValues] = useState<PayValues>(blankPay);
  const [problem, setProblem] = useState<{ parts?: string; cash?: string }>({});
  const date = values.date ?? today;
  const text = amount === null ? "" : formatMoney(amount);
  const set = (patch: Partial<PayValues>) => (setValues((v) => ({ ...v, ...patch })), setProblem({}));
  return {
    dirty: values !== blankPay,
    refused: (failure: unknown) => when.refused(failure),
    make() {
      if (amount === null || amount <= 0n) return setProblem({ parts: "No money would come back." }), null;
      if (here === null) return setProblem({ cash: hereError === null ? "Still loading the drawer's details. Try again in a moment." : "The drawer's details could not be loaded. Press Try again above." }), null;
      const made = paymentOf(values, text, date, { today, accounts: here.accounts.filter((a) => !a.archived).length, lastCountAt: here.lastCountAt, timezone, when: when.value(date, here.lastCountAt, timezone) });
      setProblem({ parts: made.problem, cash: made.cashProblem });
      return made.pay ?? null;
    },
    fields: on && (
      <>
        <PayFields values={values} onChange={set} here={here} amount={text} error={problem.parts} />
        {here === null && <HereLoading error={hereError} onRetry={reload} />}
        <DayField id="return-day" label="Day the money came" value={date} today={today} min={firstDay(today)} onChange={(day) => set({ date: day })} />
        <WhenQuestion values={values} date={date} here={here} when={when} />
        {problem.cash && (
          <p role="alert" className={say}>
            {problem.cash}
          </p>
        )}
      </>
    ),
  };
}

export function SettleChoice({ options, value, onChange }: { options: Settle[]; value: Settle; onChange: (s: Settle) => void }) {
  return (
    <fieldset className="min-w-0 space-y-2 border-0 p-0">
      <legend className={`mb-2 ${partTitle}`}>What the shop gets</legend>
      <div className="flex flex-wrap gap-2">
        {options.map((s) => (
          <label key={s} className={chip}>
            <input type="radio" name="return-settle" className={radio} checked={value === s} onChange={() => onChange(s)} />
            {SETTLE_TEXT[s]}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

// A quantity of one line, in packs or pieces where the product has both.
export function QtyRow({
  line,
  about,
  value,
  error,
  onChange,
  packsOnly = false,
  children,
}: {
  line: PurchaseDetail["lines"][number];
  about: "to return" | "that arrived";
  value: Typed[number];
  error?: string;
  onChange: (v: Typed[number]) => void;
  // A return made in packs takes its replacement in packs.
  packsOnly?: boolean;
  children?: React.ReactNode;
}) {
  const id = `return-line-${line.lineNo}`;
  const packUnit = line.inPieces ? "pack" : line.unitName;
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <input
          id={id}
          aria-label={`Quantity of ${line.name} ${about}`}
          inputMode="decimal"
          autoComplete="off"
          className="num w-28 min-w-0 aria-invalid:border-danger"
          value={value.qty}
          onChange={(e) => onChange({ ...value, qty: e.target.value })}
          {...fieldAria(id, { error })}
        />
        {!packsOnly && line.packSize !== null && line.pieceName !== null ? (
          <select aria-label={`Unit of ${line.name}`} className={`${selectClass} !w-auto`} value={value.inPieces ? "pieces" : "packs"} onChange={(e) => onChange({ ...value, inPieces: e.target.value === "pieces" })}>
            <option value="packs">{packUnit}</option>
            <option value="pieces">{line.pieceName}</option>
          </select>
        ) : (
          <span className="text-[14px] text-ink-muted">{value.inPieces ? line.pieceName ?? line.unitName : packUnit}</span>
        )}
        {children}
      </div>
      <FieldNotes id={id} error={error} />
    </>
  );
}

// Goods of one purchase going back to the supplier.
export function ReturnForm({ purchase: p, onClose, onSaved, onStale }: { purchase: PurchaseDetail; onClose: () => void; onSaved: (answer: ReturnAnswer) => void; onStale: () => void }) {
  const { me, refresh } = useSession();
  const { currency } = me.shop;
  const [typed, setTyped] = useState<Typed>({});
  const [errors, setErrors] = useState<Errors>({});
  const [reason, setReason] = useState("");
  const [settle, setSettle] = useState<Settle>(p.pricesMissing ? "replacement" : "less");
  const [note, setNote] = useState("");
  const value = goodsValue(p, returnLines(p, typed).picks);
  const less = useLess(value);
  const moneyBack = useMoneyBack(settle === "money", less.given);
  const paid = returnLines(p, typed).picks.length > 0 ? value : null;

  return (
    <ActionDialog<ReturnAnswer>
      title="Return goods"
      path={`/purchases/${p.id}/returns`}
      keyed
      check="the purchase"
      submit="Return goods"
      dirty={Object.values(typed).some((t) => t.qty !== "") || reason !== "" || note !== "" || less.typed !== "" || moneyBack.dirty}
      draft={() => {
        const out = returnLines(p, typed);
        const found: Errors = { ...out.errors, ...(reason.trim() === "" && { reason: "Say why." }) };
        setErrors(found);
        const off = settle === "replacement" ? "0.00" : less.check();
        if (Object.keys(found).length > 0 || off === null) return null;
        const back = settle === "money" ? moneyBack.make() : undefined;
        if (back === null) return null;
        return { lines: out.lines, reason: reason.trim(), settle, ...(settle !== "replacement" && { valueOff: off }), note: note.trim(), ...(back && { money: back }) };
      }}
      onClose={onClose}
      onSaved={(answer) => {
        if (!answer?.purchase || !answer.return) throw new Error("no return");
        onSaved(answer);
      }}
      onRefused={(failure) => {
        if (moneyBack.refused(failure)) return;
        onStale();
        onRefused(failure, refresh);
      }}
    >
      <ul className="divide-y divide-line-soft">
        {p.lines
          .filter((l) => returnable(l) > 0n)
          .map((l) => (
            <li key={l.lineNo} className="space-y-1 py-2">
              <p className="text-[15px] font-semibold text-ink [overflow-wrap:anywhere]">{l.name}</p>
              <p className="text-[13px] text-ink-muted">{`On hand: ${piecesText(l, returnable(l))}`}</p>
              <QtyRow
                line={l}
                about="to return"
                value={typed[l.lineNo] ?? { qty: "", inPieces: l.inPieces }}
                error={errors[l.lineNo]}
                onChange={(v) => (setTyped((t) => ({ ...t, [l.lineNo]: v })), setErrors((e) => withoutKeys(e, [String(l.lineNo), "0"])))}
              />
            </li>
          ))}
      </ul>
      {errors[0] && (
        <p role="alert" className={say}>
          {errors[0]}
        </p>
      )}
      <div className="min-w-0">
        <label htmlFor="return-reason" className={labelClass}>
          Reason
        </label>
        <textarea id="return-reason" rows={2} maxLength={200} value={reason} onChange={(e) => (setReason(e.target.value), setErrors((x) => withoutKeys(x, ["reason"])))} className={textareaClass} {...fieldAria("return-reason", { error: errors.reason })} />
        <FieldNotes id="return-reason" error={errors.reason} />
      </div>
      <SettleChoice options={p.pricesMissing ? ["replacement"] : ["less", "money", "replacement"]} value={settle} onChange={setSettle} />
      {p.pricesMissing && <p className="text-[14px] text-ink-muted">A price is missing on this purchase, so only a replacement can be recorded until it is entered.</p>}
      {paid !== null && <p className="num text-[15px] font-semibold text-ink">{`These goods cost ${money(formatMoney(paid), currency)}`}</p>}
      {settle !== "replacement" && less.fields}
      {moneyBack.fields}
      <TextBox id="return-note" label="Note (optional)" maxLength={200} autoComplete="off" value={note} frozen={false} onChange={setNote} />
    </ActionDialog>
  );
}
