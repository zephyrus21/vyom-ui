import { Dot, partColor } from "@/components/ui/charts.tsx";
import { money } from "@/lib/receipt-text.ts";
import { isZero, paiseOf } from "./words.ts";

export type Sold = { key: string; label: string; qty?: string; sales: string; profit?: string | null; unknownSales?: string };

/** Names with what they sold, the profit beside it for those who may see it, and a line as long as the sales. `dots`: how many of them are in the ring beside it, and take its colours. */
export function Ranked({ rows, currency, dots = 0 }: { rows: Sold[]; currency: string; dots?: number }) {
  if (rows.length === 0) return <p className="text-[15px] font-medium text-ink">Nothing was sold in this period.</p>;
  const size = (amount: string) => (amount.startsWith("-") ? 0n : paiseOf(amount));
  const most = rows.reduce((m, r) => (size(r.sales) > m ? size(r.sales) : m), 0n);
  return (
    <ul className="space-y-3">
      {rows.map((r, i) => (
        <li key={r.key}>
          <div className="flex flex-wrap items-baseline justify-between gap-x-3">
            <span className="min-w-0 flex-1 basis-40 text-[15px] font-medium text-ink [overflow-wrap:anywhere]">
              {i < dots && <><Dot i={i} /> </>}
              {r.label}
              {r.qty && <span className="num text-sm font-normal text-ink-muted">{` × ${r.qty}`}</span>}
            </span>
            <span className="num ml-auto text-base font-bold text-ink">{money(r.sales, currency)}</span>
          </div>
          <span aria-hidden className="mt-1 block h-1.5">
            <span className="block h-full rounded-r-[4px] bg-primary-ink" style={{ ...(i < dots && { background: partColor(i) }), width: `${most === 0n ? 0 : Number((size(r.sales) * 100n) / most)}%` }} />
          </span>
          {r.profit !== undefined && (
            <p className="mt-1 text-sm text-ink-muted [overflow-wrap:anywhere]">
              {r.profit === null
                ? "Profit not known"
                : `Profit ${money(r.profit, currency)}${r.unknownSales && !isZero(r.unknownSales) ? `, leaving out ${money(r.unknownSales, currency)} with no known cost` : ""}`}
            </p>
          )}
        </li>
      ))}
    </ul>
  );
}
