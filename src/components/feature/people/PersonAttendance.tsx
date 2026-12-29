"use client";

import { useEffect, useState } from "react";
import type { z } from "zod";
import { MonthStepper } from "@/components/feature/attendance/MonthStepper.tsx";
import { partTitle } from "@/components/feature/settings/Field.tsx";
import { RetryNotice } from "@/components/feature/stock/RetryNotice.tsx";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { api, messageOf } from "@/lib/api.ts";
import { daysOfMonth, MARK_LETTER, MARK_TONE, markedText, onStaff } from "@/lib/attendance.ts";
import { dayText } from "@/lib/receipt-text.ts";
import { MARK_TEXT } from "@/lib/staff.ts";
import type { attendancePersonResponse } from "@/shared/attendance-schemas.ts";
import { todayIn } from "@/shared/stock-rules.ts";

type Month = z.infer<typeof attendancePersonResponse>;
const cell = "flex h-12 flex-col items-center justify-center rounded-lg text-[13px]";

// A month from Monday. `stretches` left out: days off the staff are not told apart.
export function Calendar({
  month,
  today,
  marks,
  stretches,
}: {
  month: string;
  today: string;
  marks: ReadonlyMap<string, { mark: keyof typeof MARK_TEXT; changed?: boolean }>;
  stretches?: Parameters<typeof onStaff>[0];
}) {
  return (
    <>
      <div aria-hidden className="mt-2 grid max-w-md grid-cols-7 gap-1 text-center text-[12px] text-ink-muted">
        {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => (
          <span key={d}>{d}</span>
        ))}
      </div>
      <div role="list" aria-label="Calendar" className="num mt-1 grid max-w-md grid-cols-7 gap-1">
        {daysOfMonth(month).map((d, i) => {
          const m = marks.get(d);
          const here = stretches === undefined || onStaff(stretches, d);
          const word = m ? `${MARK_TEXT[m.mark]}${m.changed ? ", changed" : ""}` : here ? (d <= today ? "not marked" : "") : "not on the staff";
          return (
            <div
              key={d}
              role="listitem"
              style={i === 0 ? { gridColumnStart: ((new Date(d).getUTCDay() + 6) % 7) + 1 } : undefined}
              className={`${cell} ${m ? `${MARK_TONE[m.mark]} font-bold` : here ? "ring-1 ring-inset ring-line text-ink" : "bg-surface-dark text-ink-muted"}`}
            >
              <span>{i + 1}</span>
              {m && <span aria-hidden>{`${MARK_LETTER[m.mark]}${m.changed ? "*" : ""}`}</span>}
              <span className="sr-only">{word}</span>
            </div>
          );
        })}
      </div>
    </>
  );
}

// One person's month: its figures, a calendar from Monday, and the marked days with who marked them.
export function PersonAttendance({ id, stamp, first }: { id: string; stamp: number; first?: string }) {
  const { me } = useSession();
  const today = todayIn(me.shop.timezone);
  const [month, setMonth] = useState(first ?? today.slice(0, 7));
  const [read, setRead] = useState<Month | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let newest = true;
    api<Month>("GET", `/attendance/person/${id}?month=${month}`).then(
      (m) => newest && (setRead(m), setError(null)),
      (failed: unknown) => newest && setError(messageOf(failed)),
    );
    return () => {
      newest = false;
    };
  }, [id, month, stamp, attempt]);
  const p = read?.person;
  const marked = new Map(p?.days.map((d) => [d.date, d]));
  return (
    <section aria-label="Attendance" className="border-t border-line pt-3 text-[14px]">
      <h3 className={`mb-2 ${partTitle}`}>Attendance</h3>
      <MonthStepper month={month} last={today.slice(0, 7)} onPick={setMonth} />
      {error !== null && <RetryNotice message={error} onRetry={() => setAttempt((n) => n + 1)} />}
      {p && read.month === month && (
        <>
          <p className="num mt-2 text-ink">{`Present ${p.totals.present} · Half days ${p.totals.half} · Days off ${p.totals.off} · Holidays ${p.totals.holiday}`}</p>
          {p.daysOff && <p className="num text-ink-muted">{`Paid days off used: ${p.daysOff.used} of ${p.daysOff.paid}`}</p>}
          <Calendar month={month} today={today} marks={marked} stretches={p.stretches} />
          <ul className="mt-2 divide-y divide-line-soft">
            {p.days.map((d) => (
              <li key={d.date} className="py-1.5 text-ink [overflow-wrap:anywhere]">
                {[dayText(d.date), MARK_TEXT[d.mark], d.note].filter(Boolean).join(" · ")}
                {markedText(d) && <span className="block text-ink-muted">{markedText(d)}</span>}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
