"use client";

import { memo } from "react";
import { X } from "lucide-react";
import { secondaryButton, selectClass } from "@/components/feature/settings/Field.tsx";
import type { Line, LineField } from "@/lib/purchase-form.ts";

// The columns of a line where there is room; on a phone the name takes the first row and the fields the second.
const COLUMNS = "@3xl:grid-cols-[minmax(0,1fr)_540px_110px_44px]";

// Names the columns where the fields' own labels are not shown.
export function LineHeadings({ cost, made }: { cost: boolean; made: boolean }) {
  return (
    <div aria-hidden className={`hidden gap-x-2 pb-1 text-[13px] font-semibold text-ink @3xl:grid ${COLUMNS}`}>
      <span>Product</span>
      <span className="flex gap-2">
        <span className="w-[90px]">Quantity</span>
        <span className="w-[90px]">Unit</span>
        {cost && <span className="w-[100px]">{made ? "Cost for one" : "Price"}</span>}
        {cost && !made && <span className="w-[70px]">GST %</span>}
        <span>Expiry date</span>
      </span>
      <span className="text-right">{cost ? "Total" : ""}</span>
    </div>
  );
}

const small = "mb-0.5 block truncate text-[12px] font-medium text-ink-muted @3xl:sr-only";
const input = "num w-full min-w-0 aria-invalid:border-danger !px-2";

// One product of a purchase. Memoised, with stable callbacks, so that typing in one of 100 lines stays quick.
export const PurchaseLine = memo(function PurchaseLine({
  line,
  cost,
  made,
  total,
  compare,
  canReprice,
  error,
  bad,
  today,
  onChange,
  onRemove,
  onReprice,
}: {
  line: Line;
  cost: boolean;
  made: boolean;
  total: string | null;
  // "Cost ₹100 → ₹120, you sell at ₹125"
  compare: string | null;
  canReprice: boolean;
  error: string | undefined;
  // The field the error is about.
  bad?: LineField;
  today: string;
  onChange: (key: string, patch: Partial<Line>) => void;
  onRemove: (key: string) => void;
  onReprice: (productId: string) => void;
}) {
  const p = line.product;
  const id = `purchase-line-${line.key}`;
  const unit = line.inPieces ? p.pieceName! : p.unitName;
  const wrong = (field: LineField) => (error && bad === field ? { "aria-invalid": true, "aria-describedby": `${id}-error` } : {});
  return (
    <li aria-label={p.name} className={`grid grid-cols-[minmax(0,1fr)_auto_44px] items-center gap-x-2 gap-y-1 py-2 ${COLUMNS}`}>
      <span className="min-w-0 font-semibold text-ink [overflow-wrap:anywhere]">{p.name}</span>
      <span className="num text-right font-bold whitespace-nowrap text-ink @3xl:col-start-3 @3xl:row-start-1">{total}</span>
      <button type="button" aria-label={`Remove ${p.name}`} onClick={() => onRemove(line.key)} className="press flex h-11 w-11 items-center justify-center rounded-control bg-ink/5 text-ink-muted @3xl:col-start-4 @3xl:row-start-1">
        <X size={18} aria-hidden />
      </button>
      <div className="col-span-3 flex flex-wrap items-end gap-2 @3xl:col-span-1 @3xl:col-start-2 @3xl:row-start-1 @3xl:flex-nowrap">
        <label className="w-[72px] grow @3xl:w-[90px] @3xl:grow-0">
          <span className={small}>{`Qty, ${unit}`}</span>
          <input id={`${id}-qty`} aria-label={`Quantity of ${p.name}`} {...wrong("qty")} inputMode="decimal" autoComplete="off" className={input} value={line.qty} onFocus={(e) => e.target.select()} onChange={(e) => onChange(line.key, { qty: e.target.value })} />
        </label>
        {p.packSize !== null && p.pieceName !== null ? (
          <label className="w-[84px] grow @3xl:w-[90px] @3xl:grow-0">
            <span className={small}>Counted in</span>
            <select aria-label={`Count ${p.name} in`} className={`${selectClass} !bg-[position:right_6px_center] !pl-2 !pr-7`} value={line.inPieces ? "pieces" : "packs"} onChange={(e) => onChange(line.key, { inPieces: e.target.value === "pieces" })}>
              <option value="packs">{p.unitName}</option>
              <option value="pieces">{p.pieceName}</option>
            </select>
          </label>
        ) : (
          <span aria-hidden className="hidden w-[90px] self-center text-[14px] text-ink-muted [overflow-wrap:anywhere] @3xl:block">{unit}</span>
        )}
        {cost && (
          <label className="w-[84px] grow @3xl:w-[100px] @3xl:grow-0">
            <span className={small}>{made ? "Cost for one" : "Price"}</span>
            <input id={`${id}-price`} {...wrong("price")} aria-label={`${made ? "Cost for one" : "Price"} of ${p.name}`} inputMode="decimal" autoComplete="off" placeholder={made ? "Cost" : "Price"} className={input} value={line.price} onFocus={(e) => e.target.select()} onChange={(e) => onChange(line.key, { price: e.target.value })} />
          </label>
        )}
        {cost && !made && (
          <label className="w-[56px] grow @3xl:w-[70px] @3xl:grow-0">
            <span className={small}>GST %</span>
            <input id={`${id}-gst`} {...wrong("gst")} aria-label={`GST rate of ${p.name}`} inputMode="decimal" autoComplete="off" className={input} value={line.gstRate} onFocus={(e) => e.target.select()} onChange={(e) => onChange(line.key, { gstRate: e.target.value })} />
          </label>
        )}
        {p.tracksExpiry && (
          <label className="w-[150px] grow @3xl:grow-0">
            <span className={small}>Expiry date</span>
            <input id={`${id}-expiry`} {...wrong("expiry")} type="date" aria-label={`Expiry date of ${p.name}`} min={line.wasExpiry ? undefined : today} className="w-full min-w-0 aria-invalid:border-danger !px-2" value={line.expiryDate} onChange={(e) => onChange(line.key, { expiryDate: e.target.value })} />
          </label>
        )}
      </div>
      {compare !== null && (
        <div className="col-span-3 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl bg-warn-bg px-3 py-1.5 text-[14px] text-ink @3xl:col-span-4">
          <span className="min-w-0 [overflow-wrap:anywhere]">{compare}</span>
          {canReprice && (
            <>
              <button type="button" aria-haspopup="dialog" onClick={(e) => (e.currentTarget.focus(), onReprice(p.productId))} className={`${secondaryButton} !min-h-11 !py-1.5 !text-[14px]`}>
                Change price
              </button>
              <span className="text-[13px] text-ink-muted">A new price is for every branch.</span>
            </>
          )}
        </div>
      )}
      {error && (
        <p id={`${id}-error`} role="alert" className="col-span-3 text-[13px] font-semibold text-ink [overflow-wrap:anywhere] @3xl:col-span-4">
          {error}
        </p>
      )}
    </li>
  );
});
