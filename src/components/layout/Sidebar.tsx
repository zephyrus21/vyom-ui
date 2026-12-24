"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Package, ReceiptText, ScrollText, Settings, Users, Wallet, Banknote, type LucideIcon } from "lucide-react";
import { SignOutButton } from "@/components/system/SignOutButton.tsx";
import { ShopMark } from "@/components/system/ShopMark.tsx";
import { useWaiting, useWaitingWatch } from "@/components/feature/expenses/waiting.ts";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { navItems } from "@/lib/nav.ts";
import { roleLabel } from "@/shared/permissions.ts";

export const ICONS: Record<string, LucideIcon> = { billing: ReceiptText, bills: ScrollText, customers: Users, cashbook: Wallet, expenses: Banknote, stock: Package, settings: Settings };

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function Sidebar() {
  const { me } = useSession();
  const pathname = usePathname();
  useWaitingWatch();
  const waiting = useWaiting();

  return (
    <aside className="sticky top-0 hidden h-screen w-[244px] shrink-0 flex-col gap-1 border-r border-line bg-panel p-4 lg:flex">
      <div className="flex items-center gap-3 px-2 pb-5 pt-1.5">
        <ShopMark logoUrl={me.shop.logoUrl} size="sm" />
        <div className="min-w-0 leading-tight">
          <div className="truncate text-[16px] font-extrabold text-ink">{me.shop.name}</div>
          {me.shop.tagline && <div className="truncate text-[12px] font-semibold text-ink-light">{me.shop.tagline}</div>}
        </div>
      </div>

      <nav aria-label="Main" className="flex flex-col gap-1">
        {navItems(me.user).map((item) => {
          const active = pathname === item.href;
          const Icon = ICONS[item.key];
          return (
            <Link
              key={item.key}
              href={item.href}
              aria-current={active ? "page" : undefined}
              className={`flex min-h-11 items-center gap-3 rounded-xl px-3.5 py-2.5 text-[14.5px] font-semibold transition-colors ${
                active ? "bg-primary text-on-primary" : "text-ink-muted hover:bg-surface"
              }`}
            >
              {Icon && <Icon size={20} strokeWidth={1.8} aria-hidden />}
              {item.label}
              {item.key === "expenses" && waiting > 0 && (
                <span aria-label={`${waiting} waiting for approval`} className="num ml-auto rounded-full bg-warn-bg px-2 py-0.5 text-[12px] font-bold text-warn">
                  {waiting}
                </span>
              )}
            </Link>
          );
        })}
      </nav>

      <div className="mt-auto flex items-center gap-3 border-t border-line-soft pt-4">
        <div aria-hidden className="flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-[11px] bg-surface-dark text-sm font-bold text-ink">
          {initials(me.user.name)}
        </div>
        <div className="min-w-0 flex-1 leading-[1.3]">
          <div className="truncate text-[13.5px] font-bold text-ink">{me.user.name}</div>
          <div className="text-[11.5px] font-semibold text-ink-light">{roleLabel(me.user)}</div>
        </div>
        <SignOutButton iconOnly className="px-2.5" />
      </div>
    </aside>
  );
}
