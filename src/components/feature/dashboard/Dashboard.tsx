"use client";

// The shop at a glance: a period and a branch for all the cards, and each person's own choice of cards. On a phone the
// day sits on the frame and the sheet begins with To do; from 1024 px the figures run across the top, then two columns.
import Link from "next/link";
import { Plus } from "lucide-react";
import { useState } from "react";
import { primaryButton, secondaryButton, selectClass } from "@/components/feature/settings/Field.tsx";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { Sheet, useWideOrNull } from "@/components/ui/Page.tsx";
import { PeriodPicker, periodOf, type Period } from "@/components/ui/PeriodPicker.tsx";
import { CARD_NEEDS, CARDS, cardPrefs, type Card } from "@/shared/dashboard-schemas.ts";
import { hasPermission, type PermissionKey } from "@/shared/permissions.ts";
import { todayIn } from "@/shared/stock-rules.ts";
import { CARD_VIEWS } from "./cards.tsx";
import { MyCards } from "./MyCards.tsx";
import { Today } from "./Today.tsx";
import { useCard, type Asked } from "./useCard.ts";
import { allBranches } from "./words.ts";

// The cards in the left column from 1024 px; the others, all in the person's order, are in the right one.
const LEFT: Card[] = ["earned", "days", "categories", "bills"];

// Until the browser says whether the screen is wide, only the empty sheet is drawn: a card that asks the API must not be
// mounted in the phone layout and then thrown away (that asked twice).
export function Dashboard() {
  const wide = useWideOrNull();
  if (wide === null) return <Sheet width="max-w-[1360px]">{null}</Sheet>;
  return <Loaded wide={wide} />;
}

function Loaded({ wide }: { wide: boolean }) {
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
  const anyLine = can("stock.view") || can("consumables.view") || can("assets.view") || can("expense.view") || can("attendance.view") || can("cashbook.close") || can("suppliers.financial") || (can("suppliers.view") && can("items.cost")) || can("customers.view");
  const may = (card: Card) => CARD_NEEDS[card].every(can) && (card !== "attention" || anyLine);
  const prefs = cardPrefs(me.dashboard ?? { hidden: [], order: [...CARDS] });
  const cards = prefs.order.filter(may);
  const unhidden = cards.filter((card) => !prefs.hidden.includes(card));
  // At least one stays, also when rights changed since the choice was made.
  const visible = unhidden.length > 0 ? unhidden : cards.slice(0, 1);

  // Each answer is asked for once, here, and handed down: the strip of the figures and their card share one. A card that
  // is hidden or not allowed asks for nothing.
  const asked: Asked = { period, branch };
  const lifted = {
    figures: useCard("figures", asked, visible.includes("figures")),
    money: useCard("money", asked, visible.includes("money")),
    udhaar: useCard("udhaar", asked, visible.includes("udhaar")),
  };

  // From 1024 px the strip shows what is owed, so that card is left out while the strip has it; when the figures or the
  // card failed, it stays, with its Try again. The drawer's card always stays: the banks are only there.
  const has = (card: "figures" | "udhaar") => lifted[card].data !== null && lifted[card].error === null;
  const shown = visible.filter((card) => !(card === "udhaar" && wide && visible.includes("figures") && has("figures") && has("udhaar")));
  const toDo: Card[] = wide ? [] : shown.filter((card) => card === "attention");
  const rest = shown.filter((card) => !toDo.includes(card) && !(wide && card === "figures"));
  const view = (card: Card) => {
    const { View } = CARD_VIEWS[card];
    return <View key={card} asked={asked} lifted={lifted} visible={visible} />;
  };

  const actions = (
    <>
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
      {/* From 1024 px it stands at the top of every page. */}
      {!wide && can("bill.create") && (
        <Link href="/billing" className={primaryButton}>
          <Plus size={18} aria-hidden />
          New bill
        </Link>
      )}
    </>
  );
  const controls = (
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
  );

  return (
    <>
      {/* On a phone the day is on the frame, above the sheet. */}
      {!wide && <Today asked={{ period: periodOf("today", today), branch }} />}
      <Sheet width="max-w-[1360px]">
        {wide ? (
          <div className="mb-5 flex flex-wrap items-center justify-between gap-x-5 gap-y-3">
            <h1 className="min-w-0 text-[26px] leading-tight font-semibold text-ink [overflow-wrap:anywhere]">Dashboard</h1>
            <div className="flex flex-wrap items-center justify-end gap-2">
              {controls}
              {actions}
            </div>
          </div>
        ) : (
          <h1 className="sr-only">Dashboard</h1>
        )}
        <div className="min-w-0 space-y-5">
          {wide ? (
            <>
              {shown.includes("figures") && view("figures")}
              <div className="grid lg:grid-cols-[1.35fr_1fr] lg:gap-x-11 lg:gap-y-9">
                <div className="min-w-0 lg:space-y-9" data-column="left">
                  {rest.filter((card) => LEFT.includes(card)).map(view)}
                </div>
                <div className="min-w-0 lg:space-y-9" data-column="right">
                  {rest.filter((card) => !LEFT.includes(card)).map(view)}
                </div>
              </div>
            </>
          ) : (
            <>
              {toDo.map(view)}
              <div className="flex flex-wrap items-center gap-2">{actions}</div>
              {controls}
              <div className="space-y-3">{rest.map(view)}</div>
            </>
          )}
        </div>
      </Sheet>
      {choosing && <MyCards prefs={prefs} cards={cards} visible={visible} onClose={() => setChoosing(false)} />}
    </>
  );
}
