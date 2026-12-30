"use client";

import { useEffect, useState } from "react";
import { ChevronDown, Loader2 } from "lucide-react";
import type { z } from "zod";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { RetryNotice } from "@/components/feature/stock/RetryNotice.tsx";
import { api, messageOf } from "@/lib/api.ts";
import { dayText, money } from "@/lib/receipt-text.ts";
import type { daySummaryResponse } from "@/shared/billing-schemas.ts";
import { parseMoney } from "@/shared/decimal.ts";

type Summary = z.infer<typeof daySummaryResponse>;
type Way = "cash" | "upi" | "card";

const WAYS: [Way, string, string][] = [
  ["cash", "Cash", "drawer"],
  ["upi", "UPI", "UPI account"],
  ["card", "Card", "card account"],
];
const isZero = (amount: string) => !/[1-9]/.test(amount);

// How the day's net comes about, one box for each way money moves. Every figure is the answer's own.
function WayBox({ s, way, name, place, currency }: { s: Summary; way: Way; name: string; place: string; currency: string }) {
  const net = s.net[way];
  const less = net.startsWith("-") && !isZero(net);
  const rows: [string, string, string, boolean][] = [
    ["From bills", "+", s.billPayments[way], true],
    ["Udhaar received", "+", s.udhaarReceived[way], true],
    ["Udhaar payments reversed", "−", s.udhaarReversed[way], false],
    ["Given back for cancelled bills", "−", s.cancelReturns[way], true],
    ["Cancelled bills entered wrong", "−", way === "cash" ? s.cancelWrong : "0.00", false],
    ["Credit handed back", "−", s.creditHandedBack[way], false],
    ["Given back for returns", "−", s.returnsGiven[way], false],
  ];
  return (
    <section aria-label={name} className="min-w-0">
      <h3 className="text-[15px] font-semibold text-ink">{name}</h3>
      <dl className="mt-1 text-[13px] text-ink-muted">
        {rows
          .filter(([, , amount, always]) => always || !isZero(amount))
          .map(([label, sign, amount]) => (
            <div key={label} className="flex flex-wrap justify-between gap-x-2">
              <dt className="min-w-0">{label}</dt>
              <dd className="num ml-auto whitespace-nowrap">{`${sign} ${money(amount, currency)}`}</dd>
            </div>
          ))}
        <div className="mt-1.5 flex flex-wrap items-baseline justify-between gap-x-2 border-t border-line pt-1.5 text-ink">
          <dt className="font-medium">Net for the day</dt>
          <dd className="num ml-auto whitespace-nowrap text-xl font-bold">{money(net, currency)}</dd>
        </div>
      </dl>
      <p className="mt-1 text-[12px] text-ink-muted">
        {isZero(net)
          ? `The ${place} should hold what it did at the start of the day, if nothing else was put in or taken out.`
          : `The ${place} should hold ${money(net.replace("-", ""), currency)} ${less ? "less" : "more"} than at the start of the day, if nothing else was put in or taken out.`}
      </p>
    </section>
  );
}

// The bar's and the legend's colours. Yellow is udhaar; it is not part of the figure, so not of the bar either.
const SHADES = ["bg-primary-ink", "bg-[color-mix(in_oklab,var(--color-primary-ink)_55%,var(--color-panel))]", "bg-[color-mix(in_oklab,var(--color-primary-ink)_28%,var(--color-panel))]"];

// The day's figure large, split by way of payment, and how it adds up. `version` grows when a cancel has changed it.
export function DayTotals({ date, today, version }: { date: string; today: string; version: number }) {
  const { me } = useSession();
  const { currency } = me.shop;
  const [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState<{ key: string; data: Summary } | null>(null);
  const [failed, setFailed] = useState<{ key: string; message: string } | null>(null);
  const key = `${date} ${version} ${attempt}`;

  useEffect(() => {
    let newest = true;
    api<Summary>("GET", `/bills/summary?date=${date}`).then(
      (data) => newest && setLoaded({ key, data }),
      (failure: unknown) => newest && setFailed({ key, message: messageOf(failure) }),
    );
    return () => {
      newest = false;
    };
  }, [date, key]);

  const error = failed !== null && failed.key === key ? failed.message : null;
  const s = loaded?.data ?? null;
  const stale = loaded !== null && loaded.key !== key;
  const other: [string, string][] = s
    ? [
        ["Udhaar given (no money received yet)", s.billPayments.udhaar],
        ["Let go", s.short],
        ...(isZero(s.billPayments.credit) ? [] : [["Paid with credit the shop held", s.billPayments.credit] as [string, string]]),
      ]
    : [];
  const legend: [string, string, string][] = s ? [...WAYS.map(([way, name], i): [string, string, string] => [name, s.net[way], SHADES[i]!]), ["Given on udhaar", s.billPayments.udhaar, "bg-warn-bg ring-1 ring-warn/40"]] : [];

  return (
    <section aria-label="Taken in the day" className="dark-panel on-dark mb-[11px] space-y-3 rounded-[18px] px-[18px] py-4 lg:px-[22px] lg:py-5">
      {error !== null && <RetryNotice message={error} onRetry={() => setAttempt((n) => n + 1)} />}
      {s === null && error === null && <Loader2 size={20} className="animate-spin text-ink-muted" role="img" aria-label="Loading totals" />}
      {s !== null && (error === null || !stale) && (
        <div aria-busy={stale} className={`transition-opacity ${stale ? "opacity-60" : ""}`}>
          <div className="grid gap-x-14 gap-y-4 lg:grid-cols-[auto_minmax(0,1fr)] lg:items-center">
            <div className="min-w-0">
              <h2 className="flex items-center gap-2 text-ink-muted lg:text-[17px]">
                {`Taken ${s.date === today ? "today" : `on ${dayText(s.date)}`}, after money given back`}
                {stale && error === null && <Loader2 size={16} className="animate-spin" role="img" aria-label="Loading totals" />}
              </h2>
              <p className="num text-[52px] leading-[1.05] font-bold lg:text-[68px] lg:leading-none text-ink [overflow-wrap:anywhere]">{money(s.taken, currency)}</p>
            </div>
            <div className="min-w-0">
              <div aria-hidden className="mb-3.5 flex h-3.5 gap-1">
                {WAYS.map(([way], i) => {
                  const size = s.net[way].startsWith("-") ? 0n : parseMoney(s.net[way]);
                  return size > 0n && <span key={way} style={{ flexGrow: Number(size) }} className={`min-w-1 basis-0 rounded-full ${SHADES[i]}`} />;
                })}
              </div>
              <dl className="grid grid-cols-2 gap-x-6 gap-y-2.5 sm:flex sm:flex-wrap sm:gap-x-10">
                {legend.map(([name, amount, shade]) => (
                  <div key={name} className="min-w-0">
                    <dt className="flex items-center gap-2 text-[15px] text-ink-muted">
                      <span aria-hidden className={`h-[9px] w-[9px] shrink-0 rounded-full ${shade}`} />
                      {name}
                    </dt>
                    <dd className="num text-[22px] font-bold text-ink [overflow-wrap:anywhere]">{money(amount, currency)}</dd>
                  </div>
                ))}
              </dl>
            </div>
          </div>
          <details className="group mt-2">
            <summary className="flex min-h-11 w-fit cursor-pointer items-center gap-2 font-medium text-primary-ink">
              How this adds up
              <ChevronDown size={18} aria-hidden className="group-open:rotate-180" />
            </summary>
            <div className="space-y-3 pt-1">
              <div className="grid gap-3 md:grid-cols-3">
                {WAYS.map(([way, name, place]) => (
                  <WayBox key={way} s={s} way={way} name={name} place={place} currency={currency} />
                ))}
              </div>
              <dl className="divide-y divide-line-soft text-[15px] text-ink">
                {other.map(([label, amount]) => (
                  <div key={label} className="flex flex-wrap justify-between gap-x-3 py-1.5">
                    <dt className="min-w-0">{label}</dt>
                    <dd className="num ml-auto whitespace-nowrap font-bold">{money(amount, currency)}</dd>
                  </div>
                ))}
              </dl>
              <p className="text-[13px] text-ink-muted">
                {`${s.bills} ${s.bills === 1 ? "bill" : "bills"} made, ${s.cancellations} ${s.cancellations === 1 ? "bill" : "bills"} cancelled. A bill cancelled later still counts on the day it was made; what was given back is taken off on the day it was cancelled.`}
              </p>
            </div>
          </details>
        </div>
      )}
    </section>
  );
}
