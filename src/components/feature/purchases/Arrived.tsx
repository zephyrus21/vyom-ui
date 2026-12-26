"use client";

// What can still happen to a saved return: its replacement arrives, it won't come, or the return was a mistake.
import { useEffect, useState } from "react";
import type { z } from "zod";
import { useCashBack } from "@/components/feature/cashbook/CashQuestion.tsx";
import { ActionDialog } from "@/components/feature/customers/PaymentForm.tsx";
import { FieldNotes, fieldAria, labelClass, textareaClass } from "@/components/feature/settings/Field.tsx";
import { onRefused, withoutKeys, type Errors } from "@/components/feature/settings/form.ts";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { api } from "@/lib/api.ts";
import type { PurchaseDetail } from "@/lib/purchase-form.ts";
import { money } from "@/lib/receipt-text.ts";
import { lineOf, piecesOf, restOf, rowValues, typedLines, type ReturnAnswer, type ReturnRow, type Settle, type Typed } from "@/lib/supplier-return.ts";
import { formatMoney, formatQty } from "@/shared/decimal.ts";
import type { productDetail } from "@/shared/product-schemas.ts";
import { QtyRow, SettleChoice, useLess, useMoneyBack } from "./ReturnForm.tsx";

type Props = { purchase: PurchaseDetail; row: ReturnRow; onClose: () => void; onSaved: (answer: ReturnAnswer) => void; onStale: () => void };

const saved = (onSaved: Props["onSaved"]) => (answer: ReturnAnswer) => {
  if (!answer?.purchase) throw new Error("no return");
  onSaved(answer);
};

export function Arrived({ purchase: p, row, onClose, onSaved, onStale }: Props) {
  const { refresh } = useSession();
  const waiting = row.lines.filter((l) => restOf(l) > 0n);
  const [start] = useState<Typed>(() => Object.fromEntries(waiting.map((l) => [l.lineNo, { qty: formatQty(restOf(l)), inPieces: l.inPieces }])));
  const [typed, setTyped] = useState(start);
  const [dates, setDates] = useState<Record<number, string>>({});
  const [errors, setErrors] = useState<Errors>({});
  // Lines whose product has expiry dates; null until that is known.
  const [dated, setDated] = useState<number[] | null>(null);
  useEffect(() => {
    let newest = true;
    void Promise.all(
      waiting.map(async (l) => {
        const line = lineOf(p, l.lineNo);
        // A product that can't be read: its date can be added on the Stock page.
        const product = await api<z.infer<typeof productDetail>>("GET", `/products/${line.productId}`).catch(() => null);
        return product?.tracksExpiry ? l.lineNo : null;
      }),
    ).then((found) => newest && setDated(found.filter((n) => n !== null)));
    return () => {
      newest = false;
    };
    // Read once, for the lines the dialog opened with.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <ActionDialog<ReturnAnswer>
      title={`It arrived · ${row.number}`}
      path={`/supplier-returns/${row.id}/arrived`}
      keyed
      check="the purchase"
      submit="Add to stock"
      dirty={typed !== start || Object.values(dates).some(Boolean)}
      draft={() => {
        const rest = (lineNo: number) => {
          const l = waiting.find((x) => x.lineNo === lineNo);
          return l ? piecesOf(lineOf(p, lineNo), restOf(l), l.inPieces) : 0n;
        };
        const out = typedLines(p, typed, (line) => rest(line.lineNo), (name, amount) => `Still to come of ${name}: ${amount}. Enter that or less.`, "Enter how much of at least one product arrived.");
        // Taken in too early, the goods would get no date.
        const found: Errors = dated === null ? { 0: "Still loading. Press Add to stock again." } : out.errors;
        setErrors(found);
        if (Object.keys(found).length > 0) return null;
        return { lines: out.lines.map((l) => (dates[l.lineNo] ? { ...l, expiryDate: dates[l.lineNo] } : l)) };
      }}
      onClose={onClose}
      onSaved={saved(onSaved)}
      onRefused={(failure) => {
        onStale();
        onRefused(failure, refresh);
      }}
    >
      <ul className="divide-y divide-line-soft">
        {waiting.map((l) => {
          const line = lineOf(p, l.lineNo);
          return (
            <li key={l.lineNo} className="space-y-1 py-2">
              <p className="text-[15px] font-semibold text-ink [overflow-wrap:anywhere]">{line.name}</p>
              <QtyRow line={line} about="that arrived" packsOnly={!l.inPieces} value={typed[l.lineNo]!} error={errors[l.lineNo]} onChange={(v) => (setTyped((t) => ({ ...t, [l.lineNo]: v })), setErrors((e) => withoutKeys(e, [String(l.lineNo), "0"])))}>
                {dated?.includes(l.lineNo) && (
                  <label className="flex min-w-0 flex-wrap items-center gap-2 text-[13px] text-ink-muted">
                    Expiry date
                    <input type="date" aria-label={`Expiry date of ${line.name}`} value={dates[l.lineNo] ?? ""} onChange={(e) => setDates((d) => ({ ...d, [l.lineNo]: e.target.value }))} />
                  </label>
                )}
              </QtyRow>
            </li>
          );
        })}
      </ul>
      {errors[0] && (
        <p role="alert" className="text-[14px] font-semibold text-ink">
          {errors[0]}
        </p>
      )}
    </ActionDialog>
  );
}

export function GivenUp({ purchase: p, row, onClose, onSaved, onStale }: Props) {
  const { me, refresh } = useSession();
  const [settle, setSettle] = useState<Settle>("less");
  const values = rowValues(p, row.id, true);
  const value = values.every((v) => v !== null) ? values.reduce<bigint>((a, v) => a + v!, 0n) : null;
  const less = useLess(value);
  const moneyBack = useMoneyBack(settle === "money", less.given);
  return (
    <ActionDialog<ReturnAnswer>
      title={`It won't come · ${row.number}`}
      path={`/supplier-returns/${row.id}/given-up`}
      keyed
      check="the purchase"
      submit="Settle it"
      dirty={less.typed !== "" || settle !== "less" || moneyBack.dirty}
      draft={() => {
        const off = less.check();
        if (off === null) return null;
        const back = settle === "money" ? moneyBack.make() : undefined;
        if (back === null) return null;
        return { settle, valueOff: off, ...(back && { money: back }) };
      }}
      onClose={onClose}
      onSaved={saved(onSaved)}
      onRefused={(failure) => {
        if (moneyBack.refused(failure)) return;
        onStale();
        onRefused(failure, refresh);
      }}
    >
      <p className="text-[14px] text-ink-muted">What has not arrived is no longer waited for.</p>
      {value !== null && <p className="num text-[15px] font-semibold text-ink">{`What has not come cost ${money(formatMoney(value), me.shop.currency)}`}</p>}
      <SettleChoice options={["less", "money"]} value={settle} onChange={setSettle} />
      {less.fields}
      {moneyBack.fields}
    </ActionDialog>
  );
}

export function UndoReturn({ row, onClose, onSaved, onStale }: Props) {
  const { refresh } = useSession();
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string>();
  const cashBack = useCashBack("Has the cash been given back now?", "from");
  // After a part of a replacement arrived, only “It won't come” can be taken back.
  const wontCome = row.undoes === "wontCome";
  const what = wontCome ? "Undo “It won't come”" : "Undo return";
  return (
    <ActionDialog<ReturnAnswer>
      title={wontCome ? `${what} · ${row.number}` : `Undo ${row.number}`}
      path={`/supplier-returns/${row.id}/undo`}
      keyed
      check="the purchase"
      submit={what}
      dirty={reason !== ""}
      draft={() => {
        const missing = reason.trim() === "" ? "Say why." : undefined;
        setError(missing);
        if (cashBack.missing() || missing) return null;
        return { reason: reason.trim(), ...cashBack.body };
      }}
      onClose={onClose}
      onSaved={saved(onSaved)}
      onRefused={(failure) => {
        if (cashBack.refused(failure)) return;
        onStale();
        onRefused(failure, refresh);
      }}
    >
      <p className="text-[14px] text-ink-muted">
        {wontCome ? "What was settled for what won't come is taken back, and it is waited for again. What arrived stays." : "The goods come back into stock, and what was settled for them is taken back."}
      </p>
      <div className="min-w-0">
        <label htmlFor="return-undo-reason" className={labelClass}>
          Reason
        </label>
        <textarea id="return-undo-reason" rows={2} maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} className={textareaClass} {...fieldAria("return-undo-reason", { error })} />
        <FieldNotes id="return-undo-reason" error={error} />
      </div>
      {cashBack.question}
    </ActionDialog>
  );
}
