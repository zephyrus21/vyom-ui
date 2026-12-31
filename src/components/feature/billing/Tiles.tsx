"use client";

import { useEffect, useRef, useState } from "react";
import { LayoutGrid, List, Loader2, Minus, Plus } from "lucide-react";
import type { z } from "zod";
import { secondaryButton } from "@/components/feature/settings/Field.tsx";
import { card } from "@/components/ui/Page.tsx";
import { chip } from "@/components/ui/Tabs.tsx";
import { ProductThumb } from "@/components/ui/ProductThumb.tsx";
import { api, messageOf } from "@/lib/api.ts";
import { priceRange } from "@/lib/money.ts";
import { toneOf } from "@/lib/tone.ts";
import type { BillingProduct, billingProductsResponse } from "@/shared/billing-schemas.ts";

type Page = z.infer<typeof billingProductsResponse>;
type Loaded = { key: string; total: number; items: BillingProduct[] };

// The choice of the two views, remembered on this device as the last way of paying is.
const VIEW_KEY = "vyom-products-view";
type View = "tiles" | "list";
function readView(): View {
  try {
    return localStorage.getItem(VIEW_KEY) === "list" ? "list" : "tiles";
  } catch {
    return "tiles";
  }
}
function writeView(view: View): void {
  try {
    localStorage.setItem(VIEW_KEY, view);
  } catch {
    // Not remembered: tiles next time.
  }
}

// The products to tap, 48 at a time: by category, or those matching what is typed. A shop can hide the tiles; then only
// what is typed finds products.
export function Tiles({
  search,
  showTiles,
  categories,
  currency,
  counts,
  stepped,
  first,
  onPick,
  onStep,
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
  // The products that are on the bill in one line only: in the list, minus and plus change that line.
  stepped: ReadonlySet<string>;
  onStep: (productId: string, by: 1 | -1) => void;
}) {
  const [categoryId, setCategoryId] = useState("");
  const [view, setView] = useState<View>(readView);
  const choose = (next: View) => {
    setView(next);
    writeView(next);
  };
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

  // The categories, then the products: one column, as Billing lays them out.
  return (
    <div className="min-w-0 space-y-3">
      <div className="-mx-3.5 flex items-center gap-2 px-3.5 py-1 lg:mx-0 lg:px-0">
        {showTiles && categories.length > 0 && (
          <div role="group" aria-label="Category" className="flex min-w-0 flex-1 gap-2 overflow-x-auto py-1 lg:max-h-[10.5rem] lg:flex-wrap lg:overflow-y-auto">
            {[{ id: "", name: "All" }, ...categories].map((c) => (
              <button
                key={c.id}
                type="button"
                aria-pressed={categoryId === c.id}
                onClick={() => setCategoryId(c.id)}
                className={chip}
              >
                {c.name}
              </button>
            ))}
          </div>
        )}
        <div role="group" aria-label="View" className="ml-auto flex shrink-0 rounded-control bg-surface-dark p-[3px]">
          {([["tiles", "Tiles", LayoutGrid], ["list", "List", List]] as const).map(([value, label, Icon]) => (
            // Icons only below a phone's sm width, so the row keeps its categories in view; the name is still read out.
            <button key={value} type="button" aria-pressed={view === value} onClick={() => choose(value)} className="flex min-h-11 min-w-11 items-center justify-center gap-[7px] rounded-segment px-3 font-semibold text-ink-muted sm:px-[15px] aria-pressed:bg-panel dark:aria-pressed:bg-ink/15 aria-pressed:text-ink aria-pressed:shadow-sm">
              <Icon size={18} aria-hidden />
              <span className="sr-only sm:not-sr-only">{label}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="min-w-0 space-y-3">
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
            <div className="@container">
            <ul className={view === "list" ? `${card} divide-y divide-line-soft px-1.5! py-1! @xl:grid @xl:grid-cols-2 @xl:gap-x-5 @xl:divide-y-0 @xl:py-2! lg:px-2.5!` : "grid grid-cols-[repeat(auto-fill,minmax(104px,1fr))] gap-2.5 lg:grid-cols-[repeat(auto-fill,minmax(150px,1fr))] lg:gap-3"}>
              {rows.map((row) => {
                const price = row.asksPrice ? null : priceRange(row.variants.map((v) => v.price), currency);
                const count = counts[row.id];
                const photo = row.photoVersion !== null;
                const tone = toneOf(row.categoryId, categories);
                const label = `Add ${row.name}, ${price ?? "price asked"}${count ? `, ${count} on the bill` : ""}`;
                if (view === "list")
                  return (
                    <li key={row.id} className={`flex min-w-0 items-center rounded-2xl py-1 hover:bg-ink/5 ${first?.id === row.id ? "ring-[3px] ring-inset ring-ink" : ""}`}>
                      <button
                        type="button"
                        aria-label={label}
                        onClick={(event) => {
                          event.currentTarget.focus();
                          onPick(row);
                        }}
                        className="flex min-h-[60px] min-w-0 flex-1 items-center gap-3 rounded-2xl px-2 py-1.5 text-left"
                      >
                        <ProductThumb productId={row.id} name={row.name} photoVersion={row.photoVersion} size={54} tone={tone} />
                        <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                          <span className="block text-[16px] font-semibold leading-tight">{row.name}</span>
                          <span className="block text-sm text-ink-muted">
                            {price === null ? "Price asked" : (
                              <>
                                <span className="num text-base font-bold text-ink">{price}</span>
                                {` / ${row.unitName}`}
                              </>
                            )}
                          </span>
                        </span>
                        {count && !stepped.has(row.id) && <em className="num grid h-7 min-w-7 shrink-0 place-items-center rounded-full bg-deep px-[7px] text-base font-bold not-italic text-white">{count}</em>}
                        {!stepped.has(row.id) && (
                          <span aria-hidden className="grid h-12 w-11 shrink-0 place-items-center rounded-[14px] ring-1 ring-inset ring-ink/20">
                            <Plus size={19} />
                          </span>
                        )}
                      </button>
                      {stepped.has(row.id) && (
                        <span className="mr-2 flex shrink-0 items-center rounded-[14px] bg-tint">
                          <button type="button" aria-label={`Take one ${row.name} off`} onClick={() => onStep(row.id, -1)} className="press grid h-12 w-11 place-items-center rounded-[14px]">
                            <Minus size={18} aria-hidden />
                          </button>
                          <span className="num min-w-7 px-0.5 text-center text-lg font-bold">{count}</span>
                          <button type="button" aria-label={`Put one more ${row.name} on`} onClick={() => onStep(row.id, 1)} className="press grid h-12 w-11 place-items-center rounded-[14px] bg-primary text-on-primary">
                            <Plus size={19} aria-hidden />
                          </button>
                        </span>
                      )}
                    </li>
                  );
                // A long price is written smaller; it breaks only at the spaces of a range.
                const long = Math.max(...(price ?? "").split(" ").map((part) => part.length));
                return (
                  <li key={row.id} className="min-w-0">
                    <button
                      type="button"
                      aria-label={label}
                      onClick={(event) => {
                        // So that the option chooser gives the focus back to this tile.
                        event.currentTarget.focus();
                        onPick(row);
                      }}
                      className={`${tone} flex h-full min-h-[112px] w-full flex-col items-start justify-between gap-1 rounded-[18px] p-[13px] text-left hover:brightness-[.97] motion-safe:transition-transform motion-safe:active:scale-95 lg:min-h-[132px] ${first?.id === row.id ? "ring-[3px] ring-ink" : ""}`}
                    >
                      {photo && <ProductThumb productId={row.id} name={row.name} photoVersion={row.photoVersion} size={34} tone={tone} />}
                      <span className={`w-full font-semibold leading-[1.15] [overflow-wrap:anywhere] ${photo ? "line-clamp-2" : "line-clamp-3"}`}>{row.name}</span>
                      <span className="mt-auto flex w-full flex-wrap items-end justify-between gap-1">
                        {price === null ? (
                          <span className="min-w-0 text-[15px] font-medium">Price asked</span>
                        ) : (
                          <span className={`num min-w-0 max-w-full font-bold ${long > 13 ? "text-[12px] lg:text-[15px]" : long > 10 ? "text-[14px] lg:text-[17px]" : "text-[18px]"}`}>
                            {price}
                            {/* Sold by the piece goes without saying. */}
                            {row.unitName !== "pcs" && <small className="whitespace-nowrap text-[13px] font-normal opacity-85">{` / ${row.unitName}`}</small>}
                          </span>
                        )}
                        {count && (
                          <em className="num ml-auto grid h-7 min-w-7 shrink-0 place-items-center rounded-full bg-deep px-[7px] text-base font-bold not-italic text-white">{count}</em>
                        )}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
            </div>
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
    </div>
  );
}
