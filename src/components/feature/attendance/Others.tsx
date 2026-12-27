"use client";

import { useEffect, useState } from "react";
import type { z } from "zod";
import { inputClass, secondaryButton } from "@/components/feature/settings/Field.tsx";
import { RetryNotice } from "@/components/feature/stock/RetryNotice.tsx";
import { api, messageOf } from "@/lib/api.ts";
import type { attendanceOthersResponse } from "@/shared/attendance-schemas.ts";

export type Other = z.infer<typeof attendanceOthersResponse>["people"][number];

// People of other branches who were on the staff that day: names and branches, nothing else.
export function Others({ date, shown, onPick }: { date: string; shown: ReadonlyMap<string, unknown>; onPick: (other: Other) => void }) {
  const [search, setSearch] = useState("");
  const [found, setFound] = useState<Other[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let newest = true;
    api<z.infer<typeof attendanceOthersResponse>>("GET", `/attendance/others?date=${date}&search=${encodeURIComponent(search.trim())}`).then(
      (answer) => newest && (setFound(answer.people), setError(null)),
      (failed: unknown) => newest && setError(messageOf(failed)),
    );
    return () => {
      newest = false;
    };
  }, [date, search, attempt]);
  const people = found?.filter((p) => !shown.has(p.id));
  return (
    <div className="space-y-2">
      <input type="search" aria-label="Search people of other branches" value={search} onChange={(e) => setSearch(e.target.value)} maxLength={80} placeholder="Search by name" autoComplete="off" autoFocus className={`${inputClass} sm:!w-96`} />
      {error !== null && <RetryNotice message={error} onRetry={() => setAttempt((n) => n + 1)} />}
      {error === null && people?.length === 0 && <p className="text-[14px] text-ink-muted">No one found.</p>}
      <ul className="flex flex-wrap gap-2">
        {people?.map((p) => (
          <li key={p.id} className="min-w-0 max-w-full">
            <button type="button" onClick={() => onPick(p)} className={`${secondaryButton} max-w-full [overflow-wrap:anywhere]`}>
              <span className="min-w-0">{`${p.name}, ${p.home.name}`}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
