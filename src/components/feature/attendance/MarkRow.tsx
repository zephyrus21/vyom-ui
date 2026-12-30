"use client";

import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { Avatar } from "@/components/feature/customers/Avatar.tsx";
import { card } from "@/components/ui/Page.tsx";
import { flushSync } from "react-dom";
import { primaryButton, secondaryButton, inputClass } from "@/components/feature/settings/Field.tsx";
import { MARK_TONE, MARKS, markedText, type Mark, type DayPerson, type Save, type Value } from "@/lib/attendance.ts";
import { MARK_TEXT } from "@/lib/staff.ts";

const small = "press min-h-11 rounded-control bg-ink/5 px-4 text-[14px] font-medium text-ink";
const quiet = "min-h-11 px-2 text-[14px] font-medium text-ink-muted underline decoration-line underline-offset-4 hover:text-ink";
// The mark chosen is filled, so a glance down the list tells the day.
const CHOSEN: Record<Mark, string> = { present: "bg-success text-panel", half: "bg-warn-bg text-warn", off: "bg-danger text-panel", holiday: "bg-ink-muted text-panel" };
const wrap = "[overflow-wrap:anywhere]";

// One person on one day. A tap on a mark saves at once; the arrow keys only move.
export function MarkRow({
  person,
  value,
  save,
  branchId,
  may,
  onSave,
  onRetry,
  onDiscard,
}: {
  person: DayPerson;
  value: Value;
  save?: Save;
  branchId: string;
  may: boolean;
  onSave: (wanted: Value) => void;
  onRetry: () => void;
  onDiscard: () => void;
}) {
  const [note, setNote] = useState<string | null>(null); // the note being typed
  const [at, setAt] = useState<number | null>(null);
  const marks = useRef<HTMLDivElement>(null);
  const noteButton = useRef<HTMLButtonElement>(null);
  const editable = may && person.mayChange;
  const stop = at ?? Math.max(0, value.mark ? MARKS.indexOf(value.mark) : 0);
  const unsaved = save?.status === "saving" || save?.status === "failed";

  // A button that goes away gives the focus to the marks.
  const toMarks = () => marks.current?.querySelector("button")?.focus();
  const arrows = (e: KeyboardEvent) => {
    const by = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
    if (by === 0) return;
    e.preventDefault();
    const all = [...marks.current!.querySelectorAll("button")];
    const next = (all.indexOf(document.activeElement as HTMLButtonElement) + by + all.length) % all.length;
    setAt(next);
    all[next].focus();
  };
  const closeNote = () => {
    flushSync(() => setNote(null));
    noteButton.current?.focus();
  };

  // A note still being typed stays on the screen; when the row goes (another day, tab or branch) it is saved.
  const saveNote = () => {
    if (note !== null && note.trim() !== value.note) onSave({ mark: value.mark, note: note.trim() });
  };
  const leaving = useRef(saveNote);
  useEffect(() => {
    leaving.current = saveNote;
  });
  useEffect(() => () => leaving.current(), []);

  const about = unsaved ? "" : markedText(person);
  return (
    <li data-person={person.id} className={`${card} grid gap-x-5 gap-y-2.5 px-3.5! py-3! lg:grid-cols-[minmax(0,1fr)_minmax(0,27rem)] lg:items-center`}>
      <div className="flex min-w-0 items-center gap-3">
      <Avatar id={person.id} name={person.name} />
      <div className={`min-w-0 flex-1 ${wrap}`}>
        <p className="text-[17px] leading-tight font-semibold text-ink">
          {person.name}
          {person.kind === "daily" && <span className="ml-2 text-sm font-normal text-ink-muted">daily</span>}
        </p>
        <p className="num text-sm text-ink-muted">
          {[person.home.branchId !== branchId && `of ${person.home.name}`, person.daysOff && `Days off: ${person.daysOff.used} of ${person.daysOff.paid} used`, about].filter(Boolean).join(" · ")}
        </p>
        {editable && value.mark === null && (
          <p className="flex items-center gap-1.5 text-sm font-semibold text-ink">
            <span aria-hidden className="h-2 w-2 rounded-full bg-danger" />
            Not marked yet
          </p>
        )}
        {value.note !== "" && <p className="text-sm text-ink">{value.note}</p>}
      </div>
      </div>
      <div className="min-w-0 space-y-2">
        {editable ? (
          <div ref={marks} role="group" aria-label={`Attendance of ${person.name}`} onKeyDown={arrows} className="grid grid-cols-4 rounded-control bg-ink/5 p-1">
            {MARKS.map((mark, i) => (
              <button
                key={mark}
                type="button"
                tabIndex={i === stop ? 0 : -1}
                aria-pressed={value.mark === mark}
                onClick={(e) => {
                  e.currentTarget.focus();
                  setAt(i);
                  if (value.mark !== mark) onSave({ mark, note: value.note });
                }}
                className={`min-h-11 min-w-0 rounded-segment px-1 text-[14px] ${value.mark === mark ? `${CHOSEN[mark]} font-bold` : "font-medium text-ink hover:bg-ink/5"}`}
              >
                {MARK_TEXT[mark]}
              </button>
            ))}
          </div>
        ) : (
          <p className="flex flex-wrap items-center gap-2 text-[14px]">
            <span className={`rounded-tag px-3 py-1 font-bold ${value.mark ? MARK_TONE[value.mark] : "bg-ink/5 text-ink"}`}>{value.mark ? MARK_TEXT[value.mark] : "Not marked"}</span>
            {may && <span className="text-ink-muted">This mark can&apos;t be changed from this branch.</span>}
          </p>
        )}
        {save?.status === "saving" && (
          <p role="status" className="text-sm text-ink-muted">
            Saving…
          </p>
        )}
        {(save?.status === "failed" || save?.status === "changed") && (
          <div className="flex flex-wrap items-center gap-2">
            <p role="alert" className={`min-w-0 rounded-[12px] bg-warn-bg px-3 py-1.5 text-[14px] font-semibold text-warn ${wrap}`}>{`Not saved. ${save.message}`}</p>
            {save.status === "failed" && (
              <>
                <button type="button" onClick={() => (onRetry(), toMarks())} className={small}>
                  Try again
                </button>
                <button type="button" onClick={() => (onDiscard(), toMarks())} className={small}>
                  Discard
                </button>
              </>
            )}
          </div>
        )}
        {editable && value.mark !== null && note === null && (
          <div className="flex flex-wrap justify-end gap-2">
            <button ref={noteButton} type="button" onClick={() => setNote(value.note)} className={quiet}>
              {value.note === "" ? "Add note" : "Change note"}
            </button>
            <button type="button" onClick={() => (onSave({ mark: null, note: "" }), toMarks())} className={quiet}>
              Clear
            </button>
          </div>
        )}
        {editable && note !== null && (
          <form
            className="flex flex-wrap items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              saveNote();
              closeNote();
            }}
            onKeyDown={(e) => e.key === "Escape" && closeNote()}
          >
            <label htmlFor={`note-${person.id}`} className="sr-only">{`Note for ${person.name}`}</label>
            <input id={`note-${person.id}`} value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} autoComplete="off" autoFocus placeholder="Note" className={`${inputClass} !w-full`} />
            <button type="submit" className={`${primaryButton} flex-1`}>
              Save
            </button>
            <button type="button" onClick={closeNote} className={`${secondaryButton} flex-1`}>
              Cancel
            </button>
          </form>
        )}
      </div>
    </li>
  );
}
