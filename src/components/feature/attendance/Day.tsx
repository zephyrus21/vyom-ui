"use client";

import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { flushSync } from "react-dom";
import type { z } from "zod";
import { inputClass, secondaryButton } from "@/components/feature/settings/Field.tsx";
import { RetryNotice } from "@/components/feature/stock/RetryNotice.tsx";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { api, messageOf } from "@/lib/api.ts";
import { dropSave, retryMark, saveKey, saveMark, settleSaves, shiftDay, stampNow, useMarks, watched, weekday, type DayPerson } from "@/lib/attendance.ts";
import { useBranch } from "@/lib/branch-store.ts";
import { dayText } from "@/lib/receipt-text.ts";
import { toast } from "@/lib/ui-store.ts";
import type { attendanceDayResponse, attendanceFillResponse } from "@/shared/attendance-schemas.ts";
import { hasPermission } from "@/shared/permissions.ts";
import { todayIn } from "@/shared/stock-rules.ts";
import { MarkRow } from "./MarkRow.tsx";
import { step } from "./MonthStepper.tsx";
import { Others, type Other } from "./Others.tsx";

type Read = { key: string; branchId: string; date: string; people: DayPerson[] };
type Fill = "present" | "holiday";
const button = `${secondaryButton} aria-disabled:opacity-60`;

export function Day({ hidden = false }: { hidden?: boolean }) {
  const { me } = useSession();
  const branchId = useBranch((s) => s.activeBranchId) ?? "";
  const owner = `${me.shop.id}|${me.user.id}`;
  const may = hasPermission(me.user, "attendance.edit");
  const today = todayIn(me.shop.timezone);
  const [date, setDate] = useState(today);
  const key = `${branchId}|${date}`;
  const [read, setRead] = useState<Read | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [added, setAdded] = useState<{ key: string; person: DayPerson }[]>([]);
  const [adding, setAdding] = useState(false);
  const [fill, setFill] = useState<{ key: string; mark: Fill; busy: boolean; text: string; failed: boolean } | null>(null);
  const saves = useMarks((s) => s.saves);

  useEffect(() => {
    watched.day = hidden ? "" : key; // out of sight, a failed save says so in a toast
    return () => {
      watched.day = "";
    };
  }, [key, hidden]);
  useEffect(() => {
    let newest = true;
    const started = stampNow();
    api<z.infer<typeof attendanceDayResponse>>("GET", `/attendance/day?date=${date}`).then(
      (answer) => {
        if (!newest) return;
        settleSaves(owner, branchId, date, started, answer.people);
        setRead({ key, branchId, date, people: answer.people });
        setError(null);
      },
      (failed: unknown) => newest && setError(messageOf(failed)),
    );
    return () => {
      newest = false;
    };
  }, [key, owner, branchId, date, attempt]);

  const reload = () => setAttempt((n) => n + 1);
  const go = (to: string) => {
    setDate(to);
    setError(null);
    setAdding(false);
  };

  // The rows on screen belong to the day that was read, also while the next one loads.
  const current = read?.key === key;
  const saveOf = (personId: string) => (read ? saves[saveKey(owner, read.branchId, read.date, personId)] : undefined);
  const rows = new Map<string, DayPerson>();
  if (read) {
    for (const p of read.people) rows.set(p.id, p);
    for (const a of added) if (a.key === read.key && !rows.has(a.person.id)) rows.set(a.person.id, a.person);
    for (const s of Object.values(saves)) if (s.owner === owner && s.branchId === read.branchId && s.date === read.date && !rows.has(s.person.id)) rows.set(s.person.id, s.person);
  }
  const people = [...rows.values()].map((p) => {
    const save = saveOf(p.id);
    const person = save?.person ?? p;
    return { person, save, value: save && save.status !== "changed" ? save.wanted : { mark: person.mark, note: person.note } };
  });
  const notMarked = people.filter((p) => (p.save?.status === "failed" ? p.person.mark : p.value.mark) === null).length;
  const elsewhere = Object.entries(saves).filter(([, s]) => s.owner === owner && `${s.branchId}|${s.date}` !== read?.key && (s.status === "failed" || s.status === "changed"));

  const fillAll = async (mark: Fill) => {
    if (fill?.busy) return;
    const at = key;
    setFill({ key: at, mark, busy: true, text: "", failed: false });
    try {
      const { marked } = await api<z.infer<typeof attendanceFillResponse>>("POST", "/attendance/fill", { date, mark });
      const who = `${marked} ${marked === 1 ? "person" : "people"}`;
      setFill({ key: at, mark, busy: false, failed: false, text: marked === 0 ? "No one was left to mark." : `${who} marked ${mark === "present" ? "present" : "as on holiday"}.` });
      useMarks.setState((s) => ({ done: s.done + 1 }));
    } catch (failed) {
      setFill({ key: at, mark, busy: false, failed: true, text: messageOf(failed) });
      if (watched.day !== at) toast(`Attendance on ${dayText(date)} may not have been saved. ${messageOf(failed)}`, "error");
    }
    reload();
  };
  const filled = fill?.key === key ? fill : null;

  const add = (other: Other) => {
    if (!read) return;
    const person: DayPerson = { ...other, kind: null, mark: null, note: "", by: null, markedIn: null, changed: false, mayChange: true };
    flushSync(() => {
      setAdded((all) => [...all, { key: read.key, person }]);
      setAdding(false);
    });
    document.querySelector<HTMLElement>(`[data-person="${other.id}"] button`)?.focus();
  };

  return (
    <section aria-label="Day" className="min-w-0 space-y-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <div className="flex w-full items-center gap-2 sm:w-auto">
          <button type="button" aria-label="Previous day" onClick={() => go(shiftDay(date, -1))} className={step}>
            <ChevronLeft size={18} aria-hidden />
          </button>
          <input type="date" aria-label="Day" value={date} max={today} onChange={(e) => e.target.value && e.target.value <= today && go(e.target.value)} className={`${inputClass} min-w-0 flex-1 sm:!w-44`} />
          <button type="button" aria-label="Next day" aria-disabled={date >= today} onClick={() => date < today && go(shiftDay(date, 1))} className={step}>
            <ChevronRight size={18} aria-hidden />
          </button>
        </div>
        <p role="status" className="text-[14px] font-semibold text-ink">
          {current ? [weekday(date), date === today && "today", people.length > 0 && (notMarked === 0 ? "Everyone is marked" : `${notMarked} not marked`)].filter(Boolean).join(" · ") : error === null ? "Loading…" : ""}
        </p>
      </div>

      {error !== null && <RetryNotice message={error} onRetry={reload} />}

      {elsewhere.length > 0 && (
        <ul aria-label="Not saved" className="space-y-2 rounded-[14px] bg-warn-bg p-3 text-[14px] text-warn">
          {elsewhere.map(([id, s]) => (
            <li key={id} className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span role="alert" className="min-w-0 font-semibold [overflow-wrap:anywhere]">{`Not saved: ${s.person.name}, ${dayText(s.date)}`}</span>
              {s.branchId === branchId ? (
                <button type="button" onClick={() => go(s.date)} className={secondaryButton}>
                  Show that day
                </button>
              ) : (
                <span className="[overflow-wrap:anywhere]">{`Switch to ${me.branches.find((b) => b.id === s.branchId)?.name ?? "its branch"} to see it.`}</span>
              )}
              <button type="button" onClick={() => dropSave(id)} className={secondaryButton}>
                Discard
              </button>
            </li>
          ))}
        </ul>
      )}

      {may && (
        <div className="space-y-2">
          <div className="flex flex-wrap gap-2">
            {(["present", "holiday"] as const).map((mark) => (
              <button key={mark} type="button" aria-disabled={!current || !!fill?.busy} onClick={() => current && fillAll(mark)} className={`${button} flex-1 sm:flex-none`}>
                {mark === "present" ? "Everyone present" : "Shop holiday"}
              </button>
            ))}
          </div>
          {filled && !filled.busy && (
            <div className="flex flex-wrap items-center gap-3">
              <p role={filled.failed ? "alert" : "status"} className="text-[14px] font-semibold text-ink">
                {filled.failed ? `This may not have been saved. ${filled.text}` : filled.text}
              </p>
              {filled.failed && (
                <button type="button" onClick={() => fillAll(filled.mark)} className={secondaryButton}>
                  Try again
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {read && (
        <div inert={!current} aria-busy={!current} className={current ? "" : "opacity-60"}>
          {people.length === 0 && <p className="text-[14px] text-ink-muted">No one was on the staff on this day.</p>}
          <ul className="divide-y divide-line-soft">
            {people.map(({ person, save, value }) => (
              <MarkRow
                key={`${read.key}|${person.id}`}
                person={person}
                save={save}
                value={value}
                branchId={read.branchId}
                may={may}
                onSave={(wanted) => saveMark(owner, read.branchId, read.date, person, wanted)}
                onRetry={() => retryMark(saveKey(owner, read.branchId, read.date, person.id))}
                onDiscard={() => {
                  dropSave(saveKey(owner, read.branchId, read.date, person.id));
                  reload(); // the lost answer may have been saved after all
                }}
              />
            ))}
          </ul>
        </div>
      )}

      {may && current && (
        <div className="space-y-3">
          <button type="button" aria-expanded={adding} onClick={(e) => (e.currentTarget.focus(), setAdding((a) => !a))} className={`${secondaryButton} w-full sm:w-auto`}>
            <Plus size={18} aria-hidden />
            Someone from another branch
          </button>
          {adding && <Others date={date} shown={rows} onPick={add} />}
        </div>
      )}
    </section>
  );
}
