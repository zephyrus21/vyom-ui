"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { Ellipsis } from "lucide-react";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { bottomMenu, menuLabel, type NavItem } from "@/lib/nav.ts";
import { ICONS } from "./icons.ts";
import { ScanButton } from "./ScanButton.tsx";
import { Counts, MoreDialog } from "./SideMenu.tsx";
import { canFind, FindDialog } from "./Search.tsx";

const place = (active: boolean) =>
  `on-dark relative flex min-h-11 min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-xl text-[13px] leading-4 font-medium ${active ? "text-white" : "text-white/75"}`;
const mark = <span aria-hidden className="absolute top-0 h-[3px] w-[18px] rounded-full bg-glow" />;

// Phones only: the side menu takes over from this dock at the large breakpoint. Its height is fixed, because pages hold
// things just above it (--dock).
export function BottomNav() {
  const { me } = useSession();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [finding, setFinding] = useState(false);
  const searching = canFind(me.user);
  const { shown, more } = bottomMenu(me.user, searching);
  const openFind = () => {
    setOpen(false);
    setFinding(true);
  };
  const inMore = more.some((item) => item.href === pathname);
  const links = (items: NavItem[]) =>
    items.map((item) => {
      const active = pathname === item.href;
      const Icon = ICONS[item.key];
      return (
        <Link key={item.key} href={item.href} aria-current={active ? "page" : undefined} className={place(active)}>
          {active && mark}
          {Icon && <Icon size={23} strokeWidth={1.8} aria-hidden />}
          {menuLabel(item)}
          <Counts keys={[item.key]} className="absolute left-1/2 top-1 ml-2" />
        </Link>
      );
    });

  return (
    // Over the page, whose last lines are seen beside it; what lies under it can't be pressed.
    <div className="sticky bottom-0 z-30 h-[var(--dock)] shrink-0 bg-linear-to-t from-surface from-60% to-transparent px-3 pb-[max(12px,env(safe-area-inset-bottom))] has-[[role=dialog]]:z-50 lg:hidden">
      <nav aria-label="Main" className="flex h-full items-stretch rounded-3xl bg-deep px-1.5 shadow-lg">
        {links(shown.slice(0, 2))}
        <ScanButton className="mx-1 -mt-5 size-[68px]" />
        {links(shown.slice(2))}
        {(more.length > 0 || searching) && (
          <button
            type="button"
            aria-haspopup="dialog"
            aria-current={inMore ? "true" : undefined}
            onClick={(event) => {
              event.currentTarget.focus();
              setOpen(true);
            }}
            className={place(inMore)}
          >
            {inMore && mark}
            <Ellipsis size={23} strokeWidth={1.8} aria-hidden />
            More
            <Counts keys={more.map((item) => item.key)} className="absolute left-1/2 top-1 ml-2" />
          </button>
        )}
      </nav>
      {open && <MoreDialog items={more} onClose={() => setOpen(false)} onFind={searching ? openFind : undefined} />}
      {finding && <FindDialog onClose={() => setFinding(false)} />}
    </div>
  );
}
