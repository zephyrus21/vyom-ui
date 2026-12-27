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
import { MonthStepper } from "./MonthStepper.tsx";

type Read = z.infer<typeof attendanceMonthResponse>;
const totals = [["present", "P"], ["half", "½"], ["off", "O"], ["holiday", "H"]] as const;
const nameCell = "sticky left-0 z-[1] bg-panel py-1.5 pr-2 text-left align-middle";
const letter = "num inline-flex h-6 w-6 items-center justify-center rounded-md text-[13px] font-bold";

// Everyone of the branch by day. The table scrolls inside itself; a name opens that person's calendar.
export function Month() {
  const { me } = useSession();
  const branchId = useBranch((s) => s.activeBranchId);
  const today = todayIn(me.shop.timezone);
  const [month, setMonth] = useState(today.slice(0, 7));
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
    <section aria-label="Month" className="min-w-0 space-y-3 border-t border-line pt-4">
      <MonthStepper month={month} last={today.slice(0, 7)} onPick={setMonth} />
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
        <li className="flex items-center gap-1.5">
          <span aria-hidden className="h-4 w-4 rounded bg-surface-dark" />
          not on the staff
        </li>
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
              <tr className="text-ink-muted">
                <th scope="col" className={nameCell}>
                  Name
                </th>
                {days.map((d) => (
                  <th key={d} scope="col" className="num px-px font-medium">
                    <span aria-hidden className="block text-[11px]">
                      {weekday(d).slice(0, 1)}
                    </span>
                    {Number(d.slice(8))}
                  </th>
                ))}
                {totals.map(([mark, short]) => (
                  <th key={mark} scope="col" title={MARK_TEXT[mark]} className="px-2 text-right font-bold text-ink">
                    <span aria-hidden>{short}</span>
                    <span className="sr-only">{MARK_TEXT[mark]}</span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-line-soft">
              {read.people.map((p) => {
                const marked = new Map(p.days.map((d) => [d.date, d]));
                return (
                  <tr key={p.id}>
                    <th scope="row" className={nameCell}>
                      <div className="w-28 font-normal [overflow-wrap:anywhere] lg:w-48">
                        <button type="button" aria-haspopup="dialog" onClick={(e) => (e.currentTarget.focus(), setPerson(p))} className="min-h-11 w-full text-left font-semibold text-ink underline decoration-line underline-offset-4">
                          {p.name}
                        </button>
                        {p.daysOff && <span className="num block text-[12px] text-ink-muted">{`Days off ${p.daysOff.used} of ${p.daysOff.paid}`}</span>}
                      </div>
                    </th>
                    {days.map((d) => {
                      const m = marked.get(d);
                      const here = onStaff(p.stretches, d);
                      return (
                        <td
                          key={d}
                          title={m ? [dayText(d), MARK_TEXT[m.mark], m.note, markedText(m)].filter(Boolean).join(" · ") : undefined}
                          className={`px-px text-center align-middle ${here || m ? "" : "bg-surface-dark"}`}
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
                    {totals.map(([mark]) => (
                      <td key={mark} className="num px-2 text-right text-ink">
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
