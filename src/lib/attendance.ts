// Marks being saved. They live outside the screen, so a change of day, tab or page loses none of them.
import type { z } from "zod";
import { create } from "zustand";
import { api, ApiError, messageOf, sessionHasEnded } from "@/lib/api.ts";
import { useBranch } from "@/lib/branch-store.ts";
import { dayText } from "@/lib/receipt-text.ts";
import { MARK_TEXT } from "@/lib/staff.ts";
import { toast } from "@/lib/ui-store.ts";
import type { attendanceDayResponse } from "@/shared/attendance-schemas.ts";

export type DayPerson = z.infer<typeof attendanceDayResponse>["people"][number];
export type Mark = keyof typeof MARK_TEXT;
export type Value = { mark: Mark | null; note: string };
export const MARKS = Object.keys(MARK_TEXT) as Mark[];
export const MARK_LETTER: Record<Mark, string> = { present: "P", half: "½", off: "O", holiday: "H" };
export const MARK_TONE: Record<Mark, string> = {
  present: "bg-success-bg text-success",
  half: "bg-warn-bg text-warn",
  off: "bg-danger-bg text-danger",
  holiday: "bg-surface-dark text-ink",
};

export const shiftDay = (day: string, by: number) => new Date(Date.parse(day) + by * 86_400_000).toISOString().slice(0, 10);
export const weekday = (day: string) => new Date(day).toLocaleDateString("en-IN", { timeZone: "UTC", weekday: "long" });

export type Save = {
  owner: string; // shop and user
  branchId: string;
  date: string;
  person: DayPerson; // as the server last had them
  wanted: Value;
  was: Value | null; // what the screen showed when the change was made
  tried: Value[]; // sent, and no answer came: any of them may be saved
  status: "saving" | "failed" | "changed" | "saved";
  message: string;
  seq: number; // when it ended: a read that began later knows more
};

export const useMarks = create<{ saves: Record<string, Save>; done: number }>()(() => ({ saves: {}, done: 0 }));
let seq = 0;
export const stampNow = () => ++seq;

/** The day on the screen (branch and date). A save that ends badly elsewhere also says so in a toast. */
export const watched = { day: "" };

const valueOf = (p: Value): Value | null => (p.mark === null ? null : { mark: p.mark, note: p.note });
const same = (a: Value, b: Value) => a.mark === b.mark && a.note === b.note;
export const saveKey = (owner: string, branchId: string, date: string, personId: string) => `${owner}|${branchId}|${date}|${personId}`;

function put(key: string, save: Save | null) {
  useMarks.setState((s) => {
    const saves = { ...s.saves };
    if (save) saves[key] = save;
    else delete saves[key];
    return { saves, done: s.done + (save?.status === "saved" ? 1 : 0) };
  });
}
export const dropSave = (key: string) => put(key, null);
const get = (key: string) => useMarks.getState().saves[key];

function end(key: string, status: Save["status"], message: string, person?: DayPerson) {
  const save = get(key)!;
  put(key, { ...save, status, message, person: person ?? save.person, seq: stampNow() });
  if (status !== "saved" && watched.day !== `${save.branchId}|${save.date}`) toast(`Attendance of ${save.person.name} on ${dayText(save.date)} was not saved.`, "error");
}

// One request at a time for a person; taps made meanwhile go in the next.
async function send(key: string) {
  for (;;) {
    const save = get(key)!;
    const { wanted, date, person, was, branchId } = save;
    // The request takes the branch in use, so it must not leave for another one.
    if (useBranch.getState().activeBranchId !== branchId) return end(key, "failed", "Switch back to its branch and try again.");
    try {
      const answer = await api<z.infer<typeof attendanceDayResponse>>("PUT", "/attendance/day", { date, marks: [{ personId: person.id, ...wanted, was }] });
      // A helper who clears a mark no longer gets the person back.
      const row = answer.people.find((p) => p.id === person.id) ?? { ...person, ...wanted, by: null, markedIn: null };
      const now = get(key)!;
      if (same(now.wanted, wanted)) return end(key, "saved", "", row);
      put(key, { ...now, person: row, was: valueOf(row) });
    } catch (error) {
      const rows = error instanceof ApiError && error.code === "ATTENDANCE_CHANGED" ? (error.details?.rows as DayPerson[] | undefined) : undefined;
      const row = rows?.find((p) => p.id === person.id);
      if (!row) {
        put(key, { ...get(key)!, tried: [...get(key)!.tried, wanted] });
        return end(key, "failed", messageOf(error));
      }
      const now = get(key)!;
      // The row holds what this screen sent before: that save went through, so go on from it.
      if (now.tried.some((t) => t.mark === row.mark && (t.mark === null || t.note === row.note))) {
        if (same(now.wanted, { mark: row.mark, note: row.note })) return end(key, "saved", "", row);
        put(key, { ...now, person: row, was: valueOf(row), tried: [] });
        continue;
      }
      const who = row.by ?? "Someone else";
      return end(key, "changed", row.mark === null ? `${who} cleared this mark meanwhile.` : `${who} changed this meanwhile.`, row);
    }
  }
}

export function saveMark(owner: string, branchId: string, date: string, person: DayPerson, wanted: Value) {
  const key = saveKey(owner, branchId, date, person.id);
  const old = get(key);
  if (old?.status === "saving") return put(key, { ...old, wanted });
  put(key, { owner, branchId, date, person, wanted, was: old?.status === "failed" ? old.was : valueOf(person), tried: old?.status === "failed" ? old.tried : [], status: "saving", message: "", seq: 0 });
  void send(key);
}

export function retryMark(key: string) {
  const save = get(key);
  if (save?.status !== "failed") return;
  put(key, { ...save, status: "saving", message: "" });
  void send(key);
}

/** After a day was read (the read began at `started`): what it shows is newer than what ended before it. */
export function settleSaves(owner: string, branchId: string, date: string, started: number, people: DayPerson[]) {
  for (const [key, save] of Object.entries(useMarks.getState().saves)) {
    if (save.owner !== owner || save.branchId !== branchId || save.date !== date || save.status === "saving" || save.seq > started) continue;
    const row = people.find((p) => p.id === save.person.id);
    if (save.status === "saved" || (row && save.status === "failed" && same(row, save.wanted))) put(key, null);
    else if (row) put(key, { ...save, person: row });
  }
}

if (typeof window !== "undefined") {
  window.addEventListener("beforeunload", (event) => {
    const unsaved = Object.values(useMarks.getState().saves).some((s) => s.status === "saving" || s.status === "failed");
    if (unsaved && !sessionHasEnded()) event.preventDefault();
  });
}

export const shiftMonth = (month: string, by: number) => new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)) - 1 + by, 1)).toISOString().slice(0, 7);
export const monthText = (month: string) => new Date(`${month}-01`).toLocaleDateString("en-IN", { timeZone: "UTC", month: "long", year: "numeric" });
export const daysOfMonth = (month: string) =>
  Array.from({ length: Number(shiftDay(`${shiftMonth(month, 1)}-01`, -1).slice(8)) }, (_, i) => `${month}-${String(i + 1).padStart(2, "0")}`);
export const onStaff = (stretches: { from: string; to: string | null }[], day: string) => stretches.some((s) => s.from <= day && (s.to === null || day <= s.to));
/** Who marked, where, and whether it was changed. */
export const markedText = (m: { by: string | null; markedIn: { name: string } | null; changed: boolean }) =>
  [m.by && `Marked by ${m.by}`, m.markedIn && `at ${m.markedIn.name}`, m.changed && "Changed"].filter(Boolean).join(" · ");
