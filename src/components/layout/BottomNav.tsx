"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { Ellipsis } from "lucide-react";
import { useWaiting } from "@/components/feature/expenses/waiting.ts";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { fitMenu, navItems } from "@/lib/nav.ts";
import { ICONS } from "./icons.ts";
import { MoreDialog, Waiting } from "./TopMenu.tsx";

const place = (active: boolean) =>
  `relative flex min-h-11 min-w-0 flex-1 flex-col items-center gap-1 rounded-xl py-1.5 text-[12px] leading-4 ${active ? "font-semibold text-primary-ink" : "font-medium text-ink-muted"}`;

// Phones only: the top menu takes over from this bar at the large breakpoint. Its height is fixed, because pages hold
// things just above it (bottom-[75px]).
export function BottomNav() {
  const { me } = useSession();
  const pathname = usePathname();
  const waiting = useWaiting();
  const [open, setOpen] = useState(false);
  const { shown, more } = fitMenu(navItems(me.user), 5);
  const inMore = more.some((item) => item.href === pathname);

  return (
    <nav aria-label="Main" className="sticky bottom-0 z-30 flex h-[75px] shrink-0 border-t border-line bg-panel px-1 pb-3 pt-1.5 lg:hidden">
      {shown.map((item) => {
        const active = pathname === item.href;
        const Icon = ICONS[item.key];
        return (
          <Link key={item.key} href={item.href} aria-current={active ? "page" : undefined} className={place(active)}>
            {Icon && <Icon size={23} strokeWidth={1.8} aria-hidden />}
            {item.label}
            <Waiting count={item.key === "expenses" ? waiting : 0} className="absolute right-1 top-0" />
          </Link>
        );
      })}
      {more.length > 0 && (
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
          <Waiting count={more.some((item) => item.key === "expenses") ? waiting : 0} className="absolute right-1 top-0" />
        </button>
      )}
      {open && <MoreDialog items={more} onClose={() => setOpen(false)} />}
    </nav>
  );
}
