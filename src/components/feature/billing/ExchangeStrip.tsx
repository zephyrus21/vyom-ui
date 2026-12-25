"use client";

import { useState } from "react";
import { primaryButton, secondaryButton } from "@/components/feature/settings/Field.tsx";
import { money } from "@/lib/payment.ts";
import { figuresOf } from "@/lib/return-form.ts";
import type { Exchange } from "@/lib/cart.ts";
import { parseQty } from "@/shared/decimal.ts";

const wrap = "[overflow-wrap:anywhere]";

export type Back = { lineNo: number; name: string };

// What is being exchanged, over the screen: what came back, another option of each, and the way out.
export function ExchangeStrip({
  exchange,
  currency,
  locked,
  started,
  onOption,
  onLeave,
}: {
  exchange: Exchange;
  currency: string;
  // The exchange was sent and has no answer: it can't be changed or left.
  locked: boolean;
  // Something is on the new bill, so leaving asks first.
  started: boolean;
  onOption: (lineNo: number) => void;
  onLeave: () => void;
}) {
  const [asking, setAsking] = useState(false);
  const { state, back } = exchange;
  const { figures } = figuresOf(
    state,
    back.map((b) => ({ lineNo: b.lineNo, qty: parseQty(b.qty) })),
  );
  return (
    <section aria-label="Exchange" className="space-y-2 rounded-xl border border-primary-ink bg-surface px-3.5 py-2.5 text-ink">
      <p className={`text-[15px] font-semibold ${wrap}`}>{`Exchange: ${money(figures.value, currency)} from ${state.number}`}</p>
      {exchange.heldFirst && <p className="text-[13px] font-medium">The bill you were making was held.</p>}
      <ul className="max-h-40 divide-y divide-line-soft overflow-y-auto">
        {back.map((b) => {
          const line = state.lines.find((l) => l.lineNo === b.lineNo)!;
          return (
            <li key={b.lineNo} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-1">
              <p className={`min-w-0 flex-1 text-[14px] ${wrap}`}>
                {`${line.name}, ${b.qty} ${line.unitName} back`}
                {line.swapPrice === null && <span className="block text-[13px] text-ink-muted">{"Whatever goes out is at today's price."}</span>}
              </p>
              {!locked && (
                <button type="button" aria-label={`Other option of ${line.name}`} onClick={() => onOption(b.lineNo)} className={secondaryButton}>
                  Other option
                </button>
              )}
            </li>
          );
        })}
      </ul>
      {!locked &&
        (asking ? (
          <div className="space-y-2">
            <p role="alert" className="text-[14px] font-medium">
              Leave the exchange? What is on this new bill is thrown away. Nothing has been saved.
            </p>
            <div className="flex flex-wrap gap-2.5">
              <button type="button" autoFocus onClick={() => setAsking(false)} className={`${secondaryButton} flex-1`}>
                Stay
              </button>
              <button type="button" onClick={onLeave} className={`${primaryButton} flex-1`}>
                Yes, leave
              </button>
            </div>
          </div>
        ) : (
          <button type="button" onClick={() => (started ? setAsking(true) : onLeave())} className="min-h-11 text-[14px] font-medium text-primary-ink underline">
            Leave exchange
          </button>
        ))}
    </section>
  );
}
