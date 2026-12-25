"use client";

// The cash book on one page: four figures, today's drawer and bank, and every line. A part a person has no right to is
// not there, and its request is not made. What the parts share is asked for here, and dialogs that change something
// live here, so that everything is read again after them.
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import type { z } from "zod";
import { paiseOf } from "@/components/feature/customers/PaymentForm.tsx";
import { primaryButton, secondaryButton } from "@/components/feature/settings/Field.tsx";
import { Page } from "@/components/ui/Page.tsx";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { useBranch } from "@/lib/branch-store.ts";
import { balanceText, periodText, useGet, useHere } from "@/lib/cashbook.ts";
import { navItems } from "@/lib/nav.ts";
import { dayText } from "@/lib/receipt-text.ts";
import type { banksResponse, CashLineRow, countsResponse, drawerResponse } from "@/shared/cashbook-schemas.ts";
import { formatSignedMoney } from "@/shared/decimal.ts";
import { hasPermission, type Access, type PermissionKey } from "@/shared/permissions.ts";
import { todayIn } from "@/shared/stock-rules.ts";
import { Banks } from "./Banks.tsx";
import { CountDialog } from "./CountDialog.tsx";
import { Counts } from "./Counts.tsx";
import { Drawer } from "./Drawer.tsx";
import { Lines, type Figures } from "./Lines.tsx";
import { MoneyDialog } from "./MoneyDialog.tsx";
import { MoveDialog } from "./MoveDialog.tsx";
import { UndoDialog } from "./UndoDialog.tsx";

const RIGHTS: PermissionKey[] = ["cashbook.view", "cashbook.entry", "cashbook.close", "cashbook.bank"];
export const opensCashBook = (who: Access) => RIGHTS.some((key) => hasPermission(who, key));

type Dialog = { kind: "count" } | { kind: "counts" } | { kind: "money" } | { kind: "move" } | { kind: "undo"; line: CashLineRow };

// A figure of the whole page. Its amount is large, and on two lines before it would be cut.
function Tile({ label, value, tone = "text-ink", dim = false }: { label: string; value: string; tone?: string; dim?: boolean }) {
  return (
    <div data-tile className={`flex min-w-0 flex-col justify-between rounded-[18px] bg-surface px-3 py-3 ${dim ? "opacity-60" : ""}`}>
      <p className="text-sm font-medium text-ink-muted">{label}</p>
      <p className={`num mt-1 text-[17px] font-bold [overflow-wrap:anywhere] sm:text-2xl ${tone}`}>{value}</p>
    </div>
  );
}

export function CashBook() {
  const { me } = useSession();
  const { currency, timezone } = me.shop;
  const can = (key: PermissionKey) => hasPermission(me.user, key);
  const views = can("cashbook.view");
  const activeBranchId = useBranch((state) => state.activeBranchId);
  const branch = me.branches.find((b) => b.id === activeBranchId);
  // A closed branch takes no new entries, but from the Owner.
  const closed = branch !== undefined && !branch.isOpen && me.user.role !== "Owner";
  // Where the menu goes for Expenses, if it shows that at all.
  const expenses = navItems(me.user).find((item) => item.key === "expenses");

  const [stamp, setStamp] = useState(0);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [belowZero, setBelowZero] = useState(false);
  const [figures, setFigures] = useState<Figures | null>(null);
  const notice = useRef<HTMLParagraphElement>(null);
  const { here, error: hereError, reload } = useHere();
  const drawer = useGet<z.infer<typeof drawerResponse>>(views ? "/cashbook/drawer" : null, stamp);
  // The last count's amount and difference, newest first: not for someone who only counts.
  const counts = useGet<z.infer<typeof countsResponse>>(views ? "/cashbook/counts" : null, stamp);
  const banks = useGet<z.infer<typeof banksResponse>>(can("cashbook.bank") ? "/cashbook/banks" : null, stamp);

  useEffect(() => {
    if (belowZero) notice.current?.focus();
  }, [belowZero]);

  const changed = useCallback(() => {
    setStamp((n) => n + 1);
    reload();
  }, [reload]);
  // Selling goes on while the page stays open: everything is read again when the window is looked at again.
  useEffect(() => {
    window.addEventListener("focus", changed);
    return () => window.removeEventListener("focus", changed);
  }, [changed]);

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
  const writes = !closed && can("cashbook.entry");
  const undo = writes ? (line: CashLineRow) => open({ kind: "undo", line }) : undefined;

  const today = todayIn(timezone);
  const shown = figures?.branch === activeBranchId ? figures : null;
  const period = shown ? ` · ${periodText(shown.from, shown.to, today)}` : "";
  const waiting = (error: string | null) => (error === null ? "Loading…" : "—");
  const inHand = drawer.data === null ? waiting(drawer.error) : drawer.data.counted ? balanceText(drawer.data.balance, currency) : "Not counted yet";
  const inBank = banks.data === null ? waiting(banks.error) : balanceText(formatSignedMoney(banks.data.accounts.reduce((sum, a) => sum + paiseOf(a.balance), 0n)), currency);
  const figure = (amount: string | null | undefined) => (amount == null ? "—" : balanceText(amount, currency));
  const cash = views || can("cashbook.entry") || can("cashbook.close");

  const action = (label: string, kind: "money" | "move", className: string) => (
    <button
      type="button"
      // Focus moves here first, so the dialog gives it back to this button.
      onClick={(event) => {
        event.currentTarget.focus();
        open({ kind });
      }}
      className={`${className} whitespace-nowrap`}
    >
      {label}
    </button>
  );

  return (
    <Page
      title="Cash book"
      actions={
        (expenses || writes) && (
          <>
            {expenses && (
              <Link href={expenses.href} className={secondaryButton}>
                {expenses.label}
              </Link>
            )}
            {writes && action("Move money", "move", secondaryButton)}
            {writes && action("Money in / out", "money", primaryButton)}
          </>
        )
      }
    >
      <div className="min-w-0 space-y-4">
        {closed && <p className="text-[14px] font-semibold text-ink">This branch is closed. Only the Owner can record anything here.</p>}
        {belowZero && (
          <p ref={notice} tabIndex={-1} role="alert" className="rounded-2xl bg-warn-bg px-3.5 py-2.5 text-[14px] font-semibold text-ink">
            Saved. More goes out than the book shows, so a balance is now below zero.
          </p>
        )}
        {(views || can("cashbook.bank")) && (
          <div className="grid grid-cols-2 gap-2 lg:grid-cols-4 lg:gap-3">
            {views && <Tile label="Cash in hand" value={inHand} dim={drawer.error !== null} />}
            {can("cashbook.bank") && <Tile label="Bank balance" value={inBank} dim={banks.error !== null} />}
            {views && <Tile label={`Money from sales${period}`} value={figure(shown?.sales)} dim={shown?.stale} />}
            {views && <Tile label={`Expenses${period}`} value={figure(shown?.expenses)} dim={shown?.stale} />}
          </div>
        )}
        {(cash || can("cashbook.bank")) && (
          <div className="rounded-[18px] border border-line">
            <h2 className="border-b border-line-soft px-4 py-3 text-lg font-semibold text-ink">{`Today · ${dayText(today).replace(/ \d{4}$/, "")}`}</h2>
            <div className={`grid divide-y divide-line-soft ${cash && can("cashbook.bank") ? `${(banks.data?.accounts.length ?? 0) > 1 ? "lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]" : "lg:grid-cols-2"} lg:divide-x lg:divide-y-0` : ""}`}>
              {cash && (
                <Drawer
                  here={here}
                  data={drawer.data}
                  last={counts.data?.counts[0] ?? null}
                  error={drawer.error ?? counts.error ?? hereError}
                  onRetry={() => {
                    drawer.reload();
                    counts.reload();
                    reload();
                  }}
                  closed={closed}
                  onCount={() => open({ kind: "count" })}
                  onCounts={() => open({ kind: "counts" })}
                />
              )}
              {can("cashbook.bank") && <Banks closed={closed} banks={banks} onChanged={changed} />}
            </div>
          </div>
        )}
        {(views || can("cashbook.bank")) && <Lines key={activeBranchId} accounts={here?.accounts ?? []} stamp={stamp} onUndo={undo} onChanged={changed} onFigures={setFigures} />}

        {dialog?.kind === "counts" && (
          <Counts
            // Not the key of the lines beside it: two alike start the list afresh on every reading.
            key={`counts ${activeBranchId}`}
            stamp={stamp}
            onClose={() => {
              close();
              // The list was drawn again since it opened, so its window does not know what opened it.
              document.getElementById("all-counts")?.focus();
            }}
          />
        )}
        {dialog?.kind === "count" && <CountDialog onClose={close} onDone={changed} onTakeOut={writes ? () => open({ kind: "move" }) : undefined} />}
        {dialog?.kind === "money" && <MoneyDialog onClose={close} onSaved={written} onRefused={changed} />}
        {dialog?.kind === "move" && <MoveDialog onClose={close} onSaved={written} onRefused={changed} />}
        {dialog?.kind === "undo" && <UndoDialog line={dialog.line} onClose={close} onSaved={written} onRefused={changed} />}
      </div>
    </Page>
  );
}
