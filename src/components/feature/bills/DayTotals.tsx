"use client";

import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import type { z } from "zod";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { labelClass } from "@/components/feature/settings/Field.tsx";
import { RetryNotice } from "@/components/feature/stock/RetryNotice.tsx";
import { api, messageOf } from "@/lib/api.ts";
import { dayText, money } from "@/lib/receipt-text.ts";
import type { daySummaryResponse } from "@/shared/billing-schemas.ts";
import { todayIn } from "@/shared/stock-rules.ts";

type Summary = z.infer<typeof daySummaryResponse>;
type Way = "cash" | "upi" | "card";

const WAYS: [Way, string, string][] = [
  ["cash", "Cash", "drawer"],
  ["upi", "UPI", "UPI account"],
  ["card", "Card", "card account"],
];
const isZero = (amount: string) => !/[1-9]/.test(amount);

// How the day's net comes about, one card for each way money moves. Every figure is the answer's own.
function WayCard({ s, way, name, place, currency }: { s: Summary; way: Way; name: string; place: string; currency: string }) {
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
    <section aria-label={name} className="min-w-0 rounded-2xl border border-line bg-panel p-3.5">
      <h3 className="text-[15px] font-extrabold text-ink">{name}</h3>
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
          <dt className="font-bold">Net for the day</dt>
          <dd className="num ml-auto whitespace-nowrap text-xl font-extrabold">{money(net, currency)}</dd>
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

// The chosen day's totals in this branch, today at first. `version` grows when a cancel has changed them.
export function DayTotals({ version }: { version: number }) {
  const { me } = useSession();
  const { currency, timezone } = me.shop;
  const today = todayIn(timezone);
  const [date, setDate] = useState(today);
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

  return (
    <section aria-labelledby="day-title" className="space-y-2">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h2 id="day-title" className="flex items-center gap-2 text-[15px] font-extrabold text-ink">
          {s ? `Totals of ${dayText(s.date)}` : "Totals of the day"}
          {error === null && (s === null || stale) && <Loader2 size={16} className="animate-spin" role="img" aria-label="Loading totals" />}
        </h2>
        <div>
          <label htmlFor="day" className={labelClass}>
            Day
          </label>
          <input id="day" type="date" value={date} max={today} onChange={(event) => event.target.value && setDate(event.target.value)} />
        </div>
      </div>
      {error !== null && <RetryNotice message={error} onRetry={() => setAttempt((n) => n + 1)} />}
      {s !== null && (error === null || !stale) && (
        <div aria-busy={stale} className={`space-y-2 transition-opacity ${stale ? "opacity-60" : ""}`}>
          <div className="grid gap-2 md:grid-cols-3">
            {WAYS.map(([way, name, place]) => (
              <WayCard key={way} s={s} way={way} name={name} place={place} currency={currency} />
            ))}
          </div>
          <dl className="rounded-2xl border border-line bg-panel px-3.5 py-2.5 text-[14px] font-semibold text-ink">
            {other.map(([label, amount]) => (
              <div key={label} className="flex flex-wrap justify-between gap-x-3">
                <dt className="min-w-0">{label}</dt>
                <dd className="num ml-auto whitespace-nowrap">{money(amount, currency)}</dd>
              </div>
            ))}
          </dl>
          <p className="text-[13px] text-ink-muted">
            {`${s.bills} ${s.bills === 1 ? "bill" : "bills"} made, ${s.cancellations} ${s.cancellations === 1 ? "bill" : "bills"} cancelled. A bill cancelled later still counts on the day it was made; what was given back is taken off on the day it was cancelled.`}
          </p>
        </div>
      )}
    </section>
  );
}
