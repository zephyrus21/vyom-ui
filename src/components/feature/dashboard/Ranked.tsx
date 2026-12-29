import { Dot, partColor } from "@/components/ui/charts.tsx";
import { money } from "@/lib/receipt-text.ts";
import { isZero, paiseOf } from "./words.ts";

export type Sold = { key: string; label: string; qty?: string; sales: string; profit?: string | null; unknownSales?: string };

/** Names with what they sold, the profit beside it for those who may see it, and a line as long as the sales. `dots`: how many of them are in the ring beside it, and take its colours. */
export function Ranked({ rows, currency, dots = 0, plain = false }: { rows: Sold[]; currency: string; dots?: number; plain?: boolean }) {
  if (rows.length === 0) return <p className="text-[15px] font-medium text-ink">Nothing was sold in this period.</p>;
  const size = (amount: string) => (amount.startsWith("-") ? 0n : paiseOf(amount));
  const most = rows.reduce((m, r) => (size(r.sales) > m ? size(r.sales) : m), 0n);
  return (
    <ul className={plain ? "divide-y divide-line-soft" : "space-y-3"}>
      {rows.map((r, i) => {
        const profit = r.profit === undefined ? null : r.profit === null ? "Profit not known" : `Profit ${money(r.profit, currency)}${r.unknownSales && !isZero(r.unknownSales) ? `, leaving out ${money(r.unknownSales, currency)} with no known cost` : ""}`;
        return (
          <li key={r.key} className={plain ? "py-2.5 first:pt-0" : undefined}>
            <div className="flex flex-wrap items-baseline justify-between gap-x-3">
              <span className={`min-w-0 flex-1 basis-40 text-[15px] font-medium text-ink [overflow-wrap:anywhere]`}>
                {i < dots && <><Dot i={i} /> </>}
                {r.label}
                {r.qty && !plain && <span className="num text-sm font-normal text-ink-muted">{` × ${r.qty}`}</span>}
              </span>
              <span className="num ml-auto text-base font-bold text-ink">{money(r.sales, currency)}</span>
            </div>
            {!plain && (
              <span aria-hidden className="mt-1 block h-1.5">
                <span className="block h-full rounded-r-[4px] bg-primary-ink" style={{ ...(i < dots && { background: partColor(i) }), width: `${most === 0n ? 0 : Number((size(r.sales) * 100n) / most)}%` }} />
              </span>
            )}
            {/* Plain rows say the quantity and the profit on one line, and only when there is something to say. */}
            {plain ? (
              (r.qty || profit) && <p className="text-sm text-ink-muted [overflow-wrap:anywhere]">{[r.qty, r.qty && profit ? profit.charAt(0).toLowerCase() + profit.slice(1) : profit].filter(Boolean).join(", ")}</p>
            ) : (
              profit && <p className="mt-1 text-sm text-ink-muted [overflow-wrap:anywhere]">{profit}</p>
            )}
          </li>
        );
      })}
    </ul>
  );
}
