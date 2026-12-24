"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { Ellipsis } from "lucide-react";
import { useWaiting } from "@/components/feature/expenses/waiting.ts";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { Modal } from "@/components/ui/Modal.tsx";
import { navItems, phoneMenu } from "@/lib/nav.ts";
import { ICONS } from "./Sidebar.tsx";

const place = (active: boolean) =>
  `relative flex min-h-11 min-w-0 flex-1 flex-col items-center gap-1 rounded-xl py-1.5 text-[11px] font-bold ${active ? "text-ink" : "text-ink-light"}`;

function Waiting({ count, className }: { count: number; className: string }) {
  if (count <= 0) return null;
  return (
    <span aria-label={`${count} waiting for approval`} className={`num rounded-full bg-warn-bg px-1.5 text-[11px] font-bold text-warn ${className}`}>
      {count}
    </span>
  );
}

// Phones only: the sidebar takes over from this bar at the large breakpoint.
export function BottomNav() {
  const { me } = useSession();
  const pathname = usePathname();
  const waiting = useWaiting();
  const [open, setOpen] = useState(false);
  const { shown, more } = phoneMenu(navItems(me.user));
  const inMore = more.some((item) => item.href === pathname);

  return (
    <nav aria-label="Main" className="sticky bottom-0 z-30 flex border-t border-line bg-panel px-2 pb-3 pt-2 lg:hidden">
      {shown.map((item) => {
        const active = pathname === item.href;
        const Icon = ICONS[item.key];
        return (
          <Link key={item.key} href={item.href} aria-current={active ? "page" : undefined} className={place(active)}>
            {Icon && <Icon size={21} strokeWidth={1.9} aria-hidden className={active ? "text-primary" : undefined} />}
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
          <Ellipsis size={21} strokeWidth={1.9} aria-hidden className={inMore ? "text-primary" : undefined} />
          More
          <Waiting count={more.some((item) => item.key === "expenses") ? waiting : 0} className="absolute right-1 top-0" />
        </button>
      )}
      {open && (
        <Modal title="More" onClose={() => setOpen(false)}>
          <ul className="space-y-1">
            {more.map((item) => {
              const active = pathname === item.href;
              const Icon = ICONS[item.key];
              return (
                <li key={item.key}>
                  <Link
                    href={item.href}
                    aria-current={active ? "page" : undefined}
                    onClick={() => setOpen(false)}
                    className={`flex min-h-11 items-center gap-3 rounded-xl px-3.5 py-2.5 text-[15px] font-bold ${active ? "bg-primary text-on-primary" : "text-ink"}`}
                  >
                    {Icon && <Icon size={20} strokeWidth={1.8} aria-hidden />}
                    {item.label}
                    <Waiting count={item.key === "expenses" ? waiting : 0} className="ml-auto" />
                  </Link>
                </li>
              );
            })}
          </ul>
        </Modal>
      )}
    </nav>
  );
}
