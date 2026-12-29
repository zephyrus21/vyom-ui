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

// The columns of a wide list: picture, name, category, price, stock, "Stock in", actions. The header in Stock uses them too.
// "Wide" is the list's own width (the @container in Stock), so it narrows when a detail opens beside it.
export const ROW_COLUMNS = "@min-[52rem]:grid-cols-[44px_minmax(0,1fr)_8rem_9.5rem_9.5rem_5.5rem_2.75rem]";
// Read out but not seen. Not `sr-only`: that class marks the column labels below.
const unseen = "absolute h-px w-px overflow-hidden [clip-path:inset(50%)]";

const STATUS: Record<StockStatus, { label: string; className: string }> = {
  out: { label: "Out", className: "bg-danger-bg text-danger" },
  low: { label: "Low", className: "bg-warn-bg text-warn" },
  ok: { label: "In stock", className: "" },
};
const tag = "inline-block rounded-full px-2.5 py-0.5 text-[14px] font-medium";

// The label is text, so the status is never shown by colour alone. Only Low and Out are marked for the eye.
function StatusChip({ status }: { status: StockStatus | null }) {
  if (status === null) return null; // stock isn't counted
  return <span className={status === "ok" ? unseen : `${tag} ${STATUS[status].className}`}>{STATUS[status].label}</span>;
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
  return <span className={`${tag} bg-warn-bg text-warn [overflow-wrap:anywhere]`}>{`${short} sold without stock`}</span>;
}

// Products with options say how many variants need stock; a plain product has one status.
function statusSummary(row: ProductListRow): ReactNode {
  if (row.optionNames.length === 0) return <StatusChip status={row.variants[0].status} />;
  const parts = [row.lowCount > 0 ? `${row.lowCount} low` : null, row.outCount > 0 ? `${row.outCount} out` : null].filter(Boolean);
  return <span className={parts.length > 0 ? `${tag} bg-warn-bg text-warn` : unseen}>{parts.length > 0 ? parts.join(", ") : "In stock"}</span>;
}

// One product in the stock list, with its variants under it when it has options. `menu` is the screen's actions button.
// Two lines when narrow (name, then category and price; stock at the right), a line of a table when wide.
export function ProductRow({
  row,
  currency,
  open,
  onToggle,
  highlighted = false,
  scanned,
  menu,
  tone,
  chosen = false,
  onOpen,
  onStockIn,
  quick = "Stock in",
}: {
  row: ProductListRow;
  currency: string;
  open: boolean;
  onToggle: () => void;
  highlighted?: boolean;
  /** The barcode that found this row; its variant is marked. */
  scanned?: string;
  menu?: ReactNode;
  /** The category's colour, for a product without a photo. */
  tone?: string;
  /** Its detail is the open one. */
  chosen?: boolean;
  /** A press on the row away from its buttons. The keyboard's way there is the actions menu. */
  onOpen?: () => void;
  onStockIn?: (from: HTMLButtonElement) => void;
  /** What the button of a wide row is called; for own use it is "Use". */
  quick?: string;
}) {
  const expandable = row.optionNames.length > 0;
  const variantsId = `variants-${row.id}`;
  const prices = row.variants.map((v) => v.price);
  const total = totalStock(row.variants);
  const short = shortText(totalStock(row.variants, "short"), row.unitName, row.pieceUnitName);
  const wrap = "min-w-0 [overflow-wrap:anywhere]";

  return (
    <li
      id={`product-${row.id}`}
      tabIndex={-1}
      data-found={highlighted ? "true" : undefined}
      onClick={
        onOpen &&
        ((event) => {
          // Not the row's own buttons, nor the list of its sizes and colours. (The row itself stands in a list.)
          const inner = (event.target as Element).closest("button, a, ul");
          if (!inner || !event.currentTarget.contains(inner)) onOpen();
        })
      }
      className={`-mx-3 px-3 py-2.5 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary-ink ${
        onOpen ? "cursor-pointer" : ""
      } ${chosen ? "rounded-[14px] bg-tint" : onOpen ? "hover:rounded-[14px] hover:bg-surface" : ""} ${highlighted ? "rounded-[14px] bg-surface ring-2 ring-inset ring-primary-ink" : ""}`}
    >
      <div className={`grid grid-cols-[44px_minmax(0,1fr)_minmax(0,auto)_auto] items-center gap-x-3 ${ROW_COLUMNS}`}>
        <div className="row-span-2 @min-[52rem]:row-span-1">
          <ProductThumb productId={row.id} name={row.name} photoVersion={row.photoVersion} size={44} tone={tone} />
        </div>
        <div className="col-start-2 min-w-0 @min-[52rem]:col-start-auto">
          {expandable ? (
            <button
              type="button"
              aria-expanded={open}
              aria-controls={open ? variantsId : undefined}
              onClick={onToggle}
              className="flex min-h-11 w-full min-w-0 items-center gap-1 text-left text-base font-medium text-ink"
            >
              <span className={wrap}>{row.name}</span>
              {open ? <ChevronDown size={18} className="shrink-0 text-ink-muted" aria-hidden /> : <ChevronRight size={18} className="shrink-0 text-ink-muted" aria-hidden />}
            </button>
          ) : (
            <p className={`text-base font-medium text-ink ${wrap}`}>{row.name}</p>
          )}
        </div>
        <div className="col-start-2 flex min-w-0 flex-wrap items-baseline gap-x-2.5 text-[14px] @min-[52rem]:contents">
          <p className={`text-ink-muted @min-[52rem]:text-[15px] ${wrap}`}>
            {row.categoryName ?? "No category"}
            {row.expiry === "expiring" && <span className={`${tag} ml-2 bg-warn-bg text-warn`}>Expiring</span>}
            {row.expiry === "expired" && <span className={`${tag} ml-2 bg-danger-bg text-danger`}>Expired</span>}
          </p>
          {/* What is for own use has no selling price: its unit stands there. */}
          {row.ownUse ? (
            <p className={`text-ink-muted @min-[52rem]:text-right @min-[52rem]:text-[15px] ${wrap}`}>
              <span className="sr-only">Unit: </span>
              {row.unitName}
            </p>
          ) : (
            <p className="num min-w-0 text-ink [overflow-wrap:break-word] @min-[52rem]:text-right @min-[52rem]:text-base">
              <span className="sr-only">Price: </span>
              <span className="font-semibold">{expandable ? priceRange(prices, currency) : moneyText(prices[0], currency)}</span>
              <wbr />
              <span className="text-ink-muted">/{row.unitName}</span>
            </p>
          )}
        </div>
        <div className="col-start-3 row-span-2 row-start-1 flex max-w-[32vw] min-w-0 flex-col items-end gap-0.5 text-right @min-[52rem]:col-start-auto @min-[52rem]:row-span-1 @min-[52rem]:row-start-auto @min-[52rem]:max-w-none @min-[52rem]:flex-row @min-[52rem]:flex-wrap @min-[52rem]:items-center @min-[52rem]:justify-end @min-[52rem]:gap-x-2">
          <p className={`num text-[17px] font-semibold text-ink ${wrap}`}>
            <span className="sr-only">In stock: </span>
            {row.countsStock ? stockText(total, row.unitName, row.pieceUnitName) : "Not counted"}
          </p>
          {row.countsStock && (
            <p className="min-w-0">
              <span className="sr-only">Status: </span>
              {statusSummary(row)} <ShortMark short={short} />
            </p>
          )}
        </div>
        <div className="hidden justify-end @min-[52rem]:flex">
          {onStockIn && (
            <button
              type="button"
              aria-label={`${quick} ${row.name}`}
              onClick={(event) => onStockIn(event.currentTarget)}
              className="min-h-11 whitespace-nowrap rounded-full px-2 text-[15px] font-medium text-primary-ink"
            >
              {quick}
            </button>
          )}
        </div>
        <div className="col-start-4 row-span-2 row-start-1 flex justify-end @min-[52rem]:col-start-auto @min-[52rem]:row-span-1 @min-[52rem]:row-start-auto">{menu}</div>
      </div>

      {expandable && open && (
        <ul id={variantsId} className="mt-2 ml-14 max-w-2xl cursor-auto divide-y divide-line-soft">
          {row.variants.map((v) => (
            <li
              key={v.id}
              data-scanned={scanned && v.barcode === scanned ? "true" : undefined}
              className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-xl px-3 py-2.5 data-scanned:ring-2 data-scanned:ring-inset data-scanned:ring-primary-ink"
            >
              <span className={`text-[15px] font-medium text-ink ${wrap}`}>{v.optionValues.join(" / ")}</span>
              <span className={`num text-[14px] text-ink-muted ${wrap}`}>
                {[row.ownUse ? null : moneyText(v.price, currency), v.barcode || null].filter(Boolean).join(" · ")}
              </span>
              {row.countsStock && <span className="num text-[15px] font-semibold text-ink">{stockText(v.stock, row.unitName, row.pieceUnitName)}</span>}
              <StatusChip status={v.status} />
              <ShortMark short={shortText(v.short, row.unitName, row.pieceUnitName)} />
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}
