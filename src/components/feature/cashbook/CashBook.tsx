"use client";

// The cash book: only the tabs a person has a right to. Dialogs that change something live here, so that every tab
// is read again after them.
import { useEffect, useRef, useState } from "react";
import { primaryButton, secondaryButton } from "@/components/feature/settings/Field.tsx";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { useBranch } from "@/lib/branch-store.ts";
import { useHere } from "@/lib/cashbook.ts";
import type { CashLineRow } from "@/shared/cashbook-schemas.ts";
import { hasPermission, type Access, type PermissionKey } from "@/shared/permissions.ts";
import { Banks } from "./Banks.tsx";
import { CountDialog } from "./CountDialog.tsx";
import { Counts } from "./Counts.tsx";
import { Drawer } from "./Drawer.tsx";
import { Lines } from "./Lines.tsx";
import { MoneyDialog } from "./MoneyDialog.tsx";
import { MoveDialog } from "./MoveDialog.tsx";
import { UndoDialog } from "./UndoDialog.tsx";

type Tab = "drawer" | "bank" | "lines" | "counts";
const TABS: [Tab, string, PermissionKey[]][] = [
  ["drawer", "Drawer", ["cashbook.view", "cashbook.entry", "cashbook.close"]],
  ["bank", "Bank", ["cashbook.bank"]],
  ["lines", "All lines", ["cashbook.view", "cashbook.bank"]],
  ["counts", "Counts", ["cashbook.view", "cashbook.close"]],
];
export const cashTabs = (who: Access) => TABS.filter(([, , keys]) => keys.some((key) => hasPermission(who, key)));

type Dialog = { kind: "count" } | { kind: "money" } | { kind: "move" } | { kind: "undo"; line: CashLineRow };

export function CashBook() {
  const { me } = useSession();
  const tabs = cashTabs(me.user);
  const activeBranchId = useBranch((state) => state.activeBranchId);
  const branch = me.branches.find((b) => b.id === activeBranchId);
  // A closed branch takes no new entries, but from the Owner.
  const closed = branch !== undefined && !branch.isOpen && me.user.role !== "Owner";

  const [picked, setPicked] = useState<Tab>(tabs[0]![0]);
  const tab = tabs.some(([key]) => key === picked) ? picked : tabs[0]![0];
  const [stamp, setStamp] = useState(0);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [belowZero, setBelowZero] = useState(false);
  const notice = useRef<HTMLParagraphElement>(null);
  const { here, error, reload } = useHere();

  useEffect(() => {
    if (belowZero) notice.current?.focus();
  }, [belowZero]);

  const changed = () => {
    setStamp((n) => n + 1);
    reload();
  };
  const open = (next: Dialog) => {
    setBelowZero(false);
    setDialog(next);
  };
  const close = () => setDialog(null);
  const written = (result: { belowZero: boolean }) => {
    changed();
    setBelowZero(result.belowZero);
    close();
  };
  const undo = !closed && hasPermission(me.user, "cashbook.entry") ? (line: CashLineRow) => open({ kind: "undo", line }) : undefined;

  return (
    <div className="min-w-0 space-y-3">
      <h1 className="text-2xl font-extrabold text-ink [overflow-wrap:anywhere]">Cash book</h1>
      {tabs.length > 1 && (
        <div className="flex flex-wrap gap-2">
          {tabs.map(([key, label]) => (
            <button key={key} type="button" aria-pressed={tab === key} onClick={() => setPicked(key)} className={`${tab === key ? primaryButton : secondaryButton} flex-1 whitespace-nowrap !px-2 sm:flex-none sm:!px-4`}>
              {label}
            </button>
          ))}
        </div>
      )}
      {closed && <p className="text-[14px] font-semibold text-ink">This branch is closed. Only the Owner can record anything here.</p>}
      {belowZero && (
        <p ref={notice} tabIndex={-1} role="alert" className="rounded-xl border border-line bg-warn-bg px-3.5 py-2.5 text-[14px] font-semibold text-ink">
          Saved. More goes out than the book shows, so a balance is now below zero.
        </p>
      )}
      {tab === "drawer" && (
        <Drawer here={here} hereError={error} onRetryHere={reload} stamp={stamp} closed={closed} onCount={() => open({ kind: "count" })} onMoney={() => open({ kind: "money" })} onMove={() => open({ kind: "move" })} />
      )}
      {tab === "bank" && <Banks closed={closed} stamp={stamp} onChanged={changed} />}
      {tab === "lines" && <Lines key={activeBranchId} accounts={here?.accounts ?? []} stamp={stamp} onUndo={undo} onChanged={changed} />}
      {tab === "counts" && <Counts key={activeBranchId} stamp={stamp} />}

      {dialog?.kind === "count" && <CountDialog onClose={close} onDone={changed} onTakeOut={!closed && hasPermission(me.user, "cashbook.entry") ? () => open({ kind: "move" }) : undefined} />}
      {dialog?.kind === "money" && <MoneyDialog onClose={close} onSaved={written} onRefused={changed} />}
      {dialog?.kind === "move" && <MoveDialog onClose={close} onSaved={written} onRefused={changed} />}
      {dialog?.kind === "undo" && <UndoDialog line={dialog.line} onClose={close} onSaved={written} onRefused={changed} />}
    </div>
  );
}
