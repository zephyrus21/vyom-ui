"use client";

import { useEffect, useRef, useState, type ComponentProps } from "react";
import { Loader2 } from "lucide-react";
import type { z } from "zod";
import { secondaryButton, labelClass, selectClass } from "@/components/feature/settings/Field.tsx";
import { ProductDetail } from "@/components/feature/stock/ProductDetail.tsx";
import { PutBack, type Used } from "@/components/feature/stock/PutBack.tsx";
import { RetryNotice } from "@/components/feature/stock/RetryNotice.tsx";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { Modal } from "@/components/ui/Modal.tsx";
import { api, messageOf } from "@/lib/api.ts";
import { useBranch } from "@/lib/branch-store.ts";
import { moneyText } from "@/lib/money.ts";
import { usesWithoutCost, variantLabel } from "@/lib/stock-form.ts";
import type { usesResponse } from "@/shared/consumable-schemas.ts";
import { parseQty } from "@/shared/decimal.ts";
import { hasPermission } from "@/shared/permissions.ts";
import { todayIn } from "@/shared/stock-rules.ts";

type Page = z.infer<typeof usesResponse>;

// The uses the API answers `query` with, newest first, each with what can still be put back.
function Uses({ query, stamp, named, empty, closed, onChanged }: { query: string; stamp: number; named: boolean; empty: string; closed: boolean; onChanged: () => void }) {
  const { me } = useSession();
  const [page, setPage] = useState<(Page & { query: string }) | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [putting, setPutting] = useState<Used | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const afterPutBack = useRef(false);
  // The button that opened Put back goes with what was put back, once the new rows are here.
  useEffect(() => {
    if (afterPutBack.current && document.activeElement === document.body) listRef.current?.focus();
    afterPutBack.current = false;
  }, [page]);
  const mayPutBack = !closed && hasPermission(me.user, "consumables.issue");
  const when = new Intl.DateTimeFormat("en-IN", { timeZone: me.shop.timezone, dateStyle: "medium", timeStyle: "short" });

  useEffect(() => {
    let newest = true;
    api<Page>("GET", `/consumables/uses?${query}`).then(
      (read) => newest && (setPage({ ...read, query }), setError(null)),
      (failed: unknown) => newest && setError(messageOf(failed)),
    );
    return () => {
      newest = false;
    };
  }, [query, stamp, attempt]);

  const shown = page?.query === query ? page : null;

  const more = async () => {
    if (busy || !shown?.next) return;
    setBusy(true);
    try {
      const next = await api<Page>("GET", `/consumables/uses?${query}&before=${shown.next}`);
      setPage((p) => p && { ...p, items: [...p.items, ...next.items], next: next.next });
      setError(null);
    } catch (failed) {
      setError(messageOf(failed));
    }
    setBusy(false);
  };

  return (
    <div ref={listRef} tabIndex={-1} className="space-y-3 focus:outline-none">
      {error !== null && <RetryNotice message={error} onRetry={() => setAttempt((n) => n + 1)} />}
      {shown === null && error === null && (
        <p className="flex items-center gap-2 text-[14px] text-ink-muted">
          <Loader2 size={16} className="animate-spin" aria-hidden /> Loading…
        </p>
      )}
      {shown?.items.length === 0 && <p className="text-[14px] text-ink-muted">{empty}</p>}
      <ul className="divide-y divide-line-soft">
        {shown?.items.map((u) => (
          <li key={u.id} className="space-y-1 py-2.5 text-[14px] [overflow-wrap:anywhere]">
            {named && <p className="font-semibold text-ink">{u.name}</p>}
            <p className="num font-semibold text-ink">{`Used ${u.qty} ${u.unitName}${u.byCount ? ", by count" : ""}`}</p>
            <p className="text-[13px] text-ink-muted">
              <time dateTime={u.createdAt}>{when.format(new Date(u.createdAt))}</time> · by {u.actorName}
            </p>
            {u.personName !== null && <p className="text-[13px] text-ink-muted">{`Taken by ${u.personName}`}</p>}
            {u.reason && <p className="text-[13px] text-ink-muted">{`Reason: ${u.reason}`}</p>}
            {u.notes !== "" && <p className="text-[13px] text-ink-muted">{u.notes}</p>}
            {parseQty(u.left) === 0n ? (
              <p className="text-[13px] text-ink-muted">All put back</p>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                <p className="num text-[13px] text-ink">{`${u.left} ${u.unitName} can still be put back`}</p>
                {mayPutBack && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.currentTarget.focus();
                      setPutting({ id: u.id, name: u.name, left: u.left, unit: u.unitName });
                    }}
                    className={secondaryButton}
                  >
                    Put back
                  </button>
                )}
              </div>
            )}
          </li>
        ))}
      </ul>
      {shown?.next && (
        <button type="button" onClick={() => void more()} aria-disabled={busy} className={`${secondaryButton} w-full aria-disabled:opacity-60`}>
          Show more
        </button>
      )}
      {putting !== null && (
        <PutBack
          used={putting}
          onClose={(sent) => {
            setPutting(null);
            if (!sent) return;
            afterPutBack.current = true;
            onChanged();
          }}
        />
      )}
    </div>
  );
}

// One item's uses: those of one variant at a time, as the API lists them.
function ItemUses({ variants, name, stamp, closed, onChanged }: { variants: { id: string; optionValues: string[] }[]; name: string; stamp: number; closed: boolean; onChanged: () => void }) {
  const [chosen, setChosen] = useState("");
  const id = variants.some((v) => v.id === chosen) ? chosen : variants[0]!.id;
  return (
    <section aria-labelledby="uses-title" className="space-y-3">
      <h3 id="uses-title" className="text-[15px] font-semibold text-ink">
        Uses
      </h3>
      {variants.length > 1 && (
        <div>
          <label htmlFor="uses-variant" className={labelClass}>
            Uses of
          </label>
          <select id="uses-variant" value={id} onChange={(e) => setChosen(e.target.value)} className={selectClass}>
            {variants.map((v) => (
              <option key={v.id} value={v.id}>
                {variantLabel(v.optionValues) || name}
              </option>
            ))}
          </select>
        </div>
      )}
      <Uses query={`variantId=${id}`} stamp={stamp} named={false} empty="Nothing has been used in this branch yet." closed={closed} onChanged={onChanged} />
    </section>
  );
}

// One consumable: what the stock detail shows of a product (stock by expiry, deliveries, cost where it may be seen),
// and its uses.
export function ConsumableView(props: Omit<ComponentProps<typeof ProductDetail>, "extra">) {
  return (
    <ProductDetail
      {...props}
      extra={(product, stamp, changed, closed) => <ItemUses variants={product.variants} name={product.name} stamp={stamp} closed={closed} onChanged={changed} />}
    />
  );
}

// The fourth tile: this month's uses, with their worth for someone who may see cost and the dashboard, which works it out.
export function UsedThisMonth({ stamp, closed, className, onChanged }: { stamp: number; closed: boolean; className: string; onChanged: () => void }) {
  const { me } = useSession();
  const branch = useBranch((state) => state.activeBranchId);
  const [open, setOpen] = useState(false);
  const [worth, setWorth] = useState<{ branch: string | null; used: string; unknown: number } | null>(null);
  const [changes, setChanges] = useState(0);
  const today = todayIn(me.shop.timezone);
  const from = `${today.slice(0, 7)}-01`;
  const maySee = hasPermission(me.user, "dashboard.view") && hasPermission(me.user, "items.cost");

  useEffect(() => {
    if (!maySee || branch === null) return;
    let newest = true;
    api<{ used?: string; usedWithoutCost?: number }>("GET", `/dashboard/consumables?${new URLSearchParams({ from, to: today, branch })}`).then(
      (read) => newest && setWorth(read.used === undefined ? null : { branch, used: read.used, unknown: read.usedWithoutCost ?? 0 }),
      // The figure is a help only: the tile still opens the uses.
      () => newest && setWorth(null),
    );
    return () => {
      newest = false;
    };
  }, [maySee, branch, from, today, stamp]);

  return (
    <>
      <button type="button" aria-haspopup="dialog" onClick={(e) => (e.currentTarget.focus(), setOpen(true))} className={className}>
        Used this month
        {worth?.branch === branch && <span className="num font-normal">{moneyText(worth.used, me.shop.currency)}</span>}
      </button>
      {open && (
        <Modal title="Consumables used this month" onClose={() => setOpen(false)}>
          {worth?.branch === branch && worth.unknown > 0 && (
            <div className="mb-3">
              <p className="num text-xl font-semibold text-ink">{moneyText(worth.used, me.shop.currency)}</p>
              <p className="text-[13px] text-ink-muted">{usesWithoutCost(worth.unknown)}</p>
            </div>
          )}
          <Uses
            query={`from=${from}`}
            stamp={stamp + changes}
            named
            empty="No consumables have been used in this branch this month."
            closed={closed}
            onChanged={() => {
              setChanges((n) => n + 1);
              onChanged();
            }}
          />
        </Modal>
      )}
    </>
  );
}
