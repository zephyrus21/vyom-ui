"use client";

import { useState } from "react";
import { money } from "@/lib/receipt-text.ts";
import { parseMoney } from "@/shared/decimal.ts";

/** `short` stands under the chart, `name` in words for one bar. */
export type Bar = { key: string; short: string; name: string; value: string };

// Only the heights are worked out here; a bar at or below zero has none.
const paise = (amount: string) => (amount.startsWith("-") ? 0n : parseMoney(amount));

/** One series of amounts over time, in the look of the Bills page's week. A press or the pointer names a bar. */
export function Bars({ label, items, currency }: { label: string; items: Bar[]; currency: string }) {
  const [at, setAt] = useState<string | null>(null);
  const top = items.reduce<Bar | undefined>((best, item) => (best && paise(best.value) >= paise(item.value) ? best : item), undefined);
  const most = top ? paise(top.value) : 0n;
  const pointed = items.find((item) => item.key === at);
  const says = (item: Bar) => `${item.name}: ${money(item.value, currency)}`;
  return (
    <div>
      <p aria-live="polite" className="num mb-3 text-sm font-medium text-ink [overflow-wrap:anywhere]">
        {pointed ? says(pointed) : most === 0n ? "Press a bar for its amount." : `Highest: ${money(top!.value, currency)}, ${top!.name}`}
      </p>
      <div role="group" aria-label={label} onPointerLeave={() => setAt(null)} className="flex h-40 items-stretch border-b border-line">
        {items.map((item) => (
          <button
            key={item.key}
            type="button"
            aria-label={`${item.name}, ${money(item.value, currency)}`}
            aria-pressed={at === item.key}
            onClick={() => setAt(item.key)}
            onFocus={() => setAt(item.key)}
            onPointerEnter={() => setAt(item.key)}
            className="group flex min-w-0 flex-1 items-end justify-center px-px -outline-offset-2"
          >
            <span
              data-bar
              style={{ height: `${most === 0n ? 0 : Number((paise(item.value) * 100n) / most)}%` }}
              className="w-full max-w-9 rounded-t-[4px] bg-primary-ink opacity-75 group-hover:opacity-100 group-aria-pressed:opacity-100"
            />
          </button>
        ))}
      </div>
      <div aria-hidden className="mt-1.5 flex justify-between gap-2 text-[13px] text-ink-muted">
        <span>{items[0]?.short}</span>
        {items.length > 1 && <span>{items[items.length - 1]!.short}</span>}
      </div>
    </div>
  );
}
