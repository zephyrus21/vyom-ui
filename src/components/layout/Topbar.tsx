"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { BranchSwitcher } from "./BranchSwitcher.tsx";
import { ShopMark } from "@/components/system/ShopMark.tsx";
import { SignOutButton } from "@/components/system/SignOutButton.tsx";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { Modal } from "@/components/ui/Modal.tsx";
import { applyBranch } from "@/components/feature/settings/branches.ts";
import { isGone, onRefused } from "@/components/feature/settings/form.ts";
import { api, messageOf } from "@/lib/api.ts";
import { useBranch } from "@/lib/branch-store.ts";
import { toast } from "@/lib/ui-store.ts";
import { hasPermission } from "@/shared/permissions.ts";
import type { BranchRow } from "@/shared/schemas.ts";

type Confirming = { id: string; name: string; isOpen: boolean };

export function Topbar() {
  const session = useSession();
  const { me } = session;
  const activeId = useBranch((state) => state.activeBranchId);
  const branch = me.branches.find((item) => item.id === activeId) ?? null;
  // The branch the dialog was opened for. The dialog closes if the current branch changes, so a confirm
  // can never act on a different branch from the one the user read.
  const [confirming, setConfirming] = useState<Confirming | null>(null);
  if (confirming && confirming.id !== activeId) setConfirming(null);
  const [saving, setSaving] = useState(false);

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

  const pillClass = `inline-flex min-h-11 items-center gap-1.5 rounded-full px-3 py-1.5 text-[12.5px] font-bold text-ink ${
    branch?.isOpen ? "bg-success-bg" : "bg-danger-bg"
  }`;
  const dot = <span aria-hidden className={`h-2 w-2 rounded-full ${branch?.isOpen ? "bg-success" : "bg-danger"}`} />;

  return (
    <>
      <header className="sticky top-0 z-40 flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-line bg-panel/95 px-4 py-3 backdrop-blur lg:px-6">
        <div className="flex min-w-0 flex-[1_1_10rem] items-center gap-2.5 lg:hidden">
          <ShopMark logoUrl={me.shop.logoUrl} size="sm" />
          <p className="min-w-0 truncate text-base font-extrabold text-ink">{me.shop.name}</p>
        </div>
        <div className="ml-auto flex items-center gap-2.5">
          {me.branches.length >= 2 && <BranchSwitcher />}
          {branch &&
            (hasPermission(me.user, "store.status") ? (
              <button
                type="button"
                onClick={() => setConfirming({ id: branch.id, name: branch.name, isOpen: branch.isOpen })}
                aria-haspopup="dialog"
                title="Change this branch's status"
                className={`${pillClass} transition-transform active:scale-95`}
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
          <SignOutButton iconOnly className="px-2.5 lg:hidden" />
        </div>
      </header>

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
              className="flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-primary px-4 py-3 text-[15px] font-bold text-on-primary"
            >
              {saving && <Loader2 size={16} className="animate-spin" />}
              {confirming.isOpen ? "Close branch" : "Open branch"}
            </button>
            <button
              type="button"
              onClick={() => setConfirming(null)}
              disabled={saving}
              className="min-h-11 flex-1 rounded-xl border border-primary px-4 py-3 text-[15px] font-bold text-ink"
            >
              Cancel
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}
