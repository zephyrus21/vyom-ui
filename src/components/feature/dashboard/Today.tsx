"use client";

// Phones only: the day on the frame, above the sheet, as concept A draws it. What was sold today against the same weekday
// a week before, by now, and the hours of both. Its colours are the frame's own text colour: a shop's colour may be light.
import { Loader2 } from "lucide-react";
import { useRef } from "react";
import { secondaryButton } from "@/components/feature/settings/Field.tsx";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { Columns } from "@/components/ui/charts.tsx";
import { money } from "@/lib/receipt-text.ts";
import { formatSignedMoney } from "@/shared/decimal.ts";
import { useCard, type Asked } from "./useCard.ts";
import { fullDay, hourText, paiseOf, weekday } from "./words.ts";

const FADED = "color-mix(in srgb, currentColor 50%, transparent)";

export function Today({ asked }: { asked: Asked }) {
  const { me } = useSession();
  const answer = useCard("today", asked);
  const section = useRef<HTMLElement>(null);
  const { data, error, stale, missing, retry } = answer;
  // An API without today has no band at all.
  if (missing) return null;
  const currency = me.shop.currency;
  const day = asked.period.from;
  const lastDay = `last ${weekday(day)}`;
  // Nothing sold last week that day: no comparison is claimed, and no second bar is drawn.
  const diff = data && data.before !== null ? paiseOf(data.sales) - paiseOf(data.before) : null;
  return (
    <section
      ref={section}
      data-card="today"
      tabIndex={-1}
      aria-label="Sold today"
      aria-busy={stale}
      // The focus ring is the frame's own ink: primary-ink would not show on the band.
      className="bg-primary px-[18px] pt-1 pb-5 text-on-primary lg:hidden [&_:focus-visible]:outline-on-primary"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <h2 className="text-[17px] font-semibold">Sold today</h2>
        <p className="text-sm">{fullDay(day)}</p>
      </div>
      {error !== null ? (
        <div className="mt-3 space-y-2">
          <p role="alert" className="text-sm font-medium [overflow-wrap:anywhere]">{`This could not be loaded. ${error}`}</p>
          <button
            type="button"
            onClick={() => {
              section.current?.focus({ preventScroll: true }); // the button goes while it loads
              retry();
            }}
            className={secondaryButton}
          >
            Try again
          </button>
        </div>
      ) : data === null ? (
        <Loader2 size={20} className="mt-3 animate-spin" role="img" aria-label="Loading Sold today" />
      ) : (
        <div className={stale ? "opacity-60" : ""}>
          <div className="mt-3 flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
            <p className="num text-[clamp(2.25rem,13vw,3.875rem)] leading-none font-bold [overflow-wrap:anywhere]">{money(data.sales, currency)}</p>
            {diff !== null && (
              <p className="text-right text-[15px] leading-snug">
                {diff === 0n ? (
                  `Same as ${lastDay} by now`
                ) : (
                  <>
                    <span className="block font-semibold">{`${money(formatSignedMoney(diff < 0n ? -diff : diff), currency)} ${diff > 0n ? "more" : "less"}`}</span>
                    {`than ${lastDay} by now`}
                  </>
                )}
              </p>
            )}
          </div>
          {data.hours.length > 0 && (
            <div className="mt-4">
              <Columns
                label={`Sales by hour, today beside ${lastDay}`}
                currency={currency}
                series={data.before === null ? ["Today"] : ["Today", `Last ${weekday(day)}`]}
                colors={data.before === null ? ["currentColor"] : ["currentColor", FADED]}
                height={120}
                dark
                items={data.hours.map((h) => ({ key: String(h.hour), short: String(h.hour % 12 || 12), name: hourText(h.hour), values: data.before === null ? [h.sales] : [h.sales, h.before] }))}
              />
            </div>
          )}
        </div>
      )}
    </section>
  );
}
