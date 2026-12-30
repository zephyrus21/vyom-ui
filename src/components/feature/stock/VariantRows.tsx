"use client";

import { useState, type KeyboardEvent } from "react";
import { partTitle, FieldNotes, inputClass, labelClass, secondaryButton } from "@/components/feature/settings/Field.tsx";
import { CameraButton } from "./CameraButton.tsx";
import { noSubmit } from "./next-field.ts";
import { addBack, cards, fillAll, holderOf, keepStockHere, patchRow, removedRows, removeRow, rowName, MAX_ROWS, type Model, type Row } from "@/lib/product-model.ts";
import type { RowErrors } from "@/lib/product-problems.ts";
import { TextBox, levelGrid } from "./TextBox.tsx";
import { FULL } from "./ProductNotice.tsx";

const onEnter = (event: KeyboardEvent<HTMLInputElement>, run: () => void) => {
  if (event.key !== "Enter") return;
  event.preventDefault();
  run();
};

// The boxes of one row, for the plain form and for each card.
export function RowFields({
  row,
  priceLabel,
  openingHint,
  errors = {},
  canCost,
  canOpening,
  openingClosed,
  packsOn,
  tracksExpiry,
  frozen,
  patch,
  ownUse = false,
}: {
  row: Row;
  priceLabel: string;
  openingHint?: string;
  errors?: RowErrors[string];
  canCost: boolean;
  canOpening: boolean;
  openingClosed: string;
  packsOn: boolean;
  tracksExpiry: boolean;
  frozen: boolean;
  patch: (p: Partial<Row>) => void;
  /** For own use: there is no selling price. */
  ownUse?: boolean;
}) {
  // Opening stock typed before it stopped being possible stays on screen, with the reason.
  const blocked = !canOpening && row.openingQty.trim() !== "";
  const showOpening = canOpening || blocked;
  const box = (field: "price" | "costPrice" | "barcode" | "piecePrice" | "openingQty" | "openingExpiry", id: string) => ({
    id: `${id}-${row.key}`,
    error: errors[field],
    value: row[field],
    onChange: (v: string) => patch({ [field]: v }),
    frozen,
  });
  return (
    <>
      {!ownUse && <TextBox {...box("price", "price")} label={priceLabel} inputMode="decimal" />}
      {canCost && <TextBox {...box("costPrice", "cost")} label="Cost price" inputMode="decimal" />}
      <TextBox {...box("barcode", "barcode")} label="Barcode" maxLength={64} onEnter={noSubmit} end={!frozen && <CameraButton onCode={(barcode) => patch({ barcode })} />} />
      {packsOn && !ownUse && <TextBox {...box("piecePrice", "piece-price")} label="Piece price (optional)" hint="Leave empty to divide the pack price by the pieces in it." inputMode="decimal" />}
      {showOpening && <TextBox {...box("openingQty", "opening")} {...(blocked && { error: openingClosed })} label="Opening stock" hint={openingHint} inputMode="decimal" />}
      {showOpening && tracksExpiry && <TextBox {...box("openingExpiry", "expiry")} label="Expiry date" hint="Leave empty for no date." type="date" />}
    </>
  );
}

// One card per combination the product is sent with. Prices, cost, barcode and stock are set per card.
export function VariantRows({
  model,
  canCost,
  canOpening,
  openingClosed,
  packsOn,
  tracksExpiry,
  rowErrors,
  frozen,
  onModel,
  ownUse = false,
}: {
  model: Model;
  canCost: boolean;
  canOpening: boolean;
  openingClosed: string;
  packsOn: boolean;
  tracksExpiry: boolean;
  rowErrors: RowErrors;
  frozen: boolean;
  onModel: (next: Model) => void;
  ownUse?: boolean;
}) {
  const [allPrice, setAllPrice] = useState("");
  const [allCost, setAllCost] = useState("");
  const [full, setFull] = useState(false);
  const holder = holderOf(model);
  const shown = cards(model);
  // Stored combinations the person removed are listed with those to be deleted, above the buttons.
  const removed = removedRows(model).filter((r) => r.id === null);
  const applyAll = () => {
    let next = model;
    if (allPrice.trim() !== "") next = fillAll(next, "price", allPrice.trim());
    if (canCost && allCost.trim() !== "") next = fillAll(next, "costPrice", allCost.trim());
    onModel(next);
  };

  const restore = (key: string) => {
    const next = addBack(model, key);
    setFull(next === model);
    onModel(next);
  };

  return (
    <div className="min-w-0 space-y-4">
      <fieldset className="grid grid-cols-2 gap-2 sm:grid-cols-[1fr_1fr_auto] sm:items-end" hidden={ownUse && !canCost}>
        <legend className={`mb-2 ${partTitle}`}>Set for all combinations</legend>
        {!ownUse && (
          <div className="min-w-0">
            <label htmlFor="all-price" className={labelClass}>
              Price for all
            </label>
            <input id="all-price" inputMode="decimal" value={allPrice} readOnly={frozen} onChange={(e) => setAllPrice(e.target.value)} onKeyDown={(e) => onEnter(e, applyAll)} className={inputClass} />
          </div>
        )}
        {canCost && (
          <div className="min-w-0">
            <label htmlFor="all-cost" className={labelClass}>
              Cost for all
            </label>
            <input id="all-cost" inputMode="decimal" value={allCost} readOnly={frozen} onChange={(e) => setAllCost(e.target.value)} onKeyDown={(e) => onEnter(e, applyAll)} className={inputClass} />
          </div>
        )}
        <button type="button" aria-disabled={frozen || undefined} onClick={applyAll} className={`${secondaryButton} col-span-2 sm:col-span-1`}>
          Apply to all
        </button>
      </fieldset>

      {holder && <p className="text-[14px] font-semibold text-ink [overflow-wrap:anywhere]">{`The stock you have now stays with ${rowName(model, holder)}.`}</p>}

      <ul className="space-y-3">
        {shown.map((r) => {
          const name = rowName(model, r);
          const errs = rowErrors[r.key] ?? {};
          return (
            <li key={r.key} role="group" aria-labelledby={`card-${r.key}`} className="min-w-0 space-y-3 rounded-2xl border border-line bg-panel p-3.5">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <p id={`card-${r.key}`} tabIndex={-1} className="text-[15px] font-bold text-ink [overflow-wrap:anywhere]">
                    {name}
                  </p>
                  {r.inStock && <p className="text-[13px] text-ink-muted">Has stock</p>}
                  <FieldNotes id={`row-${r.key}`} error={errs.optionValues ?? errs.id ?? errs.variant} />
                </div>
                <button type="button" aria-label={`Remove combination ${name}`} aria-disabled={frozen || undefined} onClick={() => onModel(removeRow(model, r.key))} className={secondaryButton}>
                  Remove
                </button>
              </div>
              {holder && holder.key !== r.key && (
                <button type="button" aria-label={`Keep the stock here: ${name}`} aria-disabled={frozen || undefined} onClick={() => {
                  if (!frozen) document.getElementById(`card-${r.key}`)?.focus();
                  onModel(keepStockHere(model, r.key));
                }} className={secondaryButton}>
                  Keep the stock here
                </button>
              )}
              <div className={`${levelGrid} sm:grid-cols-3`}>
                <RowFields row={r} ownUse={ownUse} priceLabel="Price" errors={errs} canCost={canCost} canOpening={canOpening} openingClosed={openingClosed} packsOn={packsOn} tracksExpiry={tracksExpiry} frozen={frozen} patch={(p) => onModel(patchRow(model, r.key, p))} />
              </div>
            </li>
          );
        })}
      </ul>

      {removed.length > 0 && (
        <section aria-labelledby="removed-title" className="space-y-2">
          <h4 id="removed-title" className={`mb-2 ${partTitle}`}>
            Removed combinations
          </h4>
          <ul className="flex flex-wrap gap-2">
            {removed.map((r) => {
              const name = rowName(model, r);
              return (
                <li key={r.key}>
                  <button type="button" aria-label={`Add back ${name}`} aria-disabled={frozen || undefined} onClick={() => restore(r.key)} className={secondaryButton}>
                    {`Add back ${name}`}
                  </button>
                </li>
              );
            })}
          </ul>
          {full && shown.length >= MAX_ROWS && <FieldNotes id="removed" error={FULL} />}
        </section>
      )}
    </div>
  );
}
