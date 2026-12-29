import { canSplit, Columns, PartList, Ring, Trend } from "@/components/ui/charts.tsx";
import { Ranked } from "@/components/feature/dashboard/Ranked.tsx";
import { fullDay, shortDay } from "@/components/feature/dashboard/words.ts";
import type { Cell, ReportAnswer } from "@/shared/report-schemas.ts";
import { cellText } from "./cells.ts";

type Table = ReportAnswer["tables"][number];
const TOP = 10;
/** The row of what bills were rounded by: no product and no category. */
const ROUNDING = "Round-off";
/** The reports whose rows are ranked: the column with the name, and the amount to rank by. */
const RANKED: Record<string, [name: string, amount: string]> = {
  "sales-product": ["product", "sales"],
  "sales-staff": ["staff", "sales"],
  "money-expenses": ["category", "amount"],
  "customers-spending": ["customer", "spent"],
};
/** Those that split a whole. */
const SPLIT: Record<string, [name: string, amount: string]> = { "sales-payment": ["way", "amount"], "sales-category": ["category", "sales"] };

/** A chart over a report's table, where one says more than the rows do. The table stays, and is what gets printed. */
export function ReportChart({ answer, table, currency }: { answer: ReportAnswer; table: Table; currency: string }) {
  const at = (key: string) => table.columns.findIndex((c) => c.key === key);
  const text = (row: Cell[], key: string) => String(row[at(key)] ?? "");
  const has = (pair: [string, string] | undefined): pair is [string, string] => pair !== undefined && pair.every((key) => at(key) >= 0);
  const { rows, total, more, name } = table;
  const { key, from, to } = answer;

  if (key === "sales-day" && from && to && from !== to && rows.length > 0 && more === 0) {
    // The report leaves out days without a sale; a line through them would hide them.
    const sales = new Map(rows.map((r) => [text(r, "day"), text(r, "sales")]));
    const points = [];
    for (let time = Date.parse(from); time <= Date.parse(to); time += 86_400_000) {
      const day = new Date(time).toISOString().slice(0, 10);
      points.push({ key: day, short: shortDay(day), name: fullDay(day), value: sales.get(day) ?? "0.00" });
    }
    return <Trend table label="Sales by day" what="Sales" points={points} currency={currency} />;
  }
  if (key === "money-flow" && rows.length > 0) {
    return (
      <Columns
        table
        label={`${name}: money in and out by month`}
        series={["Money in", "Money out"]}
        currency={currency}
        items={rows.map((r) => ({ key: text(r, "month"), short: text(r, "month"), name: text(r, "month"), values: [text(r, "in"), text(r, "out")] }))}
      />
    );
  }
  if (key === "customers-udhaar" && total && rows.length > 0) {
    const ages = table.columns.filter((c) => ["d30", "d60", "d90", "older"].includes(c.key));
    return <Columns table label="Udhaar by age" series={["Owed"]} currency={currency} items={ages.map((c) => ({ key: c.key, short: c.label.replace(" days", ""), name: c.label, values: [text(total, c.key)] }))} />;
  }
  const split = SPLIT[key];
  if (has(split) && more === 0) {
    const parts = rows.filter((r) => text(r, split[0]) !== ROUNDING).map((r, i) => ({ key: String(i), name: text(r, split[0]), size: Number(text(r, split[1])), text: cellText(text(r, split[1]), "money", currency) }));
    if (!canSplit(parts)) return null;
    return (
      <div className="flex max-w-2xl flex-wrap items-center gap-x-8 gap-y-3 pb-2">
        <Ring label={name} parts={parts} />
        <PartList parts={parts} share />
      </div>
    );
  }
  const ranked = RANKED[key];
  if (has(ranked) && rows.length > 1) {
    const named = rows.filter((r) => text(r, ranked[0]) !== ROUNDING);
    const top = named
      .map((r, i) => ({ key: String(i), label: text(r, ranked[0]), sales: text(r, ranked[1]) }))
      .sort((a, b) => Number(b.sales) - Number(a.sales))
      .slice(0, TOP);
    return (
      <div className="max-w-2xl space-y-2 pb-2">
        {named.length > TOP && <p className="text-sm text-ink-muted">The first {TOP}</p>}
        <Ranked rows={top} currency={currency} />
      </div>
    );
  }
  return null;
}
