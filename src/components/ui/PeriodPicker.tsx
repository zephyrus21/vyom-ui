"use client";

import { useId, useState } from "react";
import { labelClass } from "@/components/feature/settings/Field.tsx";
import { Switch } from "./Tabs.tsx";

export type PeriodKind = "today" | "week" | "month" | "other";
/** `from` and `to` are days, "YYYY-MM-DD", both counted. */
export type Period = { kind: PeriodKind; from: string; to: string };

const DAY = 86_400_000;
const KINDS = [["today", "Today"], ["week", "7 days"], ["month", "Month"], ["other", "Other"]] as const;

/** The dates of a choice on `today`. "other" starts from the dates that are chosen now. */
export function periodOf(kind: PeriodKind, today: string, now?: Period): Period {
  if (kind === "today") return { kind, from: today, to: today };
  if (kind === "week") return { kind, from: new Date(Date.parse(today) - 6 * DAY).toISOString().slice(0, 10), to: today };
  if (kind === "month") return { kind, from: `${today.slice(0, 7)}-01`, to: today };
  return { kind, from: now?.from ?? today, to: now?.to ?? today };
}

// Why the API would refuse these dates, or nothing.
function problem(from: string, to: string): string | null {
  if (!from || !to) return "Choose both days.";
  if (from > to) return "The first day is after the last one.";
  return (Date.parse(to) - Date.parse(from)) / DAY + 1 > 366 ? "Choose 366 days or fewer." : null;
}

/** Today, 7 days, Month, or two days of one's own. `onChange` gets only periods that can be asked for. */
export function PeriodPicker({ value, today, onChange, look = "switch" }: {
  value: Period;
  today: string;
  onChange: (value: Period) => void;
  /** On the dashboard's dark panel: a button for each on a computer, one list on a phone. */
  look?: "switch" | "buttons" | "list";
}) {
  const id = useId();
  // Dates being typed that cannot be asked for yet.
  const [draft, setDraft] = useState<{ from: string; to: string } | null>(null);
  const dates = draft ?? value;
  const wrong = draft && problem(draft.from, draft.to);
  const type = (key: "from" | "to", day: string) => {
    const next = { from: dates.from, to: dates.to, [key]: day };
    if (problem(next.from, next.to)) return setDraft(next);
    setDraft(null);
    onChange({ kind: "other", ...next });
  };
  const pick = (kind: PeriodKind) => {
    setDraft(null);
    onChange(periodOf(kind, today, value));
  };
  return (
    <div className={`flex min-w-0 flex-wrap items-end gap-x-4 gap-y-3 ${look === "switch" ? "max-sm:w-full" : look === "buttons" ? "justify-end" : ""}`}>
      {look === "list" ? (
        <select aria-label="Period" value={value.kind} onChange={(e) => pick(e.target.value as PeriodKind)} className="ml-auto min-h-11 rounded-chip bg-white/8 pr-9 pl-3 font-semibold text-ink">
          {KINDS.map(([kind, text]) => (
            <option key={kind} value={kind}>
              {text}
            </option>
          ))}
        </select>
      ) : look === "buttons" ? (
        <div role="group" aria-label="Period" className="flex gap-[7px]">
          {KINDS.map(([kind, text]) => (
            <button key={kind} type="button" aria-pressed={value.kind === kind} onClick={() => pick(kind)} className="press min-h-11 rounded-chip bg-white/8 px-[15px] font-semibold text-white aria-pressed:bg-white aria-pressed:text-black">
              {text}
            </button>
          ))}
        </div>
      ) : (
        <Switch label="Period" options={KINDS} value={value.kind} onPick={pick} className="w-full sm:w-auto" />
      )}
      {value.kind === "other" && (
        <div className="grid w-full grid-cols-2 gap-2 sm:w-auto">
          {(["from", "to"] as const).map((key) => (
            <div key={key} className="min-w-0">
              <label htmlFor={`${id}-${key}`} className={labelClass}>
                {key === "from" ? "From" : "To"}
              </label>
              <input id={`${id}-${key}`} type="date" max={today} value={dates[key]} onChange={(e) => type(key, e.target.value)} aria-invalid={wrong ? true : undefined} className="aria-invalid:border-danger" />
            </div>
          ))}
        </div>
      )}
      {wrong && (
        <p role="alert" className="w-full text-sm font-medium text-ink">
          {wrong}
        </p>
      )}
    </div>
  );
}
