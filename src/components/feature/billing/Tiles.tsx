"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import type { z } from "zod";
import { secondaryButton } from "@/components/feature/settings/Field.tsx";
import { ProductThumb } from "@/components/ui/ProductThumb.tsx";
import { api, messageOf } from "@/lib/api.ts";
import { priceRange } from "@/lib/money.ts";
import { toneOf } from "@/lib/tone.ts";
import type { BillingProduct, billingProductsResponse } from "@/shared/billing-schemas.ts";

type Page = z.infer<typeof billingProductsResponse>;
type Loaded = { key: string; total: number; items: BillingProduct[] };

// A category in the list at the left, or in the line under the search on a phone.
const chip =
  "flex min-h-11 max-w-[70vw] shrink-0 items-center gap-2.5 rounded-xl px-3 text-left text-base text-ink-muted [overflow-wrap:anywhere] aria-pressed:bg-ink/5 aria-pressed:font-semibold aria-pressed:text-ink lg:w-full lg:max-w-none";

// The products to tap, 48 at a time: by category, or those matching what is typed. A shop can hide the tiles; then only
// what is typed finds products.
export function Tiles({
  search,
  showTiles,
  categories,
  currency,
  counts,
  first,
  onPick,
}: {
  search: string;
  showTiles: boolean;
  categories: { id: string; name: string }[];
  currency: string;
  // What is on the bill, by product id.
  counts: Record<string, string>;
  // The one Enter would add: shown first and outlined, whatever category is chosen.
  first: BillingProduct | null;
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
  const rows = first === null ? (loaded?.items ?? []) : [first, ...(loaded?.items ?? []).filter((r) => r.id !== first.id)];

  // Two items of a two-column grid that Billing lays out: the categories, and the products beside them.
  return (
    <>
      {showTiles && categories.length > 0 && (
        <div role="group" aria-label="Category" className="-mx-3.5 flex gap-1 overflow-x-auto px-3.5 py-2 lg:sticky lg:top-0 lg:col-start-1 lg:row-span-2 lg:row-start-1 lg:mx-0 lg:mr-3.5 lg:w-[138px] lg:max-h-[calc(100dvh-var(--bar)-var(--edge)-44px)] lg:flex-col lg:self-start lg:overflow-y-auto lg:p-1 min-[1181px]:w-[176px]">
          {[{ id: "", name: "All" }, ...categories].map((c) => (
            <button key={c.id} type="button" aria-pressed={categoryId === c.id} onClick={() => setCategoryId(c.id)} className={chip}>
              {c.id !== "" && <span aria-hidden className={`${toneOf(c.id, categories)} h-2.5 w-2.5 shrink-0 rounded-full bg-[oklch(from_currentColor_.74_.11_h)]`} />}
              <span className="min-w-0">{c.name}</span>
            </button>
          ))}
        </div>
      )}

      {/* Below the scan box, which lies over the top of this cell. */}
      <div className="min-w-0 space-y-3 pt-4 lg:col-start-2 lg:row-start-2 lg:pt-[74px]">
        {!wanted && <p className="text-[15px] text-ink-muted">Scan a barcode, or type a name to find a product.</p>}
        {error !== null && (
          <div className="flex flex-wrap items-center gap-3">
            <p role="alert" className="text-[14px] font-medium text-ink">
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
            {rows.length === 0 && <p className="text-[15px] text-ink-muted">{search ? "No products match." : "No products yet."}</p>}
            <ul className="grid grid-cols-[repeat(auto-fill,minmax(104px,1fr))] gap-2 lg:grid-cols-[repeat(auto-fill,minmax(128px,1fr))] lg:gap-2.5 min-[1181px]:grid-cols-[repeat(auto-fill,minmax(142px,1fr))]">
              {rows.map((row) => {
                const price = row.asksPrice ? null : priceRange(row.variants.map((v) => v.price), currency);
                const count = counts[row.id];
                const photo = row.photoVersion !== null;
                const tone = toneOf(row.categoryId, categories);
                // A long price is written smaller; it breaks only at the spaces of a range.
                const long = Math.max(...(price ?? "").split(" ").map((part) => part.length));
                return (
                  <li key={row.id} className="min-w-0">
                    <button
                      type="button"
                      aria-label={`Add ${row.name}, ${price ?? "price asked"}${count ? `, ${count} on the bill` : ""}`}
                      onClick={(event) => {
                        // So that the option chooser gives the focus back to this tile.
                        event.currentTarget.focus();
                        onPick(row);
                      }}
                      className={`${tone} flex h-full min-h-[112px] w-full flex-col items-start justify-between gap-1 rounded-[20px] px-3 py-[11px] text-left hover:brightness-[.97] motion-safe:transition-transform motion-safe:active:scale-95 lg:min-h-[116px] lg:rounded-[22px] lg:px-3.5 lg:py-[13px] ${first?.id === row.id ? "ring-[3px] ring-ink" : ""}`}
                    >
                      {photo && <ProductThumb productId={row.id} name={row.name} photoVersion={row.photoVersion} size={34} tone={tone} />}
                      <span className={`w-full text-[15px] font-semibold leading-[1.14] [overflow-wrap:anywhere] lg:text-base ${photo ? "line-clamp-2" : "line-clamp-3"}`}>{row.name}</span>
                      <span className="mt-auto flex w-full flex-wrap items-end justify-between gap-1">
                        {price === null ? (
                          <span className="min-w-0 text-[15px] font-medium">Price asked</span>
                        ) : (
                          <span className={`num min-w-0 max-w-full font-bold ${long > 13 ? "text-[12px] lg:text-[15px]" : long > 10 ? "text-[14px] lg:text-[17px]" : "text-[17px] lg:text-[19px]"}`}>
                            {price}
                            <small className="hidden whitespace-nowrap text-[14px] font-normal opacity-85 lg:inline">{` / ${row.unitName}`}</small>
                          </span>
                        )}
                        {count && (
                          <em className="num ml-auto grid h-[30px] min-w-[30px] shrink-0 place-items-center rounded-full bg-ink px-2 text-base font-bold not-italic text-panel lg:h-[34px] lg:min-w-[34px]">{count}</em>
                        )}
                      </span>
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
    </>
  );
}
