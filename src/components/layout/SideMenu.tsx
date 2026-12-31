"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { createPortal } from "react-dom";
import { useState } from "react";
import { Ellipsis, Search } from "lucide-react";
import { useWaiting, useWaitingWatch } from "@/components/feature/expenses/waiting.ts";
import { useUnpriced, useUnpricedWatch } from "@/components/feature/purchases/unpriced.ts";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { ShopMark } from "@/components/system/ShopMark.tsx";
import { Modal } from "@/components/ui/Modal.tsx";
import { menuLabel, sideMenu, type NavItem } from "@/lib/nav.ts";
import { ICONS } from "./icons.ts";
import { ScanButton } from "./ScanButton.tsx";

// What waits behind the named menu entries, in one number; its label says what it is made of.
export function Counts({ keys, className = "" }: { keys: string[]; className?: string }) {
  const expenses = useWaiting();
  const unpriced = useUnpriced();
  const waits = [
    { key: "expenses", count: expenses, label: `${expenses} waiting for approval` },
    { key: "purchases", count: unpriced, label: `${unpriced} ${unpriced === 1 ? "purchase" : "purchases"} waiting for prices` },
  ].filter((w) => w.count > 0 && keys.includes(w.key));
  if (waits.length === 0) return null;
  return (
    <span aria-label={waits.map((w) => w.label).join(", ")} className={`num rounded-full bg-warn-bg dark:bg-warn px-1.5 text-[12px] font-medium text-warn dark:text-warn-bg ${className}`}>
      {waits.reduce((sum, w) => sum + w.count, 0)}
    </span>
  );
}

// What did not fit in a menu.
export function MoreDialog({ items, onClose, onFind }: { items: NavItem[]; onClose: () => void; onFind?: () => void }) {
  const pathname = usePathname();
  // Drawn in the body: inside the phone's bottom bar it would share that bar's layer and lie under an open detail.
  return createPortal(
    <Modal title="More" onClose={onClose}>
      <ul className="space-y-1">
        {onFind && (
          <li>
            <button type="button" onClick={onFind} className="flex min-h-11 w-full items-center gap-3 rounded-xl px-4 py-2.5 text-[15px] font-medium text-ink">
              <Search size={20} strokeWidth={1.8} aria-hidden />
              Find anything
            </button>
          </li>
        )}
        {items.map((item) => {
          const active = pathname === item.href;
          const Icon = ICONS[item.key];
          return (
            <li key={item.key}>
              <Link
                href={item.href}
                aria-current={active ? "page" : undefined}
                onClick={onClose}
                className={`flex min-h-11 items-center gap-3 rounded-xl px-4 py-2.5 text-[15px] font-medium ${active ? "bg-primary text-on-primary" : "text-ink"}`}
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

// One place of the computer's menu; the current one is underlined.
const place = (active: boolean) =>
  `on-dark relative flex min-h-11 w-full flex-col items-center gap-1 rounded-control px-0.5 pt-2 pb-2.5 text-center text-[13px] leading-4 font-medium ${active ? "text-white after:absolute after:bottom-1 after:h-[3px] after:w-[18px] after:rounded-full after:bg-glow" : "text-white/75 hover:bg-white/10 hover:text-white"}`;

// The menu on a computer: a dark dock at the left. Always mounted (the style hides it on phones), so it keeps the number of
// waiting expenses fresh for the phone's menu too.
export function SideMenu() {
  const { me } = useSession();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  useWaitingWatch();
  useUnpricedWatch();
  const { shown, more } = sideMenu(me.user);
  const above = Math.ceil((shown.length + (more.length > 0 ? 1 : 0)) / 2);
  const links = (items: NavItem[]) =>
    items.map((item) => {
      const active = pathname === item.href;
      const Icon = ICONS[item.key];
      return (
        <Link key={item.key} href={item.href} aria-current={active ? "page" : undefined} className={place(active)}>
          {Icon && <Icon size={23} strokeWidth={1.8} aria-hidden />}
          {menuLabel(item)}
          <Counts keys={[item.key]} className="absolute top-1.5 left-1/2 ml-2" />
        </Link>
      );
    });

  return (
    // Under a page's detail (z-50), whose dialogs cover it. As tall as its places, with the same gap between all: none on a low window, and a very low one scrolls it.
    <nav aria-label="Main" className="sticky top-0 z-30 hidden h-dvh w-[var(--menu)] shrink-0 flex-col justify-center p-3 pr-8 lg:flex">
      <div className="flex max-h-full flex-col items-center gap-2 rounded-3xl bg-deep px-1.5 py-2 *:shrink-0 [@media(max-height:740px)]:gap-0 [@media(max-height:670px)]:overflow-y-auto">
        {me.shop.logoUrl && <ShopMark logoUrl={me.shop.logoUrl} size="sm" />}
        {links(shown.slice(0, above))}
        <ScanButton className="my-1.5 size-[72px] -mr-14 [@media(max-height:670px)]:mr-0" />
        {links(shown.slice(above))}
        {more.length > 0 && (
          <button
            type="button"
            aria-haspopup="dialog"
            aria-current={more.some((item) => item.href === pathname) ? "true" : undefined}
            onClick={(event) => {
              event.currentTarget.focus();
              setOpen(true);
            }}
            className={place(more.some((item) => item.href === pathname))}
          >
            <Ellipsis size={23} strokeWidth={1.8} aria-hidden />
            More
            <Counts keys={more.map((item) => item.key)} className="absolute top-1.5 left-1/2 ml-2" />
          </button>
        )}
      </div>
      {open && <MoreDialog items={more} onClose={() => setOpen(false)} />}
    </nav>
  );
}
