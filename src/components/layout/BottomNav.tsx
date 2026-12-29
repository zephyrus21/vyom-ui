"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { Ellipsis } from "lucide-react";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { fitMenu, navItems } from "@/lib/nav.ts";
import { ICONS } from "./icons.ts";
import { Counts, MoreDialog } from "./SideMenu.tsx";
import { canFind, FindDialog } from "./Search.tsx";

const place = (active: boolean) =>
  `relative flex min-h-11 min-w-0 flex-1 flex-col items-center gap-1 rounded-xl py-1.5 text-[12px] leading-4 ${active ? "font-semibold text-primary-ink" : "font-medium text-ink-muted"}`;

// Phones only: the side menu takes over from this bar at the large breakpoint. Its height is fixed, because pages hold
// things just above it (bottom-[75px]).
export function BottomNav() {
  const { me } = useSession();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [finding, setFinding] = useState(false);
  const searching = canFind(me.user);
  // With the search, More is always in the bar, and its first entry is the search: four places and More.
  const all = navItems(me.user);
  const { shown, more } = searching ? { shown: all.slice(0, 4), more: all.slice(4) } : fitMenu(all, 5);
  const openFind = () => {
    setOpen(false);
    setFinding(true);
  };
  const inMore = more.some((item) => item.href === pathname);

  return (
    <nav aria-label="Main" className="sticky bottom-0 z-30 has-[[role=dialog]]:z-50 flex h-[75px] shrink-0 border-t border-line bg-panel px-1 pb-3 pt-1.5 lg:hidden">
      {shown.map((item) => {
        const active = pathname === item.href;
        const Icon = ICONS[item.key];
        return (
          <Link key={item.key} href={item.href} aria-current={active ? "page" : undefined} className={place(active)}>
            {Icon && <Icon size={23} strokeWidth={1.8} aria-hidden />}
            {/* The dashboard is the day here; its page keeps the name Dashboard. */}
            {item.key === "dashboard" ? "Today" : item.label}
            <Counts keys={[item.key]} className="absolute left-1/2 top-0 ml-2" />
          </Link>
        );
      })}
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
          <Ellipsis size={23} strokeWidth={1.8} aria-hidden />
          More
          <span className="absolute left-1/2 top-0 ml-2 flex gap-0.5">
            <Counts keys={more.map((item) => item.key)} />
          </span>
        </button>
      )}
      {open && <MoreDialog items={more} onClose={() => setOpen(false)} onFind={searching ? openFind : undefined} />}
      {finding && <FindDialog onClose={() => setFinding(false)} />}
    </nav>
  );
}
