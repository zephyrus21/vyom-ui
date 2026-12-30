"use client";

// The charts, drawn with Recharts in the look of BoardUI's free chart cards (boardui.com, MIT). Amounts become numbers
// only to be drawn: every amount that is read is the API's own text.
import { useId, type ReactNode } from "react";
import { Area, Bar, BarChart, CartesianGrid, Cell, ComposedChart, Line, Pie, PieChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { money } from "@/lib/receipt-text.ts";

const MAIN = "var(--color-primary-ink)";
const REST = "var(--color-chart-rest)";
/** Told apart also by colour-blind readers, in this order. The sixth is for all the rest. */
const COLORS = ["var(--color-chart-1)", "var(--color-chart-2)", "var(--color-chart-3)", "var(--color-chart-4)", "var(--color-chart-5)"];
export const partColor = (i: number) => COLORS[i] ?? REST;

const tick = { fontSize: 12.5, fill: "var(--color-ink-muted)" };
// On a coloured band (dark) the ink is the colour around it.
const onDark = { ...tick, fill: "currentColor" };
const cursor = { fill: "var(--color-ink)", opacity: 0.05 };

/** "₹1.5L", for an axis. */
export function axisText(n: number, currency: string): string {
  const size = Math.abs(n);
  const [by, unit] = size >= 1e7 ? [1e7, "Cr"] : size >= 1e5 ? [1e5, "L"] : size >= 1e3 ? [1e3, "k"] : [1, ""];
  return `${n < 0 ? "−" : ""}${currency}${+(size / by).toFixed(1)}${unit}`;
}

function Box({ height, children }: { height: number; children: ReactNode }) {
  return (
    // The size to start with: the real one is known only on the page.
    <ResponsiveContainer width="100%" height={height} initialDimension={{ width: 600, height }}>
      {children}
    </ResponsiveContainer>
  );
}

type Said = { name: string; lines: [label: string, text: string][] };
/** What the pointer, a tap or the arrow keys point at. */
function Says({ active, payload }: { active?: boolean; payload?: readonly { payload?: unknown }[] }) {
  const said = active ? (payload?.[0]?.payload as { said?: Said } | undefined)?.said : undefined;
  return (
    <div role="status">
      {said && (
        <div className="max-w-60 rounded-xl bg-panel px-3 py-2 text-[13px] shadow-card ring-1 ring-line">
          <p className="font-medium text-ink-muted">{said.name}</p>
          {said.lines.map(([label, text]) => (
            <p key={label} className="flex justify-between gap-4 text-ink">
              {label}
              <span className="num font-semibold">{text}</span>
            </p>
          ))}
        </div>
      )}
    </div>
  );
}

/** The same figures as text, a press away. Left out where the page has them in a table. */
function Values({ data, dark = false, unseen = false }: { data: { key: string; said: Said }[]; dark?: boolean; unseen?: boolean }) {
  const muted = dark ? "text-current" : "text-ink-muted";
  const ink = dark ? "text-current" : "text-ink";
  const table = (
    <table className="mt-1 w-full">
      <thead>
        <tr className={muted}>
          <td />
          {data[0]?.said.lines.map(([what]) => (
            <th key={what} scope="col" className="py-1 pl-3 text-right font-normal">{what}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {data.map(({ key, said }) => (
          <tr key={key} className="border-t border-line-soft">
            <th scope="row" className={`py-1.5 text-left font-normal ${muted}`}>{said.name}</th>
            {said.lines.map(([what, text]) => (
              <td key={what} className={`num py-1.5 pl-3 text-right font-semibold ${ink}`}>{text}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
  // For screen readers only, where the chart is to be read by its bars and what they say when pointed at.
  if (unseen) return <div className="sr-only">{table}</div>;
  return (
    <details className="mt-2 text-sm">
      <summary className={`w-fit cursor-pointer py-1 ${muted}`}>Show the figures</summary>
      {table}
    </details>
  );
}

function Legend({ items, dark = false }: { items: { name: string; color: string; dashed?: boolean }[]; dark?: boolean }) {
  return (
    <ul className={`mb-2 flex flex-wrap gap-x-4 gap-y-1 text-[13px] ${dark ? "text-current" : "text-ink-muted"}`}>
      {items.map((i) => (
        <li key={i.name} className="flex items-center gap-1.5">
          <span aria-hidden className={`w-4 ${i.dashed ? "border-t-2 border-dashed" : "h-2 rounded-full"}`} style={i.dashed ? { borderColor: i.color } : { background: i.color }} />
          {i.name}
        </li>
      ))}
    </ul>
  );
}

export type Point = { key: string; short: string; name: string; value: string; before?: string | null };

/** Amounts over time, with those of the period before as a dashed line, if there were any. `table`: the page has one. */
export function Trend({ label, points, currency, what, before, table = false }: { label: string; points: Point[]; currency: string; what: string; before?: string; table?: boolean }) {
  const fade = useId();
  const compared = before !== undefined && points.some((p) => p.before && /[1-9]/.test(p.before));
  const data = points.map((p) => ({
    key: p.key,
    short: p.short,
    value: Number(p.value),
    before: compared && p.before != null ? Number(p.before) : null,
    said: { name: p.name, lines: [[what, money(p.value, currency)], ...(compared && p.before != null ? [[before, money(p.before, currency)]] : [])] } as Said,
  }));
  return (
    <div role="group" aria-label={label}>
      {compared && <Legend items={[{ name: what, color: MAIN }, { name: before, color: "var(--color-ink-light)", dashed: true }]} />}
      <Box height={220}>
        <ComposedChart title={label} data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
          <defs>
            <linearGradient id={fade} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={MAIN} stopOpacity={0.28} />
              <stop offset="100%" stopColor={MAIN} stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid vertical={false} stroke="var(--color-line-soft)" />
          <XAxis dataKey="short" tick={tick} tickLine={false} axisLine={false} tickMargin={8} minTickGap={24} interval="preserveStartEnd" />
          <YAxis width={52} tick={tick} tickLine={false} axisLine={false} tickCount={4} tickFormatter={(n: number) => axisText(n, currency)} />
          <Tooltip content={<Says />} cursor={{ stroke: "var(--color-ink-light)", strokeDasharray: "4 4" }} />
          {compared && <Line type="monotone" dataKey="before" stroke="var(--color-ink-light)" strokeWidth={2} strokeDasharray="5 5" dot={false} activeDot={false} />}
          <Area type="monotone" dataKey="value" stroke={MAIN} strokeWidth={2.5} fill={`url(#${fade})`} activeDot={{ r: 5, stroke: "var(--color-panel)", strokeWidth: 2 }} />
        </ComposedChart>
      </Box>
      {!table && <Values data={data} />}
    </div>
  );
}

/** Columns side by side: one amount of each series for each name along the foot. */
export function Columns({ label, items, series, currency, compare, full, labels = false, bare = false, colors: palette, height = 200, dark = false, table = false }: {
  label: string;
  items: { key: string; short: string; name: string; values: string[]; before?: string | null }[];
  series: string[];
  currency: string;
  /** The figures before: in the tooltip and the table, never drawn. */
  compare?: string;
  /** The one column in full colour; the others are faded. */
  full?: string;
  /** Each column's amount above it: for one series. */
  labels?: boolean;
  colors?: string[];
  height?: number;
  dark?: boolean;
  table?: boolean;
  /** Wide and a week: broad bars, no axis or grid, each amount in full where it fits its bar (else short). */
  bare?: boolean;
}) {
  const colors = palette ?? (series.length === 1 ? [bare ? "var(--color-primary)" : MAIN] : COLORS);
  const data = items.map((i) => ({
    key: i.key,
    short: i.short,
    values: i.values.map(Number),
    said: { name: i.name, lines: [...i.values.map((v, n) => [series[n]!, money(v, currency)]), ...(compare && i.before != null ? [[compare, money(i.before, currency)]] : [])] } as Said,
  }));
  const ink = dark ? "currentColor" : "var(--color-ink)";
  return (
    <div role="group" aria-label={label}>
      {series.length > 1 && <Legend dark={dark} items={series.map((name, n) => ({ name, color: colors[n]! }))} />}
      <Box height={height}>
        <BarChart title={label} data={data} margin={{ top: labels ? 18 : 8, right: 8, bottom: 0, left: 0 }} barGap={2} barCategoryGap={bare ? "8%" : "24%"}>
          {!bare && <CartesianGrid vertical={false} stroke={dark ? "currentColor" : "var(--color-line-soft)"} strokeOpacity={dark ? 0.25 : 1} />}
          <XAxis dataKey="short" tick={dark ? onDark : tick} tickLine={false} axisLine={false} tickMargin={8} minTickGap={6} interval="preserveStartEnd" />
          {bare ? <YAxis hide /> : <YAxis width={52} tick={dark ? onDark : tick} tickLine={false} axisLine={false} tickCount={4} tickFormatter={(n: number) => axisText(n, currency)} />}
          <Tooltip content={<Says />} cursor={cursor} />
          {series.map((name, n) => (
            <Bar
              key={name}
              dataKey={(d: { values: number[] }) => d.values[n]!}
              name={name}
              fill={colors[n]}
              maxBarSize={bare ? 74 : 24}
              radius={bare ? 9 : [4, 4, 0, 0]}
              label={labels ? ({ x, y, width, height, index }: { x?: number | string; y?: number | string; width?: number | string; height?: number | string; index?: number }) => {
                // A short form, so that the amounts of a week do not touch on a phone; the full ones are in the tooltip. A day below zero
                // hangs from the zero line (its height is negative): its amount stands above that line, clear of the dates.
                const value = data[index ?? 0]?.values[0] ?? 0;
                // Bare: only over the one in full colour, if there is one.
                if (bare && full !== undefined && data[index ?? 0]?.key !== full) return <g />;
                // Bare: the full amount in semibold where its bar is wide enough for it, else the short form.
                const whole = money(String(value), currency);
                const text = bare && whole.length * 8.5 <= Number(width) * (full === undefined ? 1 : 1.6) ? whole : axisText(value, currency);
                return <text x={Number(x) + Number(width) / 2} y={Number(y) + Math.min(0, Number(height)) - 6} textAnchor="middle" fontSize={bare ? 14 : 12} fontWeight={bare ? 600 : 400} fill={ink}>{text}</text>;
              } : false}
            >
              {full !== undefined && data.map((d) => <Cell key={d.key} fill={d.key === full ? colors[n] : `color-mix(in oklab, ${colors[n]} 26%, white)`} />)}
            </Bar>
          ))}
        </BarChart>
      </Box>
      {!table && <Values data={data} dark={dark} unseen={bare} />}
    </div>
  );
}

/** From a first amount to what is left of it: each bar begins where the one before ended. The page has the figures too. */
export function Steps({ label, first, steps, last, currency }: { label: string; first: [name: string, amount: string]; steps: [name: string, amount: string][]; last: [name: string, amount: string]; currency: string }) {
  const bar = ([name, amount]: [string, string], from: number, color: string) => {
    const to = from + Number(amount);
    return { name, to, span: [Math.min(from, to), Math.max(from, to)], color, said: { name, lines: [["", money(amount, currency)]] } as Said };
  };
  const data = [bar(first, 0, MAIN)];
  for (const step of steps) if (/[1-9]/.test(step[1])) data.push(bar(step, data.at(-1)!.to, step[1].startsWith("-") ? COLORS[1]! : COLORS[2]!));
  data.push(bar(last, 0, MAIN));
  return (
    <div role="group" aria-label={label}>
      <Box height={data.length * 32 + 28}>
        <BarChart accessibilityLayer={false} data={data} layout="vertical" margin={{ top: 0, right: 12, bottom: 0, left: 0 }} barCategoryGap="28%">
          <CartesianGrid horizontal={false} stroke="var(--color-line-soft)" />
          <XAxis type="number" tick={tick} tickLine={false} axisLine={false} tickCount={4} tickFormatter={(n: number) => axisText(n, currency)} />
          <YAxis type="category" dataKey="name" width={132} tick={tick} tickLine={false} axisLine={false} interval={0} />
          <ReferenceLine x={0} stroke="var(--color-line)" />
          <Tooltip content={<Says />} cursor={cursor} />
          <Bar dataKey="span" maxBarSize={20} radius={3}>
            {data.map((d) => (
              <Cell key={d.name} fill={d.color} />
            ))}
          </Bar>
        </BarChart>
      </Box>
    </div>
  );
}

export type Part = { key: string; name: string; size: number; text: string };

/** Whether a ring can show them: a part below zero has no share, and one part is no split. */
export const canSplit = (parts: { size: number }[]) => parts.every((p) => p.size >= 0) && parts.filter((p) => p.size > 0).length > 1;

/** The parts of a whole: the first five in colours of their own, all others as one. */
export function Ring({ label, parts, children }: { label: string; parts: Part[]; children?: ReactNode }) {
  const others = parts.slice(COLORS.length);
  const data = [
    ...parts.slice(0, COLORS.length).map((p, i) => ({ ...p, color: partColor(i), said: { name: p.name, lines: [["", p.text]] } as Said })),
    ...(others.length > 0 ? [{ key: "others", name: "Others", size: others.reduce((n, p) => n + p.size, 0), color: REST, said: { name: `${others.length} others`, lines: [] } as Said }] : []),
  ].filter((p) => p.size > 0);
  return (
    <div role="group" aria-label={label} className="relative mx-auto w-44 shrink-0">
      <Box height={176}>
        <PieChart accessibilityLayer={false}>
          <Tooltip content={<Says />} wrapperStyle={{ zIndex: 1 }} />
          <Pie data={data} dataKey="size" nameKey="name" innerRadius="66%" outerRadius="98%" startAngle={90} endAngle={-270} stroke="var(--color-panel)" strokeWidth={2}>
            {data.map((p) => (
              <Cell key={p.key} fill={p.color} />
            ))}
          </Pie>
        </PieChart>
      </Box>
      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-9 text-center">{children}</div>
    </div>
  );
}

const PERCENT = new Intl.NumberFormat("en-IN", { style: "percent", maximumFractionDigits: 1 });

/** The figures of a ring's parts, each with its colour, and its share. */
export function PartList({ parts, share = false }: { parts: Part[]; share?: boolean }) {
  const all = parts.reduce((n, p) => n + p.size, 0);
  return (
    <dl className="min-w-0 flex-1 basis-56">
      {parts.map((p, i) => (
        <div key={p.key} className="flex items-baseline justify-between gap-3 py-1.5 text-[15px]">
          <dt className="flex min-w-0 items-baseline gap-2 text-ink-muted [overflow-wrap:anywhere]">
            <Dot i={i} />
            {p.name}
          </dt>
          <dd className="num text-right font-semibold text-ink">
            {p.text}
            {share && all > 0 && p.size >= 0 && <span className="ml-2 inline-block min-w-12 font-normal text-ink-muted">{PERCENT.format(p.size / all)}</span>}
          </dd>
        </div>
      ))}
    </dl>
  );
}

export const Dot = ({ i }: { i: number }) => <span aria-hidden data-dot className="inline-block h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: partColor(i) }} />;
