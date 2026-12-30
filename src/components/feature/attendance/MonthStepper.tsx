"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { monthText, shiftMonth } from "@/lib/attendance.ts";

export const step = "press flex h-11 w-11 shrink-0 items-center justify-center rounded-control bg-ink/5 text-ink aria-disabled:opacity-50";

export function MonthStepper({ month, first = "", last, onPick }: { month: string; first?: string; last: string; onPick: (month: string) => void }) {
  return (
    <div className="flex items-center justify-between gap-2 sm:justify-start">
      <button type="button" aria-label="Earlier month" aria-disabled={month <= first} onClick={() => month > first && onPick(shiftMonth(month, -1))} className={step}>
        <ChevronLeft size={18} aria-hidden />
      </button>
      <h2 aria-live="polite" className="min-w-32 text-center font-semibold text-ink">
        {monthText(month)}
      </h2>
      <button type="button" aria-label="Later month" aria-disabled={month >= last} onClick={() => month < last && onPick(shiftMonth(month, 1))} className={step}>
        <ChevronRight size={18} aria-hidden />
      </button>
    </div>
  );
}
