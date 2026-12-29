"use client";

import type { z } from "zod";
import { partTitle, FieldNotes, TextField, fieldAria, labelClass, selectClass } from "@/components/feature/settings/Field.tsx";
import type { Errors } from "@/components/feature/settings/form.ts";
import { PAST_DATE, chooseText, isPast, shortText, variantOptionLabel, type Fields, type Reason } from "@/lib/stock-form.ts";
import { stockText } from "@/shared/stock-rules.ts";
import type { productDetail } from "@/shared/product-schemas.ts";

export type Detail = z.infer<typeof productDetail>;
const choiceClass = "flex min-h-11 items-center gap-3 text-[15px] font-medium text-ink";

// The fields of a stock-in, stock-out or use line for a chosen product. The shell decides what is sent.
export function StockMovementFields({
  mode,
  product,
  fields,
  set,
  errors,
  reasons,
  today,
  variantLocked,
  refusedQty,
  people = [],
}: {
  mode: "in" | "out" | "use";
  product: Detail;
  fields: Fields;
  set: (patch: Partial<Fields>) => void;
  errors: Errors;
  reasons: Reason[] | null;
  // Who can be named as taking what is used.
  people?: { id: string; name: string }[];
  today: string;
  // The variant came from a scanned barcode: it is shown as text, not as a choice.
  variantLocked: boolean;
  // The server said there is not that much: its message stands where the amount in stock stood.
  refusedQty: string | null;
}) {
  const stock = product.variants.find((v) => v.id === fields.variantId);
  const inStock = stock ? `In stock: ${stockText(stock.stock, product.unitName, product.pieceUnitName)}` : undefined;
  const short = mode === "in" && stock ? shortText(stock.short, product.unitName, product.pieceUnitName) : null;
  const noReasons = reasons !== null && reasons.length === 0;
  const past = mode === "in" && product.tracksExpiry && !fields.noDate && isPast(fields.date, today);
  const choose = chooseText(product.optionNames);
  const optionsLabel = product.optionNames.length > 0 ? product.optionNames.join(" and ") : "Variant";

  return (
    <div className="space-y-5">
      {product.variants.length > 1 && !variantLocked && (
        <div className="min-w-0">
          <label htmlFor="stock-variant" className={labelClass}>
            {optionsLabel}
          </label>
          <select
            id="stock-variant"
            value={fields.variantId}
            onChange={(event) => set({ variantId: event.target.value })}
            {...fieldAria("stock-variant", { error: errors.variantId })}
            className={selectClass}
          >
            <option value="">{choose}</option>
            {product.variants.map((v) => (
              <option key={v.id} value={v.id}>
                {variantOptionLabel(v, product.unitName, product.pieceUnitName)}
              </option>
            ))}
          </select>
          <FieldNotes id="stock-variant" error={errors.variantId} />
        </div>
      )}

      {product.packSize !== null && (
        <fieldset className="min-w-0">
          <legend className={`mb-2 ${partTitle}`}>Count in</legend>
          <div className="flex flex-wrap gap-x-6 gap-y-1">
            <label className={choiceClass}>
              <input type="radio" name="count" checked={fields.count === "packs"} onChange={() => set({ count: "packs" })} className="h-5 w-5" />
              {product.unitName}
            </label>
            <label className={choiceClass}>
              <input type="radio" name="count" checked={fields.count === "pieces"} onChange={() => set({ count: "pieces" })} className="h-5 w-5" />
              {product.pieceUnitName}
            </label>
          </div>
        </fieldset>
      )}

      <TextField
        id="stock-qty"
        label="Quantity"
        value={fields.qty}
        onChange={(qty) => set({ qty })}
        inputMode="decimal"
        autoComplete="off"
        hint={mode !== "in" && refusedQty === null ? inStock : undefined}
        error={errors.qty ?? refusedQty}
      />

      {short !== null && <p className="rounded-xl bg-warn-bg px-3.5 py-2.5 text-[14px] font-semibold text-warn [overflow-wrap:anywhere]">{`${short} sold without stock. This delivery settles that first.`}</p>}

      {mode === "in" && product.tracksExpiry && (
        <div className="space-y-3">
          {!fields.noDate && (
            <TextField
              id="stock-date"
              type="date"
              label="Expiry date"
              value={fields.date}
              onChange={(date) => set({ date })}
              error={errors.expiryDate ?? (past ? PAST_DATE : undefined)}
            />
          )}
          <label className={choiceClass}>
            <input type="checkbox" checked={fields.noDate} onChange={(event) => set({ noDate: event.target.checked })} className="h-5 w-5" />
            This stock has no expiry date
          </label>
          <p className="text-[13px] text-ink-muted">Stock without a date is used after dated stock.</p>
        </div>
      )}

      {mode === "in" && (
        <TextField
          id="stock-source"
          label="Supplier or source"
          value={fields.source}
          onChange={(source) => set({ source })}
          maxLength={200}
          hint="Supplier or where it came from. Optional."
          error={errors.source}
        />
      )}

      {mode === "use" && people.length > 0 && (
        <div className="min-w-0">
          <label htmlFor="stock-person" className={labelClass}>
            Who took it (optional)
          </label>
          <select id="stock-person" value={fields.personId} onChange={(event) => set({ personId: event.target.value })} className={selectClass}>
            <option value="">No one named</option>
            {people.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>
      )}

      {mode === "out" && (
        <div className="space-y-3">
          <div className="min-w-0">
            <label htmlFor="stock-reason" className={labelClass}>
              Reason
            </label>
            <select
              id="stock-reason"
              value={fields.reasonId}
              onChange={(event) => set({ reasonId: event.target.value })}
              {...fieldAria("stock-reason", { hint: noReasons ? noReasonsHint : undefined, error: errors.reasonId })}
              className={selectClass}
            >
              <option value="">Choose a reason</option>
              {(reasons ?? []).map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
            <FieldNotes id="stock-reason" hint={noReasons ? noReasonsHint : undefined} error={errors.reasonId} />
          </div>
          <label className={choiceClass}>
            <input type="checkbox" checked={fields.loss ?? reasonIsLoss(reasons, fields.reasonId)} onChange={(event) => set({ loss: event.target.checked })} className="h-5 w-5" />
            This is a loss
          </label>
          <p className="text-[13px] text-ink-muted">{product.ownUse ? "A loss is valued at cost." : "A loss is valued at cost, or at the selling price when there is no cost."}</p>
        </div>
      )}

      <TextField id="stock-notes" label={mode === "use" ? "Note (optional)" : "Notes"} value={fields.notes} onChange={(notes) => set({ notes })} maxLength={200} error={errors.notes} />
    </div>
  );
}

const noReasonsHint = "No reasons yet. Add one under Lists in Settings.";
const reasonIsLoss = (reasons: Reason[] | null, id: string) => reasons?.find((r) => r.id === id)?.isLoss ?? false;
