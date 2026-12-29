"use client";

import { useEffect, useState } from "react";
import type { z } from "zod";
import { PersonAttendance } from "@/components/feature/people/PersonAttendance.tsx";
import { RetryNotice } from "@/components/feature/stock/RetryNotice.tsx";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { Modal } from "@/components/ui/Modal.tsx";
import { api, messageOf } from "@/lib/api.ts";
import { daysOfMonth, MARK_LETTER, MARK_TONE, markedText, MARKS, monthText, onStaff, useMarks, weekday } from "@/lib/attendance.ts";
import { useBranch } from "@/lib/branch-store.ts";
import { dayText } from "@/lib/receipt-text.ts";
import { MARK_TEXT } from "@/lib/staff.ts";
import type { attendanceMonthResponse } from "@/shared/attendance-schemas.ts";
import { todayIn } from "@/shared/stock-rules.ts";

type Read = z.infer<typeof attendanceMonthResponse>;
const nameCell = "sticky left-0 z-[1] bg-panel py-1.5 pr-2 text-left align-middle";
const letter = "num inline-flex h-6 w-6 items-center justify-center rounded-md text-[13px] font-bold";

const short = (day: string) => dayText(day).replace(/ \d{4}$/, "");
/** Why days of the month are blank: when they joined or left in it. */
const cameAndWent = (stretches: Read["people"][number]["stretches"], month: string) =>
  stretches
    .flatMap((s) => [s.from.startsWith(month) && !s.from.endsWith("-01") && `Joined ${short(s.from)}`, s.to?.startsWith(month) && `Left ${short(s.to)}`])
    .filter(Boolean)
    .join(" · ");

// Everyone of the branch by day. The table scrolls inside itself; a name opens that person's calendar, a day opens that day.
export function Month({ month, onDay }: { month: string; onDay: (day: string) => void }) {
  const { me } = useSession();
  const branchId = useBranch((s) => s.activeBranchId);
  const today = todayIn(me.shop.timezone);
  const [read, setRead] = useState<(Read & { branchId: string | null }) | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [person, setPerson] = useState<{ id: string; name: string } | null>(null);
  // Changes when the last mark on its way has arrived.
  const stamp = useMarks((s) => (Object.values(s.saves).some((v) => v.status === "saving") ? null : s.done));
  useEffect(() => {
    if (stamp === null) return;
    let newest = true;
    api<Read>("GET", `/attendance/month?month=${month}`).then(
      (answer) => newest && (setRead({ ...answer, month, branchId }), setError(null)),
      (failed: unknown) => newest && setError(messageOf(failed)),
    );
    return () => {
      newest = false;
    };
  }, [month, branchId, stamp, attempt]);
  const current = read?.month === month && read.branchId === branchId;
  const days = read ? daysOfMonth(read.month) : [];

  return (
    <section aria-label="Month" className="min-w-0 space-y-3">
      <ul aria-label="Legend" className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-ink">
        {MARKS.map((mark) => (
          <li key={mark} className="flex items-center gap-1.5">
            <span aria-hidden className={`${letter} ${MARK_TONE[mark]}`}>
              {MARK_LETTER[mark]}
            </span>
            {MARK_TEXT[mark]}
          </li>
        ))}
        <li>* changed</li>
        <li>– not marked</li>
      </ul>
      {error !== null && <RetryNotice message={error} onRetry={() => setAttempt((n) => n + 1)} />}
      {!current && error === null && (
        <p role="status" className="text-[14px] font-semibold text-ink-muted">
          Loading…
        </p>
      )}
      {read && read.people.length === 0 && <p className="text-[14px] text-ink-muted">No one was on the staff in this month.</p>}
      {read && read.people.length > 0 && (
        <div role="region" aria-label={`Attendance in ${monthText(read.month)}`} tabIndex={0} className={`relative max-w-full overflow-x-auto ${current ? "" : "opacity-60"}`}>
          <table className="border-collapse text-sm">
            <thead>
              <tr className="font-semibold text-ink">
                <th scope="col" className={nameCell}>
                  Name
                </th>
                {days.map((d) => (
                  <th key={d} scope="col" className={`num rounded-t-lg p-0 font-medium ${d === today ? "bg-tint" : ""}`}>
                    <button
                      type="button"
                      data-day={d}
                      aria-label={`Open ${dayText(d)}`}
                      title={d <= today ? "Open this day" : undefined}
                      disabled={d > today}
                      onClick={() => onDay(d)}
                      className={`min-h-11 w-full min-w-7 rounded-lg enabled:hover:bg-ink/5 ${d === today ? "font-bold text-ink" : ""}`}
                    >
                      <span className="block text-[11px]">{weekday(d).slice(0, 1)}</span>
                      {Number(d.slice(8))}
                    </button>
                  </th>
                ))}
                {MARKS.map((mark) => (
                  <th key={mark} scope="col" className="whitespace-nowrap pl-4 text-right text-[13px] font-semibold text-ink">
                    {MARK_TEXT[mark]}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-line-soft">
              {read.people.map((p) => {
                const marked = new Map(p.days.map((d) => [d.date, d]));
                const stay = cameAndWent(p.stretches, read.month);
                return (
                  <tr key={p.id}>
                    <th scope="row" className={nameCell}>
                      <div className="w-28 font-normal [overflow-wrap:anywhere] lg:w-48">
                        <button type="button" aria-haspopup="dialog" onClick={(e) => (e.currentTarget.focus(), setPerson(p))} className="min-h-11 w-full text-left font-semibold text-ink underline decoration-line underline-offset-4">
                          {p.name}
                        </button>
                        {stay && <span className="num block text-[12px] text-ink-muted">{stay}</span>}
                        {p.daysOff && <span className="num block text-[12px] text-ink-muted">{`Days off: ${p.daysOff.used} of ${p.daysOff.paid} used`}</span>}
                      </div>
                    </th>
                    {days.map((d) => {
                      const m = marked.get(d);
                      const here = onStaff(p.stretches, d);
                      return (
                        <td
                          key={d}
                          title={m ? [dayText(d), MARK_TEXT[m.mark], m.note, markedText(m)].filter(Boolean).join(" · ") : undefined}
                          className={`px-px text-center align-middle ${d === today ? "bg-tint" : ""}`}
                        >
                          {m ? (
                            <span className={`${letter} relative ${MARK_TONE[m.mark]}`}>
                              <span aria-hidden>{MARK_LETTER[m.mark]}</span>
                              {m.changed && (
                                <span aria-hidden className="absolute -right-0.5 -top-1 text-ink">
                                  *
                                </span>
                              )}
                              <span className="sr-only">{`${MARK_TEXT[m.mark]}${m.changed ? ", changed" : ""}`}</span>
                            </span>
                          ) : (
                            <span className={`${letter} font-normal text-ink-muted`}>
                              {here && d <= today && <span aria-hidden>–</span>}
                              <span className="sr-only">{here ? (d <= today ? "Not marked" : "") : "Not on the staff"}</span>
                            </span>
                          )}
                        </td>
                      );
                    })}
                    {MARKS.map((mark) => (
                      <td key={mark} className="num pl-4 text-right text-ink">
                        {p.totals[mark]}
                      </td>
                    ))}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {person && (
        <Modal title={person.name} onClose={() => setPerson(null)}>
          <PersonAttendance id={person.id} stamp={0} first={month} />
        </Modal>
      )}
    </section>
  );
}
