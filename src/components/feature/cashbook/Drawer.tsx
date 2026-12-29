"use client";

// Today's cash: this branch's drawer.
import { Loader2 } from "lucide-react";
import type { z } from "zod";
import { primaryButton, secondaryButton } from "@/components/feature/settings/Field.tsx";
import { RetryNotice } from "@/components/feature/stock/RetryNotice.tsx";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { useBranch } from "@/lib/branch-store.ts";
import { balanceText, countedAtText, DAY, signedMoneyText, type CashHere } from "@/lib/cashbook.ts";
import type { countRow, drawerResponse } from "@/shared/cashbook-schemas.ts";
import { hasPermission } from "@/shared/permissions.ts";
import { Figure } from "./Figure.tsx";

// The drawer's amounts are asked for, and shown, only with cashbook.view: whoever only counts must not see beforehand
// what should be in it. `data` and `last` are null for them.
export function Drawer({
  here,
  data,
  last,
  error,
  onRetry,
  closed,
  onCount,
  onCounts,
}: {
  here: CashHere | null;
  data: z.infer<typeof drawerResponse> | null;
  last: z.infer<typeof countRow> | null;
  error: string | null;
  onRetry: () => void;
  closed: boolean;
  onCount: () => void;
  onCounts: () => void;
}) {
  const { me } = useSession();
  const { currency, timezone } = me.shop;
  const branchId = useBranch((state) => state.activeBranchId);
  const branch = me.branches.find((b) => b.id === branchId);
  const views = hasPermission(me.user, "cashbook.view");
  const counts = hasPermission(me.user, "cashbook.close");

  const since = data?.counted ? data.since : (here?.lastCountAt ?? null);
  const never = data !== null ? !data.counted : here !== null && here.lastCountAt === null;
  const stale = since !== null && Date.now() - new Date(since).getTime() > DAY;
  const loading = (views ? data === null : here === null) && error === null;
  const off = last !== null && last.expected !== null ? last.difference : null;

  const button = (label: string, onClick: () => void, className: string, id?: string) => (
    <button
      id={id}
      type="button"
      // Focus moves here first, so the dialog gives it back to this button.
      onClick={(event) => {
        event.currentTarget.focus();
        onClick();
      }}
      className={`${className} whitespace-nowrap`}
    >
      {label}
    </button>
  );

  return (
    <section aria-label="Cash" className="min-w-0 space-y-3 py-4 lg:px-6 lg:first:pl-0 lg:last:pr-0">
      <h3 className="min-w-0 text-base font-semibold text-ink [overflow-wrap:anywhere]">
        Cash
        {branch && <span className="ml-2 text-sm font-medium text-ink-muted">{`Drawer · ${branch.name}`}</span>}
      </h3>
      {error !== null && <RetryNotice message={error} onRetry={onRetry} />}
      {loading && (
        <p className="flex items-center gap-2 text-[14px] text-ink-muted">
          <Loader2 size={16} className="animate-spin" aria-hidden /> Loading…
        </p>
      )}
      {never && <p className="text-[17px] font-semibold text-ink">{counts ? "Count the drawer to start." : "The drawer has not been counted yet."}</p>}
      {stale && <p className="rounded-2xl bg-warn-bg px-4 py-3 text-[15px] font-medium text-warn">{`Not counted since ${countedAtText(since!, timezone)}.`}</p>}
      {(data?.counted || since !== null) && (
        <dl>
          {data?.counted && <Figure label="Expected in drawer" value={balanceText(data.balance, currency)} strong />}
          {since !== null && <Figure label="Last counted" value={[last && balanceText(last.counted, currency), countedAtText(last?.at ?? since, timezone)].filter(Boolean).join(" · ")} />}
          {off !== null && <Figure label="Difference then" value={/[1-9]/.test(off) ? signedMoneyText(off, currency) : balanceText(off, currency)} tone={/[1-9]/.test(off) ? (off.startsWith("-") ? "text-danger" : "text-success") : undefined} />}
        </dl>
      )}
      <div className="flex flex-wrap gap-2">
        {!closed && counts && button("Count drawer", onCount, primaryButton)}
        {(views || counts) && button("All counts", onCounts, secondaryButton, "all-counts")}
      </div>
    </section>
  );
}
