"use client";

import Link from "next/link";
import { useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { Loader2, Sparkles } from "lucide-react";
import { BranchSwitcher } from "./BranchSwitcher.tsx";
import { ShopMark } from "@/components/system/ShopMark.tsx";
import { SignOutButton } from "@/components/system/SignOutButton.tsx";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { primaryButton, secondaryButton } from "@/components/feature/settings/Field.tsx";
import { Modal } from "@/components/ui/Modal.tsx";
import { applyBranch } from "@/components/feature/settings/branches.ts";
import { isGone, onRefused } from "@/components/feature/settings/form.ts";
import { api, messageOf } from "@/lib/api.ts";
import { useBranch } from "@/lib/branch-store.ts";
import { toast } from "@/lib/ui-store.ts";
import { hasPermission, roleLabel } from "@/shared/permissions.ts";
import type { BranchRow } from "@/shared/schemas.ts";

type Confirming = { id: string; name: string; isOpen: boolean };

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

// The top of the frame: the shop, the menu (wide screens), the branch and whether it is open, the person.
export function Topbar({ menu }: { menu?: ReactNode }) {
  const session = useSession();
  const { me } = session;
  const activeId = useBranch((state) => state.activeBranchId);
  const branch = me.branches.find((item) => item.id === activeId) ?? null;
  // The branch the dialog was opened for. The dialog closes if the current branch changes, so a confirm
  // can never act on a different branch from the one the user read.
  const [confirming, setConfirming] = useState<Confirming | null>(null);
  if (confirming && confirming.id !== activeId) setConfirming(null);
  const [saving, setSaving] = useState(false);
  const [account, setAccount] = useState(false);
  const onAi = usePathname() === "/ai";

  const setOpen = async (target: Confirming) => {
    setSaving(true);
    try {
      // The reply is the branch as saved, so the pill shows the new state at once; the session catches up in the background.
      const row = await api<BranchRow>("POST", "/branch/status", { isOpen: !target.isOpen });
      applyBranch(session, row);
      setConfirming(null);
      toast(target.isOpen ? "Branch closed" : "Branch opened", "success");
    } catch (error) {
      toast(messageOf(error), "error");
      // A refusal for a permission that was taken away: the dialog closes with the message in the toast.
      if (isGone(error)) setConfirming(null);
      onRefused(error, session.refresh);
    } finally {
      setSaving(false);
    }
  };

  const pillClass = "inline-flex min-h-11 items-center gap-2 rounded-full px-2 text-[15px] font-medium text-on-primary";
  const dot = <span aria-hidden className={`h-2.5 w-2.5 rounded-full ring-[3px] ring-on-primary/30 ${branch?.isOpen ? "bg-open" : "bg-danger"}`} />;
  const person = `${me.user.name}, ${roleLabel(me.user)}`;

  return (
    <>
      {/* One row of --bar from the wide layout up; on a phone it may take two. */}
      <header className="sticky top-0 z-40 flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 bg-primary px-4 py-2 text-on-primary lg:h-16 lg:flex-nowrap lg:gap-x-4 lg:py-0 xl:gap-x-6 xl:px-[22px]">
        <div className="flex min-w-0 max-w-full flex-[1_1_min-content] items-center gap-2.5 lg:max-w-[260px] lg:flex-[0_1_auto]">
          <ShopMark logoUrl={me.shop.logoUrl} size="sm" />
          <p title={me.shop.name} className="shop-name line-clamp-2 min-w-0 text-[21px] leading-[1.1] [overflow-wrap:break-word] lg:text-[20px] xl:text-[23px]">
            {me.shop.name}
          </p>
        </div>
        {menu}
        <div className="ml-auto flex shrink-0 items-center gap-1.5 xl:gap-3">
          {hasPermission(me.user, "ai.use") && (
            <Link
              href="/ai"
              aria-label="Vyom AI"
              title="Vyom AI"
              aria-current={onAi ? "page" : undefined}
              className={`on-frame flex h-11 min-w-11 shrink-0 items-center justify-center gap-1.5 rounded-full text-[15px] font-medium xl:px-3.5 ${onAi ? "bg-panel text-ink shadow-card" : "bg-on-primary/15 hover:bg-on-primary/25"}`}
            >
              <Sparkles size={18} strokeWidth={1.9} aria-hidden />
              <span className="hidden min-[1440px]:inline">Vyom AI</span>
            </Link>
          )}
          {me.branches.length >= 2 && <BranchSwitcher />}
          {branch &&
            (hasPermission(me.user, "store.status") ? (
              <button
                type="button"
                onClick={() => setConfirming({ id: branch.id, name: branch.name, isOpen: branch.isOpen })}
                aria-haspopup="dialog"
                title="Change this branch's status"
                className={`${pillClass} on-frame hover:bg-on-primary/15 active:scale-95 motion-safe:transition-transform`}
              >
                {dot}
                {branch.isOpen ? "Open" : "Closed"}
              </button>
            ) : (
              <span className={pillClass}>
                {dot}
                {branch.isOpen ? "Open" : "Closed"}
              </span>
            ))}
          {me.linked ? (
            // Their account menu, which phones have too.
            <button type="button" aria-haspopup="dialog" aria-label={`Your account: ${person}`} title={person} onClick={(e) => (e.currentTarget.focus(), setAccount(true))} className="on-frame flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-on-primary/15 text-sm font-semibold">
              {initials(me.user.name)}
            </button>
          ) : (
            <span role="img" aria-label={person} title={person} className="hidden h-[38px] w-[38px] shrink-0 items-center justify-center rounded-full bg-on-primary/15 text-sm font-semibold lg:flex">
              {initials(me.user.name)}
            </span>
          )}
          {/* With an account menu, phones sign out from there: both would cut the shop's name. */}
          <SignOutButton iconOnly className={`on-frame border-0! bg-transparent! min-w-11 px-2.5! text-on-primary! ${me.linked ? "max-lg:hidden!" : ""}`} />
        </div>
      </header>

      {account && (
        <Modal title={me.user.name} onClose={() => setAccount(false)}>
          <Link href="/my-pay" onClick={() => setAccount(false)} className={`${secondaryButton} w-full`}>
            {me.ownPay ? "My attendance and pay" : "What I have"}
          </Link>
          <SignOutButton className="mt-2.5 w-full lg:hidden" />
        </Modal>
      )}

      {confirming && (
        <Modal
          title={confirming.isOpen ? `Close ${confirming.name}?` : `Open ${confirming.name}?`}
          onClose={() => setConfirming(null)}
          busy={saving}
        >
          <p className="text-[14px] text-ink-muted">
            {confirming.isOpen
              ? "The branch will show as closed until someone opens it again."
              : "The branch will show as open again."}
          </p>
          <div className="mt-5 flex gap-2.5">
            <button
              type="button"
              onClick={() => setOpen(confirming)}
              disabled={saving}
              className={`${primaryButton} flex-1`}
            >
              {saving && <Loader2 size={16} className="animate-spin" />}
              {confirming.isOpen ? "Close branch" : "Open branch"}
            </button>
            <button
              type="button"
              onClick={() => setConfirming(null)}
              disabled={saving}
              className={`${secondaryButton} flex-1`}
            >
              Cancel
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}
