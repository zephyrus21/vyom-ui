"use client";

import { useState, type ReactNode } from "react";
import { CalendarDays, ChevronLeft } from "lucide-react";
import { secondaryButton } from "@/components/feature/settings/Field.tsx";
import { Page, useWide } from "@/components/ui/Page.tsx";
import { Day } from "./Day.tsx";
import { Month } from "./Month.tsx";

// The day first. The month lies below it on a wide screen, and is a second view on a phone.
export function Attendance({ tabs }: { tabs?: ReactNode }) {
  const wide = useWide();
  const [view, setView] = useState<"day" | "month">("day");
  const month = !wide && view === "month";
  return (
    <Page title="Staff">
      <div className="min-w-0 space-y-4">
        {tabs}
        {!wide && (
          <button type="button" onClick={(e) => (e.currentTarget.focus(), setView(month ? "day" : "month"))} className={`${secondaryButton} w-full sm:w-auto`}>
            {month ? <ChevronLeft size={18} aria-hidden /> : <CalendarDays size={18} aria-hidden />}
            {month ? "Day" : "Month"}
          </button>
        )}
        {/* Hidden, not gone: the day chosen stays. */}
        <div hidden={month}>
          <Day hidden={month} />
        </div>
        {(wide || month) && <Month />}
      </div>
    </Page>
  );
}
