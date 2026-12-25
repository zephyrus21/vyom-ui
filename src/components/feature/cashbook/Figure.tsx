/** A label and its value on one line of today's card; a long value goes under its label, never cut. */
export function Figure({ label, value, strong = false, tone = "text-ink" }: { label: string; value: string; strong?: boolean; tone?: string }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-3 py-1">
      <dt className="text-sm text-ink-muted">{label}</dt>
      <dd className={`num ml-auto text-right font-bold ${strong ? "text-2xl" : "text-base"} ${tone}`}>{value}</dd>
    </div>
  );
}
