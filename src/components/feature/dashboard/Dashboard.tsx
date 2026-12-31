"use client";

// The shop at a glance: a period and a branch for all the cards, and each person's own choice of cards. The figures are the
// dark panel at the head, then what is done most, then what needs someone; from 1024 px in two columns.
import Link from "next/link";
import { HandCoins, PackagePlus, ReceiptText, WalletCards, type LucideIcon } from "lucide-react";
import { useState } from "react";
import { secondaryButton, selectClass } from "@/components/feature/settings/Field.tsx";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { card as cardClass, Sheet, useWideOrNull } from "@/components/ui/Page.tsx";
import { PeriodPicker, periodOf, type Period } from "@/components/ui/PeriodPicker.tsx";
import { CARD_NEEDS, CARDS, cardPrefs, type Card } from "@/shared/dashboard-schemas.ts";
import { hasPermission, type PermissionKey } from "@/shared/permissions.ts";
import { todayIn } from "@/shared/stock-rules.ts";
import { CARD_VIEWS, Hours } from "./cards.tsx";
import { MyCards } from "./MyCards.tsx";
import { mayNeed } from "./Todos.tsx";
import { useCard, type Asked } from "./useCard.ts";
import { allBranches } from "./words.ts";

// The cards in the left column from 1024 px; the others, all in the person's order, are in the right one.
const LEFT: Card[] = ["earned", "days", "categories", "bills"];

// What is done most, a press away: all that one may do on a computer, the first two on a phone.
const SHORTCUTS: { needs: PermissionKey; also?: PermissionKey; href: string; label: string; tone: string; Icon: LucideIcon }[] = [
  { needs: "bill.create", href: "/billing", label: "New bill", tone: "bg-[#dcebfa] text-[#1d5fa8] dark:bg-[#1b3450] dark:text-[#a9cdf5]", Icon: ReceiptText },
  { needs: "stock.in", also: "stock.view", href: "/stock?do=in", label: "Stock in", tone: "bg-[#dff0d9] text-[#2d6b2a] dark:bg-[#20381f] dark:text-[#a5d89d]", Icon: PackagePlus },
  { needs: "credit.receive", href: "/customers?tab=udhaar", label: "Receive udhaar", tone: "bg-[#ffedc2] text-[#6b4700] dark:bg-[#43330f] dark:text-[#ffd67a]", Icon: HandCoins },
  { needs: "expense.create", href: "/expenses?do=add", label: "Add expense", tone: "bg-[#f7dcea] text-[#97346a] dark:bg-[#452337] dark:text-[#f3b0d2]", Icon: WalletCards },
];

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
  const may = (card: Card) => CARD_NEEDS[card].every(can) && (card !== "attention" || mayNeed(me.user));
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

  // The panel shows what is owed, so that card is left out while the panel has it; when the figures or the
  // card failed, it stays, with its Try again. The drawer's card always stays: the banks are only there.
  const has = (card: "figures" | "udhaar") => lifted[card].data !== null && lifted[card].error === null;
  const shown = visible.filter((card) => !(card === "udhaar" && visible.includes("figures") && has("figures") && has("udhaar")));
  // On a phone what needs someone comes before the other cards, wherever the person put it.
  const needs = !wide && shown.includes("attention");
  const rest = shown.filter((card) => card !== "figures" && !(needs && card === "attention"));
  const onPanel = shown.includes("figures");
  const controls = (
    <>
      {me.branches.length >= 2 && (
        <select aria-label="Branch" value={branch} onChange={(e) => setBranch(e.target.value)} className={onPanel ? "min-h-11 max-w-40 rounded-chip bg-white/8 pr-9 pl-3 font-semibold text-ink" : `${selectClass} sm:w-64!`}>
          <option value="">{allBranches(me.user.role)}</option>
          {me.branches.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name}
            </option>
          ))}
        </select>
      )}
      <PeriodPicker value={period} today={today} onChange={setPeriod} look={!onPanel ? "switch" : wide ? "buttons" : "list"} />
    </>
  );
  const view = (card: Card) => {
    const { View } = CARD_VIEWS[card];
    return <View key={card} asked={asked} lifted={lifted} visible={visible} controls={controls} />;
  };
  const shortcuts = SHORTCUTS.filter((s) => can(s.needs) && (!s.also || can(s.also))).slice(0, wide ? 4 : 2);
  const quick = shortcuts.length > 0 && (
    <nav aria-label="Shortcuts" className="grid auto-cols-fr grid-flow-col gap-3 lg:gap-4">
      {shortcuts.map(({ href, label, tone, Icon }) => (
        <Link key={href} href={href} className={`${cardClass} press p-3.5! font-semibold text-ink`}>
          <span aria-hidden className={`${tone} grid size-11 place-items-center rounded-[13px]`}>
            <Icon size={22} />
          </span>
          <span className="mt-2.5 block leading-tight">{label}</span>
        </Link>
      ))}
    </nav>
  );

  return (
    <>
      <Sheet width="max-w-[1360px]">
        <div className="min-w-0 space-y-3 lg:space-y-[18px]">
          {onPanel ? view("figures") : <div className="flex flex-wrap items-end justify-between gap-3">{controls}</div>}
          {wide ? (
            <div className="grid grid-cols-[1.35fr_1fr] gap-x-4">
              <div className="min-w-0 space-y-4" data-column="left">
                {quick}
                {rest.filter((card) => LEFT.includes(card)).map(view)}
              </div>
              <div className="min-w-0 space-y-4" data-column="right">
                {rest.filter((card) => !LEFT.includes(card)).map(view)}
              </div>
            </div>
          ) : (
            <>
              {quick}
              {needs && view("attention")}
              <Hours asked={{ period: periodOf("today", today), branch }} />
              {rest.map(view)}
            </>
          )}
          <button
            type="button"
            aria-haspopup="dialog"
            onClick={(event) => {
              event.currentTarget.focus(); // the dialog gives it back here
              setChoosing(true);
            }}
            className={`${secondaryButton} mx-auto`}
          >
            My cards
          </button>
        </div>
      </Sheet>
      {choosing && <MyCards prefs={prefs} cards={cards} visible={visible} onClose={() => setChoosing(false)} />}
    </>
  );
}
