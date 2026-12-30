"use client";

import { useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { flushSync } from "react-dom";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { Page } from "@/components/ui/Page.tsx";
import { Switch } from "@/components/ui/Tabs.tsx";
import { shiftDay, weekday } from "@/lib/attendance.ts";
import { dayText } from "@/lib/receipt-text.ts";
import { todayIn } from "@/shared/stock-rules.ts";
import { Day } from "./Day.tsx";
import { Month } from "./Month.tsx";
import { MonthStepper, step } from "./MonthStepper.tsx";

// One thing at a time: a day to mark, or a month to look back on.
export function Attendance({ tabs }: { tabs?: ReactNode }) {
  const { me } = useSession();
  const today = todayIn(me.shop.timezone);
  const [view, setView] = useState<"day" | "month">("day");
  const [date, setDate] = useState(today);
  const [month, setMonth] = useState(today.slice(0, 7));
  const go = (to: string) => {
    setDate(to);
    setMonth(to.slice(0, 7));
  };
  const open = (day: string) => {
    flushSync(() => {
      go(day);
      setView("day");
    });
    document.getElementById("attendance-day")?.focus(); // the button pressed went with the month
  };
  return (
    <Page tabs={tabs}>
      <div className="min-w-0 space-y-[11px]">
        <div className="space-y-[11px]">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
          <Switch label="View" id="attendance" options={[["day", "Day"], ["month", "Month"]]} value={view} onPick={setView} className="w-full sm:w-52" />
          {view === "day" ? (
            <div className="flex w-full items-center justify-between gap-2 sm:w-auto">
              <button type="button" aria-label="Previous day" onClick={() => go(shiftDay(date, -1))} className={step}>
                <ChevronLeft size={18} aria-hidden />
              </button>
              {/* The browser's own date field lies unseen over the words, and opens its calendar at a tap. */}
              <div className="relative flex min-h-11 min-w-0 flex-1 items-center justify-center text-center sm:min-w-56 sm:flex-none rounded-control px-3 font-semibold text-ink focus-within:ring-2 focus-within:ring-ink hover:bg-ink/5">
                <span aria-hidden>{`${date === today ? "Today, " : ""}${weekday(date).slice(0, 3)} ${dayText(date)}`}</span>
                <input
                  type="date"
                  aria-label="Date"
                  value={date}
                  max={today}
                  onClick={(e) => e.currentTarget.showPicker?.()}
                  onChange={(e) => e.target.value && e.target.value <= today && go(e.target.value)}
                  className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                />
              </div>
              <button type="button" aria-label="Next day" aria-disabled={date >= today} onClick={() => date < today && go(shiftDay(date, 1))} className={step}>
                <ChevronRight size={18} aria-hidden />
              </button>
            </div>
          ) : (
            <div className="w-full sm:w-auto">
              <MonthStepper month={month} last={today.slice(0, 7)} onPick={setMonth} />
            </div>
          )}
        </div>
        {/* Hidden, not gone: a note being typed stays. */}
        <div hidden={view === "month"}>
          <Day date={date} onDate={go} hidden={view === "month"} />
        </div>
        {view === "month" && <Month month={month} onDay={open} />}
        </div>
      </div>
    </Page>
  );
}
