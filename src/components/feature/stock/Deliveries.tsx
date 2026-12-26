"use client";

import { useEffect, useState } from "react";
import type { z } from "zod";
import { PurchaseView } from "@/components/feature/purchases/PurchaseView.tsx";
import { secondaryButton } from "@/components/feature/settings/Field.tsx";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { api, messageOf } from "@/lib/api.ts";
import { countText } from "@/lib/purchase-form.ts";
import { dayText, money } from "@/lib/receipt-text.ts";
import { hasPermission } from "@/shared/permissions.ts";
import type { productDeliveriesResponse } from "@/shared/purchase-schemas.ts";
import { RetryNotice } from "./RetryNotice.tsx";

type Page = z.infer<typeof productDeliveriesResponse>;
type Delivery = Page["items"][number];

// What a delivery without a supplier's name is called.
const KIND: Record<Delivery["kind"], string> = {
  purchase: "Purchase", made: "Made here", in: "Stock in", opening: "Opening stock", before: "Stock from before", back: "Came back", replacement: "Replacement",
};
const from = (d: Delivery) => (!d.supplierName ? KIND[d.kind] : d.kind === "replacement" ? `Replacement from ${d.supplierName}` : d.supplierName);

// What came into this branch of one product, newest first. `stamp` changes when the stock did.
export function Deliveries({ productId, stamp, onChanged }: { productId: string; stamp: number; onChanged: () => void }) {
  const { me } = useSession();
  const { currency } = me.shop;
  const [page, setPage] = useState<Page | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const maySee = hasPermission(me.user, "suppliers.view");

  useEffect(() => {
    let newest = true;
    api<Page>("GET", `/products/${productId}/deliveries`).then(
      (read) => newest && (setPage(read), setError(null)),
      (failed: unknown) => newest && setError(messageOf(failed)),
    );
    return () => {
      newest = false;
    };
  }, [productId, stamp, attempt]);

  const more = async () => {
    if (busy || !page) return;
    setBusy(true);
    try {
      const next = await api<Page>("GET", `/products/${productId}/deliveries?before=${page.items.at(-1)!.id}`);
      setPage((p) => p && { items: [...p.items, ...next.items], more: next.more });
      setError(null);
    } catch (failed) {
      setError(messageOf(failed));
    }
    setBusy(false);
  };

  return (
    <section aria-labelledby="deliveries-title" className="space-y-3">
      <h3 id="deliveries-title" className="text-[15px] font-semibold text-ink">
        Deliveries
      </h3>
      {error !== null && <RetryNotice message={error} onRetry={() => setAttempt((n) => n + 1)} />}
      {page?.items.length === 0 && <p className="text-[14px] text-ink-muted">Nothing has come into this branch yet.</p>}
      <ul className="divide-y divide-line-soft">
        {page?.items.map((d) => {
          const what = `${dayText(d.day)} · ${from(d)}`;
          const line = { packSize: d.packSize, unitName: d.unitName, pieceName: d.pieceName, inPieces: false };
          return (
            <li key={d.id} className="py-2.5 text-[14px]">
              {maySee && d.purchaseId !== null ? (
                <button
                  type="button"
                  aria-haspopup="dialog"
                  onClick={(e) => (e.currentTarget.focus(), setOpen(d.purchaseId))}
                  className="min-h-11 max-w-full text-left font-semibold text-ink underline [overflow-wrap:anywhere]"
                >
                  {what}
                </button>
              ) : (
                <p className="font-semibold text-ink [overflow-wrap:anywhere]">{what}</p>
              )}
              <p className="text-ink-muted [overflow-wrap:anywhere]">{d.name}</p>
              <p className="num text-ink">{`${countText(d.left, line)} left of ${countText(d.qty, line)}`}</p>
              <p className="num text-[13px] text-ink-muted [overflow-wrap:anywhere]">
                {[
                  d.cost === undefined ? "" : d.cost === null ? "Cost not known yet" : `Cost ${money(d.cost, currency)} per ${d.unitName}`,
                  d.expiryDates.length > 0 ? `Expires ${d.expiryDates.map(dayText).join(", ")}` : "",
                ].filter(Boolean).join(" · ")}
              </p>
            </li>
          );
        })}
      </ul>
      {page?.more && (
        <button type="button" onClick={() => void more()} aria-disabled={busy} className={`${secondaryButton} w-full aria-disabled:opacity-60`}>
          Show more
        </button>
      )}
      {open !== null && <PurchaseView id={open} onClose={() => setOpen(null)} onChanged={onChanged} />}
    </section>
  );
}
