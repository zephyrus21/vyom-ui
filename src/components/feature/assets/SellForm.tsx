"use client";

import { useState } from "react";
import { CashQuestion, useCashBack } from "@/components/feature/cashbook/CashQuestion.tsx";
import { HereLoading } from "@/components/feature/cashbook/MoneyDialog.tsx";
import { ActionDialog } from "@/components/feature/customers/PaymentForm.tsx";
import { BELOW_ZERO } from "@/components/feature/expenses/ExpenseForm.tsx";
import { chip, DayField, radio } from "@/components/feature/expenses/PayFields.tsx";
import { partTitle, FieldNotes, fieldAria, labelClass, selectClass, textareaClass } from "@/components/feature/settings/Field.tsx";
import { onRefused } from "@/components/feature/settings/form.ts";
import { TextBox } from "@/components/feature/stock/TextBox.tsx";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { api } from "@/lib/api.ts";
import { useBranch } from "@/lib/branch-store.ts";
import { useWhen } from "@/lib/cashbook.ts";
import { WAY_TEXT } from "@/lib/expense-form.ts";
import { money } from "@/lib/receipt-text.ts";
import { assetNo, STEPS } from "@/shared/asset-rules.ts";
import { EXPENSE_WAYS, type ExpenseWay } from "@/shared/expense-schemas.ts";
import { positiveMoney } from "@/shared/product-schemas.ts";
import { todayIn } from "@/shared/stock-rules.ts";
import { staleText } from "./StepForm.tsx";
import { useHereOf, wrap, type AssetDetail } from "./words.ts";

// Selling: the money goes into the drawer or an account of the asset's own branch.
export function SellForm({ asset, onClose, onSaved, onStale }: { asset: AssetDetail; onClose: () => void; onSaved: () => void; onStale: () => void }) {
  const { me, refresh } = useSession();
  const { timezone } = me.shop;
  const today = todayIn(timezone);
  const last = asset.steps[0]?.onDay;
  const active = useBranch((s) => s.activeBranchId);
  const [day, setDay] = useState(today);
  const [opened] = useState(today);
  const [amount, setAmount] = useState("");
  const [way, setWay] = useState<ExpenseWay>("cash");
  const [accountId, setAccountId] = useState<string | null>(null);
  const [buyer, setBuyer] = useState("");
  const [errors, setErrors] = useState<{ amount?: string; day?: string; cash?: string }>({});
  const { here, error: hereError, reload } = useHereOf(asset.branchId);
  const when = useWhen(reload);
  const counted = way === "cash" ? (here?.lastCountAt ?? null) : null;
  const moved = counted === null ? null : when.value(day, counted, timezone);
  const accounts = here?.accounts.filter((a) => !a.archived) ?? [];
  const chosen = accountId ?? (way === "card" ? here?.cardAccountId : here?.upiAccountId) ?? "";
  const possible = STEPS[asset.state].includes("gone");

  return (
    <ActionDialog<{ saleId: string }>
      title={`Sell · ${assetNo(asset.no)}`}
      path={`/assets/${asset.id}/sell`}
      request={(body) => api("POST", `/assets/${asset.id}/sell`, body, asset.branchId)}
      keyed
      check="the asset and the cash book"
      submit={possible ? "Sell" : null}
      dirty={amount !== "" || buyer !== "" || day !== opened || way !== "cash" || accountId !== null || when.picked !== null}
      draft={() => {
        const parsed = positiveMoney.safeParse(amount.trim());
        const found: typeof errors = {
          ...(!parsed.success && { amount: "Enter what it was sold for." }),
          ...((day === "" || day > today || (last !== undefined && day < last)) && { day: "Choose a day, not in the future and not before the last step." }),
          ...(here === null && { cash: hereError === null ? "Still loading the drawer's details. Press Sell again in a moment." : "The drawer's details could not be loaded. Press Try again above." }),
          ...(counted !== null && moved === null && { cash: "Say when the cash moved." }),
        };
        setErrors(found);
        if (Object.keys(found).length > 0 || !parsed.success) return null;
        return {
          version: asset.version,
          onDay: day,
          amount: parsed.data,
          way,
          accountId: way === "cash" || accounts.length < 2 ? null : chosen,
          ...(counted !== null && { cash: moved! }),
          ...(way === "cash" && { lastCountAt: here!.lastCountAt }),
          buyer: buyer.trim(),
        };
      }}
      say={(failure) => (failure.code === "ASSET_CHANGED" ? staleText("Sell") : undefined)}
      onClose={onClose}
      onRefused={(failure) => {
        if (when.refused(failure)) return;
        onStale();
        if (failure.code !== "ASSET_CHANGED") onRefused(failure, refresh);
      }}
      onSaved={onSaved}
    >
      <p className={`text-[15px] font-semibold text-ink ${wrap}`}>{asset.name}</p>
      {!possible && <p className="text-[14px] text-ink">{"That is no longer possible from where it is now."}</p>}
      {active !== asset.branchId && <p className={`text-[14px] font-medium text-ink ${wrap}`}>{`The money goes into ${asset.branchName}: its drawer, or an account.`}</p>}
      <TextBox id="sell-amount" label="Sold for" inputMode="decimal" autoComplete="off" value={amount} frozen={false} onChange={(v) => (setAmount(v), setErrors({}))} error={errors.amount} />
      <fieldset className="min-w-0 space-y-2 border-0 p-0">
        <legend className={`mb-2 ${partTitle}`}>Paid by</legend>
        <div className="flex flex-wrap gap-2">
          {EXPENSE_WAYS.map((w) => (
            <label key={w} className={chip}>
              <input type="radio" name="sell-way" className={radio} checked={way === w} onChange={() => (setWay(w), setAccountId(null), setErrors({}))} />
              {WAY_TEXT[w]}
            </label>
          ))}
        </div>
      </fieldset>
      {way !== "cash" && accounts.length > 1 && (
        <div className="min-w-0">
          <label htmlFor="sell-account" className={labelClass}>
            Account
          </label>
          <select id="sell-account" className={selectClass} value={chosen} onChange={(e) => setAccountId(e.target.value)}>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </div>
      )}
      {here === null && <HereLoading error={hereError} onRetry={reload} />}
      <DayField id="sell-day" label="Day sold" value={day} today={today} min={last ?? ""} onChange={(v) => (setDay(v), setErrors({}))} error={errors.day} />
      {counted !== null && <CashQuestion kind="late" lastCountAt={counted} value={moved} onChange={(v) => (when.pick(v), setErrors({}))} />}
      <TextBox id="sell-buyer" label="Sold to (optional)" autoComplete="off" maxLength={80} value={buyer} frozen={false} onChange={setBuyer} />
      <FieldNotes id="sell-cash" error={errors.cash} />
    </ActionDialog>
  );
}

export function UndoSale({ asset, onClose, onSaved, onStale }: { asset: AssetDetail; onClose: () => void; onSaved: (notice: string | null) => void; onStale: () => void }) {
  const { me, refresh } = useSession();
  const sale = asset.sale;
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string>();
  const cashBack = useCashBack();
  const [id] = useState(sale?.id);
  // An archived branch can't be acted in: its sales are undone from the one chosen.
  const branch = me.branches.some((b) => b.id === asset.branchId) ? asset.branchId : undefined;
  return (
    <ActionDialog<{ belowZero: boolean }>
      title={`Undo the sale · ${assetNo(asset.no)}`}
      path={`/assets/sales/${id}/undo`}
      request={(body) => api("POST", `/assets/sales/${id}/undo`, body, branch)}
      keyed
      check="the asset and the cash book"
      submit={sale ? "Undo the sale" : null}
      dirty={reason !== ""}
      draft={() => {
        const missing = reason.trim() === "" ? "Say why." : undefined;
        setError(missing);
        if (cashBack.missing() || missing) return null;
        return { reason: reason.trim(), ...cashBack.body };
      }}
      onClose={onClose}
      onSaved={(answer) => onSaved(answer?.belowZero ? BELOW_ZERO : null)}
      onRefused={(failure) => {
        if (cashBack.refused(failure)) return;
        onStale();
        onRefused(failure, refresh);
      }}
    >
      <p className={`text-[15px] font-semibold text-ink ${wrap}`}>{sale?.amount !== undefined ? `${money(sale.amount, me.shop.currency)} goes out again, and ${asset.name} is back in the shop.` : `${asset.name} is back in the shop, and the money goes out again.`}</p>
      <div className="min-w-0">
        <label htmlFor="sell-reason" className={labelClass}>
          Why?
        </label>
        <textarea id="sell-reason" rows={2} maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} className={textareaClass} {...fieldAria("sell-reason", { error })} />
        <FieldNotes id="sell-reason" error={error} />
      </div>
      {cashBack.question}
    </ActionDialog>
  );
}
