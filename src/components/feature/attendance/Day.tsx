"use client";

import { useEffect, useState } from "react";
import { DarkPanel } from "@/components/ui/DarkPanel.tsx";
import { Plus } from "lucide-react";
import { flushSync } from "react-dom";
import type { z } from "zod";
import { secondaryButton } from "@/components/feature/settings/Field.tsx";
import { RetryNotice } from "@/components/feature/stock/RetryNotice.tsx";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { api, messageOf } from "@/lib/api.ts";
import { dropSave, retryMark, saveKey, saveMark, settleSaves, stampNow, useMarks, watched, type DayPerson } from "@/lib/attendance.ts";
import { useBranch } from "@/lib/branch-store.ts";
import { dayText } from "@/lib/receipt-text.ts";
import { toast } from "@/lib/ui-store.ts";
import type { attendanceDayResponse, attendanceFillResponse } from "@/shared/attendance-schemas.ts";
import { hasPermission } from "@/shared/permissions.ts";
import { MarkRow } from "./MarkRow.tsx";
import { Others, type Other } from "./Others.tsx";

type Read = { key: string; branchId: string; date: string; people: DayPerson[] };
type Fill = "present" | "holiday";
const button = "press min-h-11 rounded-control px-4 text-[14px] font-medium text-ink ring-1 ring-inset ring-line hover:bg-ink/5 aria-disabled:opacity-60";

export function Day({ date, onDate, hidden = false }: { date: string; onDate: (date: string) => void; hidden?: boolean }) {
  const { me } = useSession();
  const branchId = useBranch((s) => s.activeBranchId) ?? "";
  const owner = `${me.shop.id}|${me.user.id}`;
  const may = hasPermission(me.user, "attendance.edit");
  const key = `${branchId}|${date}`;
  const [read, setRead] = useState<Read | null>(null);
  const [failure, setFailure] = useState<{ key: string; text: string } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [added, setAdded] = useState<{ key: string; person: DayPerson }[]>([]);
  const [addingTo, setAddingTo] = useState(""); // the day (key) someone is being added to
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
        setFailure(null);
      },
      (failed: unknown) => newest && setFailure({ key, text: messageOf(failed) }),
    );
    return () => {
      newest = false;
    };
  }, [key, owner, branchId, date, attempt]);

  const reload = () => setAttempt((n) => n + 1);
  const error = failure?.key === key ? failure.text : null;
  const adding = addingTo === key;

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
      setAddingTo("");
    });
    document.querySelector<HTMLElement>(`[data-person="${other.id}"] button`)?.focus();
  };

  return (
    <section aria-label="Day" className="min-w-0 space-y-[11px]">
      {current && people.length > 0 && (
        <DarkPanel name="Marked" label={notMarked === 0 ? "Everyone is marked" : "Marked so far"} value={`${people.length - notMarked} of ${people.length}`} aside={notMarked === 0 ? undefined : `${notMarked} not marked yet`} />
      )}
      <div className="flex min-h-11 flex-wrap items-center justify-between gap-x-5 gap-y-2">
        <p role="status" className={current ? "sr-only" : "font-semibold text-ink"}>
          {current ? people.length > 0 && (notMarked === 0 ? "Everyone is marked" : `${people.length - notMarked} of ${people.length} marked`) : error === null ? "Loading…" : ""}
        </p>
        {may && (
          <div className="flex flex-wrap items-center gap-2">
            <span aria-hidden className="text-[14px] text-ink-muted">
              Mark the rest:
            </span>
            {(["present", "holiday"] as const).map((mark) => {
              const label = mark === "present" ? "Present" : "Shop holiday";
              return (
                <button key={mark} type="button" aria-label={`Mark the rest: ${label}`} aria-disabled={!current || !!fill?.busy} onClick={() => current && fillAll(mark)} className={button}>
                  {label}
                </button>
              );
            })}
          </div>
        )}
      </div>
      {may && filled && !filled.busy && (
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

      {error !== null && <RetryNotice message={error} onRetry={reload} />}

      {elsewhere.length > 0 && (
        <ul aria-label="Not saved" className="space-y-2 rounded-[14px] bg-warn-bg p-3 text-[14px] text-warn">
          {elsewhere.map(([id, s]) => (
            <li key={id} className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span role="alert" className="min-w-0 font-semibold [overflow-wrap:anywhere]">{`Not saved: ${s.person.name}, ${dayText(s.date)}`}</span>
              {s.branchId === branchId ? (
                <button type="button" onClick={() => onDate(s.date)} className={secondaryButton}>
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

      {read && (
        <div inert={!current} aria-busy={!current} className={current ? "" : "opacity-60"}>
          {people.length === 0 && <p className="text-[14px] text-ink-muted">No one was on the staff on this day.</p>}
          <ul className="space-y-[11px]">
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
          <button type="button" aria-expanded={adding} onClick={(e) => (e.currentTarget.focus(), setAddingTo(adding ? "" : key))} className={`${secondaryButton} w-full sm:w-auto`}>
            <Plus size={18} aria-hidden />
            Add someone from another branch
          </button>
          {adding && <Others date={date} shown={rows} onPick={add} />}
        </div>
      )}
    </section>
  );
}
