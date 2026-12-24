"use client";

import type { ReactNode } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import type { z } from "zod";
import { ProductThumb } from "@/components/ui/ProductThumb.tsx";
import { moneyText, priceRange } from "@/lib/money.ts";
import { shortText } from "@/lib/stock-form.ts";
import { formatQty, parseQty } from "@/shared/decimal.ts";
import type { productRow } from "@/shared/product-schemas.ts";
import { stockText, type StockStatus } from "@/shared/stock-rules.ts";

export type ProductListRow = z.infer<typeof productRow>;
type Variant = ProductListRow["variants"][number];

// The desktop columns. The header in Stock uses these inside the same padded card, so they line up.
export const ROW_COLUMNS = "lg:grid-cols-[minmax(0,1fr)_9.5rem_8.5rem_6.5rem]";

const STATUS: Record<StockStatus, { label: string; className: string }> = {
  out: { label: "Out", className: "bg-danger-bg text-danger" },
  low: { label: "Low", className: "bg-warn-bg text-warn" },
  ok: { label: "In stock", className: "bg-success-bg text-success" },
};

// The label is text, so the status is never shown by colour alone.
function StatusChip({ status }: { status: StockStatus | null }) {
  if (status === null) return null; // stock isn't counted
  return <span className={`inline-block rounded-full px-2.5 py-1 text-[13px] font-bold ${STATUS[status].className}`}>{STATUS[status].label}</span>;
}

// Variants share the product's unit, so their packs and loose pieces add up.
function totalStock(variants: Variant[], of: "stock" | "short" = "stock") {
  let packs = 0n;
  let loose = 0n;
  for (const v of variants) {
    packs += parseQty(v[of].packs);
    loose += parseQty(v[of].loose);
  }
  return { packs: formatQty(packs), loose: formatQty(loose) };
}

// What is sold without stock has its own mark beside the status.
function ShortMark({ short }: { short: string | null }) {
  if (short === null) return null;
  return <span className="inline-block rounded-full bg-warn-bg px-2.5 py-1 text-[13px] font-bold text-warn [overflow-wrap:anywhere]">{`${short} sold without stock`}</span>;
}

// Products with options say how many variants need stock; a plain product has one status.
function statusSummary(row: ProductListRow): ReactNode {
  if (row.optionNames.length === 0) return <StatusChip status={row.variants[0].status} />;
  const parts = [row.lowCount > 0 ? `${row.lowCount} low` : null, row.outCount > 0 ? `${row.outCount} out` : null].filter(Boolean);
  return <span className="text-[13px] font-bold text-ink">{parts.length > 0 ? parts.join(", ") : "In stock"}</span>;
}

// One product in the stock list, with its variants under it when it has options. `menu` is the screen's actions button.
export function ProductRow({
  row,
  currency,
  open,
  onToggle,
  highlighted = false,
  scanned,
  menu,
}: {
  row: ProductListRow;
  currency: string;
  open: boolean;
  onToggle: () => void;
  highlighted?: boolean;
  /** The barcode that found this row; its variant is marked. */
  scanned?: string;
  menu?: ReactNode;
}) {
  const expandable = row.optionNames.length > 0;
  const variantsId = `variants-${row.id}`;
  const prices = row.variants.map((v) => v.price);
  const total = totalStock(row.variants);
  const short = shortText(totalStock(row.variants, "short"), row.unitName, row.pieceUnitName);

  return (
    <li
      id={`product-${row.id}`}
      tabIndex={-1}
      data-found={highlighted ? "true" : undefined}
      className={`py-1.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${
        highlighted ? "-mx-3 rounded-xl bg-surface px-3 ring-2 ring-inset ring-primary" : ""
      }`}
    >
      <div className={`flex flex-col gap-1 lg:grid ${ROW_COLUMNS} lg:items-center lg:gap-4`}>
        <div className="flex min-w-0 items-center gap-3">
          <ProductThumb productId={row.id} name={row.name} photoVersion={row.photoVersion} size={40} />
          <div className="min-w-0 flex-1">
            <div className="flex min-w-0 items-center gap-1">
              {expandable ? (
                <button
                  type="button"
                  aria-expanded={open}
                  aria-controls={open ? variantsId : undefined}
                  onClick={onToggle}
                  className="flex min-h-11 min-w-0 flex-1 items-center gap-1 text-left text-[15px] font-bold text-ink"
                >
                  {open ? <ChevronDown size={18} className="shrink-0" aria-hidden /> : <ChevronRight size={18} className="shrink-0" aria-hidden />}
                  <span className="min-w-0 [overflow-wrap:anywhere]">{row.name}</span>
                </button>
              ) : (
                <p className="min-w-0 flex-1 py-2 text-[15px] font-bold text-ink [overflow-wrap:anywhere]">{row.name}</p>
              )}
              {menu}
            </div>
            <p className="text-[13px] text-ink-muted [overflow-wrap:anywhere]">
              {row.categoryName ?? "No category"}
              {row.expiry === "expiring" && <span className="ml-2 rounded-full bg-warn-bg px-2 py-0.5 font-bold text-warn">Expiring</span>}
              {row.expiry === "expired" && <span className="ml-2 rounded-full bg-danger-bg px-2 py-0.5 font-bold text-danger">Expired</span>}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-0 pl-[3.25rem] text-[14px] lg:contents">
          <p className="num font-bold text-ink [overflow-wrap:break-word] lg:text-right">
            <span className="sr-only">Price: </span>
            {expandable ? priceRange(prices, currency) : moneyText(prices[0], currency)}
            <wbr />/{row.unitName}
          </p>
          <p className="num font-bold text-ink [overflow-wrap:anywhere] lg:text-right">
            <span className="sr-only">In stock: </span>
            {row.countsStock ? stockText(total, row.unitName, row.pieceUnitName) : "Not counted"}
          </p>
          {row.countsStock && (
            <p>
              <span className="sr-only">Status: </span>
              {statusSummary(row)} <ShortMark short={short} />
            </p>
          )}
        </div>
      </div>

      {expandable && open && (
        <ul id={variantsId} className="mt-3 space-y-2 border-l-2 border-line-soft pl-4 ml-[3.25rem]">
          {row.variants.map((v) => (
            <li
              key={v.id}
              data-scanned={scanned && v.barcode === scanned ? "true" : undefined}
              className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-xl bg-surface px-3.5 py-2.5 data-scanned:ring-2 data-scanned:ring-inset data-scanned:ring-primary"
            >
              <span className="min-w-0 text-[14px] font-semibold text-ink [overflow-wrap:anywhere]">{v.optionValues.join(" / ")}</span>
              <span className="num text-[13px] text-ink-muted [overflow-wrap:anywhere]">
                {moneyText(v.price, currency)}
                {v.barcode && ` · ${v.barcode}`}
              </span>
              {row.countsStock && <span className="num text-[14px] font-bold text-ink">{stockText(v.stock, row.unitName, row.pieceUnitName)}</span>}
              <StatusChip status={v.status} />
              <ShortMark short={shortText(v.short, row.unitName, row.pieceUnitName)} />
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}
