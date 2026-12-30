import type { LucideIcon } from "lucide-react";
import { card } from "@/components/ui/Page.tsx";

/** A list whose rows are cards of their own on the grey. */
export const rowList = "@container space-y-[11px]";
/** A card that can be pressed, under the mouse: its outline darkens. A grey on it would be lost against the grey page. */
export const cardHover = "transition-shadow has-[button:hover]:ring-ink/35";
/** A row's card; the one that is open beside the list is outlined. */
export const rowCard = `${card} p-1! ${cardHover} has-[[aria-current]]:ring-2 has-[[aria-current]]:ring-primary-ink!`;
/** What is pressed in it: its icon, then its words. */
export const rowButton = "flex min-h-11 w-full items-center gap-3 rounded-[14px] px-2.5 py-2.5 text-left";
/** For a pressable line of a list inside a card: the grey under the mouse is a little wider than its words. */
export const lineHover = "-mx-2 w-[calc(100%+16px)] rounded-xl px-2 hover:bg-ink/5";

/** What a row is, in a square of the shop's tint or of its category's colour. */
export function RowIcon({ icon: Icon, tone = "bg-tint text-primary-ink" }: { icon: LucideIcon; tone?: string }) {
  return (
    <span aria-hidden className={`${tone} grid size-[46px] shrink-0 place-items-center rounded-[13px]`}>
      <Icon size={21} />
    </span>
  );
}
