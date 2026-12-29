"use client";

import { useEffect, useRef, useState } from "react";
import { LayoutGrid, List, Loader2 } from "lucide-react";
import type { z } from "zod";
import { secondaryButton } from "@/components/feature/settings/Field.tsx";
import { ProductThumb } from "@/components/ui/ProductThumb.tsx";
import { api, messageOf } from "@/lib/api.ts";
import { priceRange } from "@/lib/money.ts";
import { toneOf } from "@/lib/tone.ts";
import type { BillingProduct, billingProductsResponse } from "@/shared/billing-schemas.ts";

type Page = z.infer<typeof billingProductsResponse>;
type Loaded = { key: string; total: number; items: BillingProduct[] };

// A category: its own colour, the chosen one outlined; "All" is black when chosen.
const chip =
  "flex min-h-11 max-w-full shrink-0 items-center rounded-full px-4 text-[15px] font-medium text-ink [overflow-wrap:anywhere] ring-1 ring-inset ring-ink/10 aria-pressed:ring-2 aria-pressed:ring-ink";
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
                className={`${c.id === "" ? "bg-panel aria-pressed:bg-ink aria-pressed:text-panel" : toneOf(c.id, categories)} ${chip}`}
              >
                {c.name}
              </button>
            ))}
          </div>
        )}
        <div role="group" aria-label="View" className="ml-auto flex shrink-0 gap-1 rounded-full bg-ink/5 p-1">
          {([["tiles", "Tiles", LayoutGrid], ["list", "List", List]] as const).map(([value, label, Icon]) => (
            // Icons only below a phone's sm width, so the row keeps its categories in view; the name is still read out.
            <button key={value} type="button" aria-pressed={view === value} onClick={() => choose(value)} className="flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-full px-2.5 text-[15px] font-medium text-ink sm:px-3 aria-pressed:bg-panel aria-pressed:shadow-card">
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
            <ul className={view === "list" ? "divide-y divide-line-soft" : "grid grid-cols-[repeat(auto-fill,minmax(104px,1fr))] gap-2 lg:grid-cols-[repeat(auto-fill,minmax(128px,1fr))] lg:gap-2.5 min-[1181px]:grid-cols-[repeat(auto-fill,minmax(132px,1fr))]"}>
              {rows.map((row) => {
                const price = row.asksPrice ? null : priceRange(row.variants.map((v) => v.price), currency);
                const count = counts[row.id];
                const photo = row.photoVersion !== null;
                const tone = toneOf(row.categoryId, categories);
                const label = `Add ${row.name}, ${price ?? "price asked"}${count ? `, ${count} on the bill` : ""}`;
                if (view === "list")
                  return (
                    <li key={row.id} className="min-w-0">
                      <button
                        type="button"
                        aria-label={label}
                        onClick={(event) => {
                          event.currentTarget.focus();
                          onPick(row);
                        }}
                        className={`flex min-h-12 w-full items-center gap-3 rounded-2xl px-2 py-2 text-left hover:bg-ink/5 ${first?.id === row.id ? "ring-[3px] ring-inset ring-ink" : ""}`}
                      >
                        {photo ? <ProductThumb productId={row.id} name={row.name} photoVersion={row.photoVersion} size={34} tone={tone} /> : <span aria-hidden className={`${tone} h-3.5 w-3.5 shrink-0 rounded-full`} />}
                        <span className="min-w-0 flex-1 text-[16px] font-semibold [overflow-wrap:anywhere]">{row.name}</span>
                        <span className="num min-w-0 shrink-0 text-right text-[16px] font-bold">{price === null ? "Price asked" : `${price} / ${row.unitName}`}</span>
                        {count && <em className="num grid h-[30px] min-w-[30px] shrink-0 place-items-center rounded-full bg-ink px-2 text-base font-bold not-italic text-panel">{count}</em>}
                      </button>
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
    </div>
  );
}
