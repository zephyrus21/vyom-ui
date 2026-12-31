"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { Bell, Loader2, Settings, Sparkles } from "lucide-react";
import { SignOutButton } from "@/components/system/SignOutButton.tsx";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { mayNeed, TodosNow } from "@/components/feature/dashboard/Todos.tsx";
import { labelClass, primaryButton, secondaryButton, selectClass } from "@/components/feature/settings/Field.tsx";
import { canFind, FindDialog, FindField } from "./Search.tsx";
import { Modal } from "@/components/ui/Modal.tsx";
import { Switch } from "@/components/ui/Tabs.tsx";
import { useWide, WIDE } from "@/components/ui/Page.tsx";
import { applyBranch } from "@/components/feature/settings/branches.ts";
import { isGone, onRefused } from "@/components/feature/settings/form.ts";
import { api, messageOf } from "@/lib/api.ts";
import { useBranch } from "@/lib/branch-store.ts";
import { initials } from "@/lib/initials.ts";
import { setLook, useLook, type Look } from "@/lib/look.ts";
import { menuLabel, navItems } from "@/lib/nav.ts";
import { toast } from "@/lib/ui-store.ts";
import { hasPermission, roleLabel } from "@/shared/permissions.ts";
import type { BranchRow, Me } from "@/shared/schemas.ts";

const LOOKS: [Look, string][] = [["device", "Device"], ["light", "Light"], ["dark", "Dark"]];

type Confirming = { id: string; name: string; isOpen: boolean };

/** What the page is called: as in the menu, but for the pages that are not one place for everyone. */
function titleOf(pathname: string, me: Me): string {
  if (pathname === "/my-pay") return !me.linked || me.ownPay ? "My attendance and pay" : "What I have";
  if (pathname === "/customers" && !hasPermission(me.user, "customers.view")) return "Udhaar";
  const item = navItems(me.user).find((entry) => entry.href === pathname);
  return item ? menuLabel(item) : me.shop.name;
}

const round = "press grid size-11 shrink-0 place-items-center";

// The top of every page, the same on all of them: its name, the search, Vyom AI and the person, whose menu holds the branch, whether
// it is open, the settings and the way out.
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
  const [account, setAccount] = useState(false);
  const [needs, setNeeds] = useState(false);
  const look = useLook();
  const pathname = usePathname();
  const wide = useWide();
  const searching = canFind(me.user);
  const findRef = useRef<HTMLInputElement>(null);
  const [finding, setFinding] = useState(false);

  // Ctrl K or Cmd K: the field on a wide screen, else the search dialog. Not over another dialog.
  useEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== "k" || !searching) return;
      if (document.querySelector("[role='dialog']")) return;
      event.preventDefault();
      if (window.matchMedia?.(WIDE).matches) findRef.current?.focus();
      else setFinding(true);
    };
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, [searching]);

  const setOpen = async (target: Confirming) => {
    setSaving(true);
    try {
      // The reply is the branch as saved, so its state shows at once; the session catches up in the background.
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

  const person = `${me.user.name}, ${roleLabel(me.user)}`;
  const closed = branch !== null && !branch.isOpen;
  const bell = hasPermission(me.user, "dashboard.view") && mayNeed(me.user);

  return (
    <>
      {/* Below a page's detail (z-50), whose dialogs cover it, but above it while the search shows its results. */}
      <header className="sticky top-0 z-40 has-aria-expanded:z-[60] flex h-[var(--bar)] shrink-0 items-center gap-3 border-b border-line bg-panel px-[18px] text-ink lg:gap-3.5 lg:border-b-0 lg:bg-surface lg:px-[max(20px,calc((100%-1360px)/2))]">
        <div className="mr-auto min-w-0 max-lg:flex-1">
          <p title={me.shop.name} className="flex text-sm leading-tight text-ink-muted lg:hidden">
            {/* However long the names, "Closed" is read. */}
            <span className="truncate">{[me.shop.name, branch?.name].filter(Boolean).join(", ")}</span>
            {closed && <span className="shrink-0 font-semibold whitespace-pre text-danger"> · Closed</span>}
          </p>
          <h1 className="flex items-baseline text-[23px] leading-tight font-bold lg:text-[27px]">
            <span className="truncate lg:shrink-0">{titleOf(pathname, me)}</span>
            {(me.branches.length >= 2 || closed) && branch && (
              <span className="ml-3 hidden min-w-0 text-base font-medium text-ink-muted lg:flex">
                <span className="truncate">{branch.name}</span>
                {closed && <span className="shrink-0 font-semibold whitespace-pre text-danger"> · Closed</span>}
              </span>
            )}
          </h1>
        </div>
        {searching && wide && (
          <div className="w-[330px] shrink-0">
            <FindField key={activeId ?? "none"} inputRef={findRef} />
          </div>
        )}
        {bell && (
          <button type="button" aria-label="Needs you" aria-haspopup="dialog" onClick={(e) => (e.currentTarget.focus(), setNeeds(true))} className={`${round} rounded-[13px] bg-tint text-primary-ink lg:hidden`}>
            <Bell size={21} aria-hidden />
          </button>
        )}
        {/* Not in the mockup, and asked for: always in sight. */}
        {hasPermission(me.user, "ai.use") && (
          <Link
            href="/ai"
            aria-label="Vyom AI"
            title="Vyom AI"
            aria-current={pathname === "/ai" ? "page" : undefined}
            className="press flex h-11 min-w-11 shrink-0 items-center justify-center gap-2 rounded-[13px] bg-tint font-semibold text-primary-ink aria-[current]:bg-primary aria-[current]:text-on-primary lg:h-12 lg:rounded-control xl:px-4"
          >
            <Sparkles size={20} aria-hidden />
            <span className="hidden xl:inline">Vyom AI</span>
          </Link>
        )}
        <button type="button" aria-haspopup="dialog" aria-label={`Your account: ${person}`} title={person} onClick={(e) => (e.currentTarget.focus(), setAccount(true))} className={`${round} size-[46px]! rounded-full bg-tint font-bold text-primary-ink`}>
          {initials(me.user.name)}
        </button>
      </header>

      {finding && <FindDialog onClose={() => setFinding(false)} />}

      {needs && (
        <Modal title="Needs you" onClose={() => setNeeds(false)}>
          <TodosNow onOpen={() => setNeeds(false)} />
        </Modal>
      )}

      {account && (
        <Modal title={me.user.name} onClose={() => setAccount(false)}>
          <div className="space-y-2.5">
            <p className="-mt-2 mb-4 text-[15px] text-ink-muted">{roleLabel(me.user)}</p>
            {me.branches.length >= 2 && (
              <div className="pb-1.5">
                <label htmlFor="branch" className={labelClass}>
                  Branch
                </label>
                <select id="branch" value={activeId ?? ""} onChange={(event) => useBranch.getState().setActive(me.shop.id, event.target.value)} className={selectClass}>
                  {me.branches.map((row) => (
                    <option key={row.id} value={row.id}>
                      {row.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
            {branch &&
              (hasPermission(me.user, "store.status") ? (
                <button
                  type="button"
                  aria-haspopup="dialog"
                  onClick={() => {
                    setAccount(false);
                    setConfirming({ id: branch.id, name: branch.name, isOpen: branch.isOpen });
                  }}
                  className={`${secondaryButton} w-full`}
                >
                  <span aria-hidden className={`size-2.5 rounded-full ${branch.isOpen ? "bg-success" : "bg-danger"}`} />
                  {branch.isOpen ? `${branch.name} is open. Close it` : `${branch.name} is closed. Open it`}
                </button>
              ) : (
                <p className="text-[15px] font-medium">{`${branch.name} is ${branch.isOpen ? "open" : "closed"}.`}</p>
              ))}
            <div className="py-1.5">
              <p className={labelClass}>Light or dark</p>
              <Switch label="Light or dark" options={LOOKS} value={look} onPick={setLook} />
            </div>
            <Link href="/settings" onClick={() => setAccount(false)} className={`${secondaryButton} w-full`}>
              <Settings size={18} aria-hidden />
              Settings
            </Link>
            {me.linked && (
              <Link href="/my-pay" onClick={() => setAccount(false)} className={`${secondaryButton} w-full`}>
                {me.ownPay ? "My attendance and pay" : "What I have"}
              </Link>
            )}
            <SignOutButton className="min-h-12 w-full" />
          </div>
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
