"use client";

import { useState } from "react";
import { FieldNotes, fieldAria, labelClass, selectClass } from "@/components/feature/settings/Field.tsx";
import { GST_CHOICES, type Draft } from "@/lib/product-form.ts";
import { chosenRow, isTable, patchRow, type Row } from "@/lib/product-model.ts";
import type { Errors } from "@/components/feature/settings/form.ts";
import type { RowErrors } from "@/lib/product-problems.ts";
import { DetailLines } from "./DetailLines.tsx";
import { OptionsEditor } from "./OptionsEditor.tsx";
import { PhotoField, type PhotoChange, type StoredPhoto } from "./PhotoField.tsx";
import { RowFields, VariantRows } from "./VariantRows.tsx";
import { TextBox, levelGrid } from "./TextBox.tsx";

export type Lists = { categories: { id: string; name: string }[]; units: { id: string; name: string; allowsDecimals: boolean }[] };
export type Settings = { usesOptions: boolean; usesExpiry: boolean; usesPacks: boolean; pricesIncludeGst: boolean; lowStockLevel: string; expiringSoonDays: number };

const GST_LABEL: Record<string, string> = { "0.00": "0%", "3.00": "3%", "5.00": "5%", "18.00": "18%", "40.00": "40%" };

// Own use is always counted. Back for sale, a price of nothing is no price: one is asked for.
function switchUse(values: Draft, ownUse: boolean): Partial<Draft> {
  if (ownUse) return { ownUse, countsStock: true };
  const rows = values.model.rows.map((r) => (Number(r.price) === 0 ? { ...r, price: "" } : r));
  return { ownUse, model: { ...values.model, rows } };
}

// The product's fields. Sections a switch hides still show when the product already uses them.
export function ProductFields({
  values,
  set,
  typed,
  setTyped,
  errors,
  rowErrors,
  lists,
  settings,
  labels,
  canCost,
  canOpening,
  openingClosed,
  openingBranch,
  canPhoto,
  photo,
  setPhoto,
  stored,
  name,
  frozen,
  canSwitchUse,
}: {
  values: Draft;
  set: (patch: Partial<Draft>) => void;
  typed: Record<string, string>;
  setTyped: (next: Record<string, string>) => void;
  errors: Errors;
  rowErrors: RowErrors;
  lists: Lists;
  settings: Settings;
  labels: string[];
  canCost: boolean;
  canOpening: boolean;
  openingClosed: string;
  openingBranch: string | null;
  canPhoto: boolean;
  photo: PhotoChange;
  setPhoto: (next: PhotoChange) => void;
  stored: StoredPhoto | null;
  name: string;
  frozen: boolean;
  /** May change the product between for sale and for own use. */
  canSwitchUse: boolean;
}) {
  const model = values.model;
  const table = isTable(model);
  const row: Row = chosenRow(model);
  // A section a switch hides stays while the product used it when the form opened.
  const [had] = useState({ packs: values.packsOn, options: model.optionsOn });
  const showPacks = settings.usesPacks || had.packs || values.packsOn;
  const showOptions = settings.usesOptions || had.options || model.optionsOn;
  const showExpiry = settings.usesExpiry || values.tracksExpiry;
  const priceLabel = settings.pricesIncludeGst ? "Selling price (including GST)" : "Selling price (before GST)";
  const single = (
    <fieldset className="min-w-0 space-y-4">
      <legend className="sr-only">Price and stock</legend>
      <div className={levelGrid}>
        <RowFields
          row={row}
          ownUse={values.ownUse}
          priceLabel={priceLabel}
          openingHint={canOpening && openingBranch ? `Opening stock goes to ${openingBranch}.` : undefined}
          errors={rowErrors[row.key]}
          canCost={canCost}
          canOpening={canOpening && values.countsStock}
          openingClosed={openingClosed}
          packsOn={values.packsOn}
          tracksExpiry={values.tracksExpiry}
          frozen={frozen}
          patch={(p) => set({ model: patchRow(model, row.key, p) })}
        />
      </div>
    </fieldset>
  );

  return (
    <div className="min-w-0 space-y-5">
      {canPhoto && <PhotoField name={name} stored={stored} value={photo} onChange={setPhoto} frozen={frozen} />}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <TextBox id="name" label="Name" error={errors.name} value={values.name} onChange={(v) => set({ name: v })} frozen={frozen} maxLength={120} />
        <div className="min-w-0">
          <label htmlFor="category" className={labelClass}>
            Category
          </label>
          <select id="category" value={values.categoryId} aria-disabled={frozen || undefined} onChange={(e) => set({ categoryId: e.target.value })} className={selectClass}>
            <option value="">No category</option>
            {lists.categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>
        <div className="min-w-0">
          <label htmlFor="unit" className={labelClass}>
            Unit
          </label>
          <select id="unit" value={values.unitId} aria-disabled={frozen || undefined} {...fieldAria("unit", { error: errors.unitId })} onChange={(e) => set({ unitId: e.target.value })} className={selectClass}>
            <option value="">Choose…</option>
            {lists.units.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name}
              </option>
            ))}
          </select>
          <FieldNotes id="unit" error={errors.unitId} />
        </div>
      </div>

      {(canSwitchUse || values.ownUse) && (
        <div>
          <label className="flex min-h-11 items-center gap-3 text-[15px] font-bold text-ink">
            <input
              type="checkbox"
              checked={values.ownUse}
              aria-disabled={frozen || !canSwitchUse || undefined}
              onChange={(e) => canSwitchUse && set(switchUse(values, e.target.checked))}
              className="h-5 w-5 shrink-0 accent-primary-ink"
            />
            For own use, not for sale
          </label>
          <p className="text-[13px] text-ink-muted">Things the shop uses up and never sells, such as carry bags, till rolls or cleaning supplies.</p>
        </div>
      )}

      {!values.ownUse && <div className="space-y-1">
        <label className="flex min-h-11 items-center gap-3 text-[15px] font-bold text-ink">
          <input
            type="checkbox"
            checked={!values.countsStock}
            aria-disabled={frozen || undefined}
            // Opening stock typed for it goes too: there is nowhere to put it.
            onChange={(e) => set(e.target.checked ? { countsStock: false, model: { ...model, rows: model.rows.map((r) => ({ ...r, openingQty: "", openingExpiry: "" })) } } : { countsStock: true })}
            className="h-5 w-5 shrink-0 accent-primary-ink"
          />
          {"Don't count stock"}
        </label>
        <p className="text-[13px] text-ink-muted">For services, repairs, charges and made-to-order things. They can always be sold.</p>
        {!values.countsStock && (
          <label className="flex min-h-11 items-center gap-3 text-[15px] font-bold text-ink">
            <input type="checkbox" checked={values.asksPrice} aria-disabled={frozen || undefined} onChange={(e) => set({ asksPrice: e.target.checked })} className="h-5 w-5 shrink-0 accent-primary-ink" />
            Ask the price when billing
          </label>
        )}
      </div>}

      {/* Before the opening stock, so the date box it adds appears below it, in view. */}
      {showExpiry && (
        <label className="flex min-h-11 items-center gap-3 text-[15px] font-bold text-ink">
          <input type="checkbox" checked={values.tracksExpiry} aria-disabled={frozen || undefined} onChange={(e) => set({ tracksExpiry: e.target.checked })} className="h-5 w-5 shrink-0 accent-primary-ink" />
          Has an expiry date
        </label>
      )}

      {!values.ownUse && <div>
        <label htmlFor="returnable" className="flex min-h-11 items-center gap-3 text-[15px] font-bold text-ink">
          <input id="returnable" type="checkbox" checked={values.returnable} aria-disabled={frozen || undefined} onChange={(e) => set({ returnable: e.target.checked })} className="h-5 w-5 shrink-0 accent-primary-ink" />
          Can be returned
        </label>
        <p className="text-[13px] text-ink-muted">Untick for things the shop does not normally take back, such as food or made-to-order items.</p>
      </div>}

      {!table && single}

      {showOptions && <OptionsEditor model={model} typed={typed} setTyped={setTyped} error={errors.options ?? errors.variants} frozen={frozen} onModel={(m) => set({ model: m })} />}
      {table && (
        <VariantRows ownUse={values.ownUse} model={model} canCost={canCost} canOpening={canOpening && values.countsStock} openingClosed={openingClosed} packsOn={values.packsOn} tracksExpiry={values.tracksExpiry} rowErrors={rowErrors} frozen={frozen} onModel={(m) => set({ model: m })} />
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <TextBox id="hsn" label="HSN (optional)" error={errors.hsn} value={values.hsn} onChange={(v) => set({ hsn: v })} frozen={frozen} inputMode="numeric" />
        <div className="min-w-0">
          <label htmlFor="gst" className={labelClass}>
            GST
          </label>
          <select
            id="gst"
            value={values.gstOther ? "other" : values.gstRate}
            aria-disabled={frozen || undefined}
            {...fieldAria("gst", { error: errors.gstRate })}
            onChange={(e) => (e.target.value === "other" ? set({ gstOther: true, gstRate: "" }) : set({ gstOther: false, gstRate: e.target.value }))}
            className={selectClass}
          >
            <option value="">Choose…</option>
            {GST_CHOICES.map((rate) => (
              <option key={rate} value={rate}>
                {GST_LABEL[rate]}
              </option>
            ))}
            <option value="other">Other</option>
          </select>
          <FieldNotes id="gst" error={errors.gstRate} />
        </div>
        {values.gstOther && <TextBox id="gst-other" label="Other GST rate (%)" error={errors.gstRate} hint="From 0 to 40, with up to 2 decimals." value={values.gstRate} onChange={(v) => set({ gstRate: v })} frozen={frozen} inputMode="decimal" />}
        {values.countsStock && <TextBox id="low-level" label="Low stock warning at" error={errors.lowStockLevel} hint={`Leave empty to use the shop's usual level (${settings.lowStockLevel}).`} value={values.lowStockLevel} onChange={(v) => set({ lowStockLevel: v })} frozen={frozen} inputMode="decimal" />}
      </div>

      {showPacks && (
        <fieldset className="min-w-0 space-y-3">
          <label className="flex min-h-11 items-center gap-3 text-[15px] font-bold text-ink">
            <input type="checkbox" checked={values.packsOn} aria-disabled={frozen || undefined} onChange={(e) => set({ packsOn: e.target.checked })} className="h-5 w-5 shrink-0 accent-primary-ink" />
            {values.ownUse ? "Comes in packs, counted by the piece too" : "Sold in packs and by the piece"}
          </label>
          {values.packsOn && (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <TextBox id="pack-size" label="Pack size" error={errors.packSize} hint="How many pieces are in one pack, such as 100." value={values.packSize} onChange={(v) => set({ packSize: v })} frozen={frozen} inputMode="decimal" />
              <div className="min-w-0">
                <label htmlFor="piece-unit" className={labelClass}>
                  Piece unit
                </label>
                <select id="piece-unit" value={values.pieceUnitId} aria-disabled={frozen || undefined} onChange={(e) => set({ pieceUnitId: e.target.value })} className={selectClass}>
                  <option value="">Choose…</option>
                  {lists.units.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name}
                    </option>
                  ))}
                </select>
                <FieldNotes id="piece-unit" error={errors.pieceUnitId} />
              </div>
            </div>
          )}
        </fieldset>
      )}

      <DetailLines details={values.details} labels={labels} error={errors.details} frozen={frozen} onChange={(details) => set({ details })} />
    </div>
  );
}
