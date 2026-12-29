"use client";

// The shop at a glance: a period and a branch for all the cards, and each person's own choice of cards.
import { useState } from "react";
import { secondaryButton, selectClass } from "@/components/feature/settings/Field.tsx";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { Page } from "@/components/ui/Page.tsx";
import { PeriodPicker, periodOf, type Period } from "@/components/ui/PeriodPicker.tsx";
import { CARD_NEEDS, CARDS, cardPrefs, type Card } from "@/shared/dashboard-schemas.ts";
import { hasPermission, type PermissionKey } from "@/shared/permissions.ts";
import { todayIn } from "@/shared/stock-rules.ts";
import { CARD_VIEWS } from "./cards.tsx";
import { MyCards } from "./MyCards.tsx";
import { allBranches } from "./words.ts";

export function Dashboard() {
  const { me } = useSession();
  const today = todayIn(me.shop.timezone);
  const [picked, setPeriod] = useState<Period>(() => periodOf("today", today));
  // "Today", "7 days" and "Month" move with the day, also in a page left open over midnight.
  const period = picked.kind === "other" ? picked : periodOf(picked.kind, today);
  const [chosen, setBranch] = useState("");
  const [choosing, setChoosing] = useState(false);
  const branch = me.branches.some((b) => b.id === chosen) ? chosen : "";

  const can = (key: PermissionKey) => hasPermission(me.user, key);
  // Without a right to any of its lines "Needs attention" could only claim what it cannot know.
  const anyLine = can("stock.view") || can("consumables.view") || can("assets.view") || can("expense.view") || can("attendance.view") || can("cashbook.close") || can("suppliers.financial") || (can("suppliers.view") && can("items.cost"));
  const may = (card: Card) => CARD_NEEDS[card].every(can) && (card !== "attention" || anyLine);
  const prefs = cardPrefs(me.dashboard ?? { hidden: [], order: [...CARDS] });
  const cards = prefs.order.filter(may);
  const unhidden = cards.filter((card) => !prefs.hidden.includes(card));
  // At least one stays, also when rights changed since the choice was made.
  const visible = unhidden.length > 0 ? unhidden : cards.slice(0, 1);

  return (
    <Page
      title="Dashboard"
      actions={
        <button
          type="button"
          aria-haspopup="dialog"
          onClick={(event) => {
            event.currentTarget.focus(); // the dialog gives it back here
            setChoosing(true);
          }}
          className={secondaryButton}
        >
          My cards
        </button>
      }
    >
      <div className="min-w-0 space-y-5">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <PeriodPicker value={period} today={today} onChange={setPeriod} />
          {me.branches.length >= 2 && (
            <select aria-label="Branch" value={branch} onChange={(e) => setBranch(e.target.value)} className={`${selectClass} !rounded-full sm:!w-64`}>
              <option value="">{allBranches(me.user.role)}</option>
              {me.branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          )}
        </div>
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2 lg:gap-4">
          {visible.map((card) => {
            const { View } = CARD_VIEWS[card];
            return <View key={card} asked={{ period, branch }} />;
          })}
        </div>
      </div>
      {choosing && <MyCards prefs={prefs} cards={cards} visible={visible} onClose={() => setChoosing(false)} />}
    </Page>
  );
}
