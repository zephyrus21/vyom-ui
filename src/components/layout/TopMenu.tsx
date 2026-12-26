"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { createPortal } from "react-dom";
import { useWaiting, useWaitingWatch } from "@/components/feature/expenses/waiting.ts";
import { useUnpriced, useUnpricedWatch } from "@/components/feature/purchases/unpriced.ts";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { Modal } from "@/components/ui/Modal.tsx";
import { useMedia } from "@/components/ui/Page.tsx";
import { fitMenu, navItems, type NavItem } from "@/lib/nav.ts";
import { ICONS } from "./icons.ts";

function Waiting({ count, label, className = "" }: { count: number; label: string; className?: string }) {
  if (count <= 0) return null;
  return (
    <span aria-label={label} className={`num rounded-full bg-warn-bg px-1.5 text-[12px] font-medium text-warn ${className}`}>
      {count}
    </span>
  );
}

// The numbers behind the named menu entries: what waits there.
export function Counts({ keys, className }: { keys: string[]; className?: string }) {
  const expenses = useWaiting();
  const unpriced = useUnpriced();
  return (
    <>
      {keys.includes("expenses") && <Waiting count={expenses} label={`${expenses} waiting for approval`} className={className} />}
      {keys.includes("purchases") && <Waiting count={unpriced} label={`${unpriced} ${unpriced === 1 ? "purchase" : "purchases"} waiting for prices`} className={className} />}
    </>
  );
}

// What did not fit in a menu, the top one or the phone's.
export function MoreDialog({ items, onClose }: { items: NavItem[]; onClose: () => void }) {
  const pathname = usePathname();
  // Drawn in the body: inside the top bar it would share the bar's layer and lie under an open detail.
  return createPortal(
    <Modal title="More" onClose={onClose}>
      <ul className="space-y-1">
        {items.map((item) => {
          const active = pathname === item.href;
          const Icon = ICONS[item.key];
          return (
            <li key={item.key}>
              <Link
                href={item.href}
                aria-current={active ? "page" : undefined}
                onClick={onClose}
                className={`flex min-h-11 items-center gap-3 rounded-full px-4 py-2.5 text-[15px] font-medium ${active ? "bg-primary text-on-primary" : "text-ink"}`}
              >
                {Icon && <Icon size={20} strokeWidth={1.8} aria-hidden />}
                {item.label}
                <Counts keys={[item.key]} className="ml-auto" />
              </Link>
            </li>
          );
        })}
      </ul>
    </Modal>,
    document.body,
  );
}

const tab = (active: boolean) =>
  `inline-flex min-h-11 items-center gap-2 whitespace-nowrap rounded-full px-3 text-[15.5px] xl:px-[15px] xl:text-base ${
    active ? "bg-panel font-semibold text-ink shadow-card" : "font-medium text-on-primary hover:bg-on-primary/15"
  }`;

// The menu on the frame of a wide screen. Always mounted (the style hides it below that), so it keeps the number of
// waiting expenses fresh for the phone's menu too.
export function TopMenu() {
  const { me } = useSession();
  const pathname = usePathname();
  useWaitingWatch();
  useUnpricedWatch();
  const [open, setOpen] = useState(false);
  const roomy = useMedia("(min-width: 1280px)");
  const { shown, more } = fitMenu(navItems(me.user), roomy ? 8 : 5);
  const inMore = more.some((item) => item.href === pathname);

  return (
    <>
      <nav aria-label="Main" className="hidden flex-1 items-center gap-0.5 lg:flex">
        {shown.map((item) => {
          const active = pathname === item.href;
          return (
            <Link key={item.key} href={item.href} aria-current={active ? "page" : undefined} className={`on-frame ${tab(active)}`}>
              {item.label}
              <Counts keys={[item.key]} />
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
            className={`on-frame ${tab(inMore)}`}
          >
            More
            <Counts keys={more.map((item) => item.key)} />
          </button>
        )}
      </nav>
      {open && <MoreDialog items={more} onClose={() => setOpen(false)} />}
    </>
  );
}
