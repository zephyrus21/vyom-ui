"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import type { z } from "zod";
import { secondaryButton } from "@/components/feature/settings/Field.tsx";
import { ProductThumb } from "@/components/ui/ProductThumb.tsx";
import { api, messageOf } from "@/lib/api.ts";
import { priceRange } from "@/lib/money.ts";
import type { BillingProduct, billingProductsResponse } from "@/shared/billing-schemas.ts";

type Page = z.infer<typeof billingProductsResponse>;
type Loaded = { key: string; total: number; items: BillingProduct[] };

const chip = (pressed: boolean) =>
  `min-h-11 max-w-[70vw] shrink-0 rounded-xl border px-4 py-1.5 text-[14px] font-bold text-ink [overflow-wrap:anywhere] ${pressed ? "border-primary bg-surface-dark" : "border-line bg-panel"}`;

// The products to tap, 48 at a time: by category, or those matching what is typed. A shop can hide the tiles; then only
// what is typed finds products.
export function Tiles({
  search,
  showTiles,
  categories,
  currency,
  onPick,
}: {
  search: string;
  showTiles: boolean;
  categories: { id: string; name: string }[];
  currency: string;
  onPick: (row: BillingProduct) => void;
}) {
  const [categoryId, setCategoryId] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [failure, setFailure] = useState<{ key: string; message: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const latest = useRef("");

  const wanted = showTiles || search !== "";
  const category = showTiles ? categoryId : "";
  const key = JSON.stringify([search, category, attempt]);
  const path = (offset: number) => {
    const params = new URLSearchParams({ offset: String(offset) });
    if (search) params.set("search", search);
    if (category) params.set("categoryId", category);
    return `/billing/products?${params}`;
  };

  useEffect(() => {
    latest.current = key;
    if (!wanted) return;
    api<Page>("GET", path(0)).then(
      (page) => latest.current === key && setLoaded({ key, ...page }),
      (failed: unknown) => latest.current === key && setFailure({ key, message: messageOf(failed) }),
    );
    // `key` holds everything the path is made of.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, wanted]);

  const more = () => {
    if (busy || loaded === null || loaded.key !== key) return;
    setBusy(true);
    api<Page>("GET", path(loaded.items.length)).then(
      (page) => {
        setBusy(false);
        const known = new Set(loaded.items.map((r) => r.id));
        if (latest.current === key) setLoaded({ key, total: page.total, items: [...loaded.items, ...page.items.filter((r) => !known.has(r.id))] });
      },
      (failed: unknown) => {
        setBusy(false);
        if (latest.current === key) setFailure({ key, message: messageOf(failed) });
      },
    );
  };

  const error = failure !== null && failure.key === key ? failure.message : null;
  const stale = loaded !== null && loaded.key !== key;

  return (
    <div className="min-w-0 space-y-3">
      {showTiles && categories.length > 0 && (
        <div role="group" aria-label="Category" className="flex gap-2 overflow-x-auto pb-1">
          {[{ id: "", name: "All" }, ...categories].map((c) => (
            <button key={c.id} type="button" aria-pressed={categoryId === c.id} onClick={() => setCategoryId(c.id)} className={chip(categoryId === c.id)}>
              {c.name}
            </button>
          ))}
        </div>
      )}

      {!wanted && <p className="text-[14px] text-ink-muted">Scan a barcode, or type a name to find a product.</p>}
      {error !== null && (
        <div className="flex flex-wrap items-center gap-3">
          <p role="alert" className="text-[14px] font-semibold text-ink">
            {error}
          </p>
          <button type="button" onClick={() => setAttempt((n) => n + 1)} className={secondaryButton}>
            Try again
          </button>
        </div>
      )}
      {wanted && loaded === null && error === null && (
        <p className="flex items-center gap-2 text-[14px] text-ink-muted">
          <Loader2 size={16} className="animate-spin" aria-hidden /> Loading products…
        </p>
      )}

      {wanted && loaded !== null && (
        <div aria-busy={stale} className={`space-y-3 ${stale ? "opacity-60" : ""}`}>
          {loaded.items.length === 0 && <p className="text-[14px] text-ink-muted">{search ? "No products match." : "No products yet."}</p>}
          <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {loaded.items.map((row) => {
              const price = row.asksPrice ? "Price asked" : priceRange(row.variants.map((v) => v.price), currency);
              return (
                <li key={row.id} className="min-w-0">
                  <button
                    type="button"
                    aria-label={`Add ${row.name}, ${row.asksPrice ? "price asked" : price}`}
                    onClick={(event) => {
                      // So that the option chooser gives the focus back to this tile.
                      event.currentTarget.focus();
                      onPick(row);
                    }}
                    className="flex h-full min-h-11 w-full flex-col items-start gap-1.5 rounded-2xl border border-line bg-panel p-2.5 text-left"
                  >
                    {row.photoVersion !== null && <ProductThumb productId={row.id} name={row.name} photoVersion={row.photoVersion} size={48} />}
                    <span className="w-full text-[14px] font-bold text-ink [overflow-wrap:anywhere]">{row.name}</span>
                    <span className="num mt-auto w-full text-[14px] font-semibold text-ink-muted [overflow-wrap:anywhere]">{price}</span>
                  </button>
                </li>
              );
            })}
          </ul>
          {!stale && loaded.items.length < loaded.total && (
            <div className="flex justify-center">
              <button type="button" onClick={more} aria-disabled={busy} className={`${secondaryButton} aria-disabled:opacity-60`}>
                {busy && <Loader2 size={16} className="animate-spin" aria-hidden />}
                Show more
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
