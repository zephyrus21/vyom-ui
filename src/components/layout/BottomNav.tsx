"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { navItems } from "@/lib/nav.ts";
import { ICONS } from "./Sidebar.tsx";

// Phones only: the sidebar takes over from this bar at the large breakpoint.
export function BottomNav() {
  const { me } = useSession();
  const pathname = usePathname();

  return (
    <nav aria-label="Main" className="sticky bottom-0 z-30 flex border-t border-line bg-panel px-2 pb-3 pt-2 lg:hidden">
      {navItems(me.user).map((item) => {
        const active = pathname === item.href;
        const Icon = ICONS[item.key];
        return (
          <Link
            key={item.key}
            href={item.href}
            aria-current={active ? "page" : undefined}
            className={`flex flex-1 flex-col items-center gap-1 rounded-xl py-1.5 text-[11px] font-bold ${
              active ? "text-ink" : "text-ink-light"
            }`}
          >
            {Icon && <Icon size={21} strokeWidth={1.9} aria-hidden className={active ? "text-primary" : undefined} />}
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}
