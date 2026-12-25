"use client";

import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import type { z } from "zod";
import { secondaryButton } from "@/components/feature/settings/Field.tsx";
import { api, messageOf } from "@/lib/api.ts";
import { money } from "@/lib/receipt-text.ts";
import type { weekSummaryResponse } from "@/shared/billing-schemas.ts";
import { parseMoney } from "@/shared/decimal.ts";

type Days = z.infer<typeof weekSummaryResponse>["days"];

// The seven days to `end`, read again when `version` grows. What was read stays in view meanwhile.
export function useWeek(end: string | null, version: number) {
  const [attempt, setAttempt] = useState(0);
  const [days, setDays] = useState<Days | null>(null);
  const [failed, setFailed] = useState<{ key: string; message: string } | null>(null);
  const key = `${end} ${version} ${attempt}`;
  useEffect(() => {
    if (end === null) return;
    let newest = true;
    api<z.infer<typeof weekSummaryResponse>>("GET", `/bills/week?date=${end}`).then(
      (read) => {
        if (!newest) return;
        setDays(read.days);
        setFailed(null);
      },
      (failure: unknown) => newest && setFailed({ key, message: messageOf(failure) }),
    );
    return () => {
      newest = false;
    };
  }, [end, key]);
  return { days, error: failed?.key === key ? failed.message : null, retry: () => setAttempt((n) => n + 1) };
}

const format = (date: string, options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-GB", { ...options, timeZone: "UTC" }).format(new Date(`${date}T00:00:00Z`));
const fullDay = (date: string) => `${format(date, { weekday: "long" })} ${format(date, { day: "numeric", month: "long" })}`;
// Only the heights are worked out here; a day at or below zero has none.
const paise = (amount: string) => (amount.startsWith("-") ? 0n : parseMoney(amount));

export function WeekBars({ week, today, chosen, currency, onChoose }: { week: ReturnType<typeof useWeek>; today: string; chosen: string; currency: string; onChoose: (date: string) => void }) {
  const { days, error, retry } = week;
  if (error !== null) {
    return (
      <div className="flex flex-wrap items-center gap-3">
        <p role="alert" className="text-sm font-medium text-ink">{`The last seven days could not be loaded. ${error}`}</p>
        <button type="button" onClick={retry} className={secondaryButton}>
          Try again
        </button>
      </div>
    );
  }
  if (days === null) return <Loader2 size={18} className="animate-spin text-ink-muted" role="img" aria-label="Loading the last seven days" />;
  const most = days.reduce((m, d) => (paise(d.taken) > m ? paise(d.taken) : m), 0n);
  return (
    <div role="group" aria-label="Last seven days" className="flex w-full gap-1 sm:w-auto sm:gap-1.5">
      {days.map((d) => {
        const name = `${fullDay(d.date)}, ${money(d.taken, currency)} taken`;
        return (
          <button
            key={d.date}
            type="button"
            aria-pressed={chosen === d.date}
            aria-label={name}
            title={name}
            onClick={() => onChoose(d.date)}
            className="group flex h-16 min-w-11 flex-1 flex-col items-center gap-1 rounded-lg text-sm text-ink-muted aria-pressed:font-semibold aria-pressed:text-ink sm:w-[46px] sm:flex-none"
          >
            <span className="flex w-full flex-1 items-end">
              <span
                data-bar
                style={{ height: `${most === 0n ? 0 : Number((paise(d.taken) * 100n) / most)}%` }}
                className="w-full rounded-[9px] bg-surface-dark transition-[height] duration-200 group-aria-pressed:bg-primary-ink motion-reduce:transition-none"
              />
            </span>
            {d.date === today ? "Today" : format(d.date, { weekday: "short" })}
          </button>
        );
      })}
    </div>
  );
}
