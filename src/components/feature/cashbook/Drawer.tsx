"use client";

import { useEffect } from "react";
import { Loader2 } from "lucide-react";
import type { z } from "zod";
import { primaryButton, secondaryButton } from "@/components/feature/settings/Field.tsx";
import { RetryNotice } from "@/components/feature/stock/RetryNotice.tsx";
import { paiseOf } from "@/components/feature/customers/PaymentForm.tsx";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { useBranch } from "@/lib/branch-store.ts";
import { balanceText, countedAtText, DAY, kindText, signedMoneyText, useGet, type CashHere } from "@/lib/cashbook.ts";
import type { drawerResponse } from "@/shared/cashbook-schemas.ts";
import type { LineKind } from "@/shared/cashbook.ts";
import { formatSignedMoney } from "@/shared/decimal.ts";
import { hasPermission } from "@/shared/permissions.ts";

type Answer = z.infer<typeof drawerResponse>;

// Kinds that mean the same to a person are one row.
function rowName(kind: LineKind, amount: string): string {
  if (kind === "bill") return "Bills in cash";
  if (kind === "cancel" || kind === "return" || kind === "refund") return "Given back";
  if (kind === "expense" || kind === "expense_undone") return "Expenses";
  return kindText(kind, amount);
}

function rowsOf(sums: { kind: LineKind; amount: string }[]): [string, string][] {
  const totals = new Map<string, bigint>();
  for (const s of sums) {
    const name = rowName(s.kind, s.amount);
    totals.set(name, (totals.get(name) ?? 0n) + paiseOf(s.amount));
  }
  return [...totals].filter(([, total]) => total !== 0n).map(([name, total]) => [name, formatSignedMoney(total)]);
}

// This branch's drawer. Its amounts are asked for, and shown, only with cashbook.view: whoever only counts must not
// see beforehand what should be in it.
export function Drawer({
  here,
  hereError,
  onRetryHere,
  stamp,
  closed,
  onCount,
  onMoney,
  onMove,
}: {
  here: CashHere | null;
  hereError: string | null;
  onRetryHere: () => void;
  stamp: number;
  closed: boolean;
  onCount: () => void;
  onMoney: () => void;
  onMove: () => void;
}) {
  const { me } = useSession();
  const { currency, timezone } = me.shop;
  const branchId = useBranch((state) => state.activeBranchId);
  const branch = me.branches.find((b) => b.id === branchId);
  const views = hasPermission(me.user, "cashbook.view");
  const drawer = useGet<Answer>(views ? "/cashbook/drawer" : null, stamp);
  const data = views ? drawer.data : null;
  // Selling goes on while the tab stays open: read again when the window is looked at again.
  const { reload } = drawer;
  useEffect(() => {
    window.addEventListener("focus", reload);
    return () => window.removeEventListener("focus", reload);
  }, [reload]);

  const since = data?.counted ? data.since : (here?.lastCountAt ?? null);
  const never = data !== null ? !data.counted : here !== null && here.lastCountAt === null;
  const stale = since !== null && Date.now() - new Date(since).getTime() > DAY;
  const loading = (views ? data === null && drawer.error === null : here === null && hereError === null);
  const error = drawer.error ?? hereError;

  const button = (label: string, onClick: () => void, primary = false) => (
    <button
      type="button"
      // Focus moves here first, so the dialog gives it back to this button.
      onClick={(event) => {
        event.currentTarget.focus();
        onClick();
      }}
      className={`${primary ? primaryButton : secondaryButton} flex-1`}
    >
      {label}
    </button>
  );

  return (
    <section aria-label="Drawer" className="min-w-0 max-w-[560px] space-y-3 rounded-[20px] border border-line bg-panel p-4 shadow-card">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <h2 className="min-w-0 text-lg font-extrabold text-ink [overflow-wrap:anywhere]">{branch ? `Drawer · ${branch.name}` : "Drawer"}</h2>
        {since !== null && <p className="text-[13px] font-semibold text-ink-muted">{`since ${countedAtText(since, timezone)}`}</p>}
      </div>
      {error !== null && (
        <RetryNotice
          message={error}
          onRetry={() => {
            drawer.reload();
            onRetryHere();
          }}
        />
      )}
      {loading && (
        <p className="flex items-center gap-2 text-[14px] text-ink-muted">
          <Loader2 size={16} className="animate-spin" aria-hidden /> Loading…
        </p>
      )}
      {never && <p className="text-[15px] font-bold text-ink">{hasPermission(me.user, "cashbook.close") ? "Count the drawer to start." : "The drawer has not been counted yet."}</p>}
      {stale && <p className="rounded-xl border border-line bg-warn-bg px-3.5 py-2.5 text-[14px] font-semibold text-ink">{`Not counted since ${countedAtText(since!, timezone)}.`}</p>}
      {data?.counted && (
        <dl className="text-[15px] text-ink">
          {[["Start", balanceText(data.start, currency)], ...rowsOf(data.sums).map(([name, total]) => [name, signedMoneyText(total, currency)])].map(([name, amount]) => (
            <div key={name} className="flex flex-wrap justify-between gap-x-3 py-0.5">
              <dt className="min-w-0 [overflow-wrap:anywhere]">{name}</dt>
              <dd className="num ml-auto whitespace-nowrap">{amount}</dd>
            </div>
          ))}
          <div className="mt-1.5 flex flex-wrap items-baseline justify-between gap-x-3 border-t border-line pt-1.5">
            <dt className="font-bold">Should be there now</dt>
            <dd className="num ml-auto whitespace-nowrap text-2xl font-extrabold">{balanceText(data.balance, currency)}</dd>
          </div>
        </dl>
      )}
      {!closed && (
        <div className="flex flex-wrap gap-2">
          {hasPermission(me.user, "cashbook.close") && button("Count drawer", onCount, true)}
          {hasPermission(me.user, "cashbook.entry") && button("Money in / out", onMoney)}
          {hasPermission(me.user, "cashbook.entry") && button("Move money", onMove)}
        </div>
      )}
    </section>
  );
}
