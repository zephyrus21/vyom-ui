"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { createPortal } from "react-dom";
import { Search } from "lucide-react";
import { useWaiting, useWaitingWatch } from "@/components/feature/expenses/waiting.ts";
import { useUnpriced, useUnpricedWatch } from "@/components/feature/purchases/unpriced.ts";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { Modal } from "@/components/ui/Modal.tsx";
import { menuGroups, navItems, type NavItem } from "@/lib/nav.ts";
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

// What did not fit in a menu, the phone's.
export function MoreDialog({ items, onClose, onFind }: { items: NavItem[]; onClose: () => void; onFind?: () => void }) {
  const pathname = usePathname();
  // Drawn in the body: inside the phone's bottom bar it would share that bar's layer and lie under an open detail.
  return createPortal(
    <Modal title="More" onClose={onClose}>
      <ul className="space-y-1">
        {onFind && (
          <li>
            <button type="button" onClick={onFind} className="flex min-h-11 w-full items-center gap-3 rounded-full px-4 py-2.5 text-[15px] font-medium text-ink">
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

// The menu on the frame's left on a computer. Always mounted (the style hides it on phones), so it keeps the number of
// waiting expenses fresh for the phone's menu too.
export function SideMenu() {
  const { me } = useSession();
  const pathname = usePathname();
  useWaitingWatch();
  useUnpricedWatch();
  // Billing keeps the narrow menu at every width, for its tiles.
  const wide = pathname !== "/billing";
  const groups = menuGroups(navItems(me.user));

  return (
    <nav
      aria-label="Main"
      className={`sticky top-[var(--bar)] hidden h-[calc(100dvh-var(--bar))] w-[76px] shrink-0 flex-col overflow-y-auto [scrollbar-width:none] lg:flex ${wide ? "xl:w-[208px]" : ""}`}
    >
      {groups.map((group, i) => (
        <div key={i} className={i === groups.length - 1 ? "mt-auto" : undefined}>
          {i > 0 && <div aria-hidden className={`mx-3 my-1 h-px bg-on-primary/20 ${wide ? "xl:hidden" : ""}`} />}
          {group.title && <p className={`hidden px-4 pt-2 text-[13px] text-on-primary/80 ${wide ? "xl:block" : ""}`}>{group.title}</p>}
          {/* The group's name is hidden in the narrow menu, so the list is named by it. */}
          <ul aria-label={group.title ?? undefined} className={`px-0.5 ${wide ? "xl:space-y-0.5 xl:px-1 xl:py-0.5" : ""}`}>
            {group.items.map((item) => {
              const active = pathname === item.href;
              const Icon = ICONS[item.key];
              return (
                <li key={item.key}>
                  <Link
                    href={item.href}
                    aria-current={active ? "page" : undefined}
                    className={`on-frame relative flex min-h-11 flex-col items-center justify-center gap-0.5 rounded-xl px-0 py-1 text-center text-[12px] leading-4 font-medium [font-stretch:88%] [overflow-wrap:anywhere] ${wide ? "xl:flex-row xl:justify-start xl:gap-3 xl:px-3 xl:text-[15.5px] xl:[font-stretch:100%]" : ""} ${active ? "bg-panel text-ink shadow-card" : "text-on-primary hover:bg-on-primary/15"}`}
                  >
                    {Icon && <Icon size={22} strokeWidth={1.8} aria-hidden />}
                    {item.label}
                    <Counts keys={[item.key]} className={`absolute right-1 top-0 ${wide ? "xl:static xl:ml-auto" : ""}`} />
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}
