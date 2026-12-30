"use client";

import { useState } from "react";
import { flushSync } from "react-dom";
import { useSearchParams } from "next/navigation";
import { Attendance } from "@/components/feature/attendance/Attendance.tsx";
import { PayMonth } from "@/components/feature/pay/PayMonth.tsx";
import { People } from "@/components/feature/people/People.tsx";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { Sheet } from "@/components/ui/Page.tsx";
import { Tabs } from "@/components/ui/Tabs.tsx";
import { staffTabs, type StaffTab } from "@/lib/nav.ts";
import { ERROR_MESSAGES } from "@/shared/errors.ts";

const LABEL: Record<StaffTab, string> = { attendance: "Attendance", pay: "Pay", people: "People" };
const VIEW = { attendance: Attendance, pay: PayMonth, people: People };

// The menu hides this page without a right to any tab; this covers a typed address.
export default function StaffPage() {
  const { me } = useSession();
  const params = useSearchParams();
  const asked = params.get("tab");
  const [picked, setPicked] = useState<string | null>(asked);
  // The top's "Needs you" leads here from this page too: a new address chooses the tab again.
  const [seen, setSeen] = useState(asked);
  if (seen !== asked) {
    setSeen(asked);
    setPicked(asked);
  }
  const may = staffTabs(me.user);
  const current = may.find((tab) => tab === picked) ?? may[0];
  if (current === undefined) {
    return (
      <Sheet>
        <p role="alert" className="text-[15px] font-medium text-ink">
          {ERROR_MESSAGES.FORBIDDEN}
        </p>
      </Sheet>
    );
  }
  const pick = (tab: StaffTab) => {
    // Each tab draws its own buttons: the focus goes to the new one of the tab chosen.
    flushSync(() => setPicked(tab));
    document.getElementById(`staff-tab-${tab}`)?.focus();
    window.history.replaceState(null, "", `/staff?tab=${tab}`);
  };
  const tabs = may.length > 1 && <Tabs label="Staff" id="staff-tab" options={may.map((tab) => [tab, LABEL[tab]] as const)} value={current} onPick={pick} />;
  const View = VIEW[current];
  // `?person=` opens that one on the People tab: the cash book's way here.
  return <View tabs={tabs} open={params.get("person") ?? undefined} />;
}
