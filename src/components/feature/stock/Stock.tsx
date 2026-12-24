"use client";

import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { Ellipsis, Loader2, PackageMinus, PackagePlus, Plus, Upload } from "lucide-react";
import type { z } from "zod";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { inputClass, labelClass, primaryButton, secondaryButton } from "@/components/feature/settings/Field.tsx";
import { Modal } from "@/components/ui/Modal.tsx";
import { useBranch } from "@/lib/branch-store.ts";
import { ApiError, api, messageOf } from "@/lib/api.ts";
import { moneyText } from "@/lib/money.ts";
import { shortText } from "@/lib/stock-form.ts";
import { toast } from "@/lib/ui-store.ts";
import { hasPermission, type PermissionKey } from "@/shared/permissions.ts";
import type { productListResponse, summaryResponse } from "@/shared/product-schemas.ts";
import { ProductRow, ROW_COLUMNS, type ProductListRow } from "./ProductRow.tsx";
import { ProductModal } from "./ProductModal.tsx";
import { ImportModal } from "./ImportModal.tsx";
import { ProductDetail } from "./ProductDetail.tsx";
import { StockInModal } from "./StockInModal.tsx";
import { StockOutModal } from "./StockOutModal.tsx";
import { CorrectCountModal } from "./CorrectCount.tsx";

type Sort = "added" | "name" | "stock" | "expiry";
type Query = { search: string; categoryId: string; status: "low" | "expiring" | "short" | null; sort: Sort };
type ListPage = z.infer<typeof productListResponse>;
type Summary = z.infer<typeof summaryResponse>;
type Category = { id: string; name: string };
// Loaded for one branch. `key` says which query it answers; `more` is the Show more request in flight, if any.
type Loaded = {
  key: string;
  branchId: string | null;
  list: ListPage;
  summary: Summary;
  more: { busy: boolean; error: string | null };
};
type Shop = { branchId: string | null; categories: Category[]; usesExpiry: boolean };
// What the row menu and the header buttons ask for.
export type StockDialog =
  | { kind: "product"; productId?: string }
  | { kind: "stockIn"; productId?: string }
  | { kind: "stockOut"; productId?: string }
  | { kind: "detail"; productId: string }
  | { kind: "count"; productId: string }
  | { kind: "import" };

const PAGE = 50;
const SEARCH_WAIT_MS = 250;
const SORTS: { value: Sort; label: string }[] = [
  { value: "added", label: "Newest first" },
  { value: "name", label: "Name (A–Z)" },
  { value: "stock", label: "Stock (low first)" },
  { value: "expiry", label: "Expiry (soonest)" },
];
const selectClass = "min-h-11 w-full min-w-0 rounded-xl border-[1.5px] border-line bg-panel px-3 text-[15px] text-ink outline-none focus:border-primary";
const menuItemClass = "flex min-h-11 w-full items-center rounded-xl border border-line bg-panel px-4 text-left text-[15px] font-bold text-ink";
const tileClass = (pressed: boolean, tone: string) =>
  `min-h-11 min-w-0 flex-1 basis-0 rounded-2xl border px-2 py-2 text-left lg:flex-none ${tone} ${pressed ? "border-primary ring-2 ring-primary" : "border-line"}`;

function listPath(query: Query, offset: number): string {
  const params = new URLSearchParams({ sort: query.sort, offset: String(offset) });
  if (query.search) params.set("search", query.search);
  if (query.categoryId) params.set("categoryId", query.categoryId);
  if (query.status) params.set("status", query.status);
  return `/products?${params}`;
}

// Pages can overlap when the list has shifted, so each product appears once.
function unique(rows: ProductListRow[]): ProductListRow[] {
  const seen = new Set<string>();
  return rows.filter((row) => (seen.has(row.id) ? false : (seen.add(row.id), true)));
}

function isFiltered(query: Query): boolean {
  return query.search !== "" || query.categoryId !== "" || query.status !== null;
}

// The result line, as sighted users read it and screen readers are told it.
function describe(total: number, loaded: number, filtered: boolean): string {
  if (total === 0) return filtered ? "No products match" : "No products yet";
  if (loaded < total) return `Showing ${loaded} of ${total} products`;
  return total === 1 ? "1 product" : `${total} products`;
}

// What a scan found: the product, and the size or colour the barcode belongs to.
function foundText(row: ProductListRow, code: string): string {
  const variant = row.optionNames.length > 0 ? row.variants.find((v) => v.barcode === code) : undefined;
  return `Found ${row.name}${variant ? `, ${variant.optionValues.join(" / ")}` : ""}`;
}

// The stock screen: tiles, search and filters, and the products of the active branch, 50 at a time.
// Each load carries the key it answers; only the newest load's answer is kept, and a branch change clears the rows.
export function Stock() {
  const { me } = useSession();
  const branchId = useBranch((state) => state.activeBranchId);
  const branch = me.branches.find((item) => item.id === branchId);
  const closed = branch !== undefined && !branch.isOpen && me.user.role !== "Owner";
  const can = (key: PermissionKey) => hasPermission(me.user, key);
  const canMenu = can("items.edit") || can("stock.view") || can("items.delete") || (!closed && (can("stock.in") || can("stock.out")));

  const [typed, setTyped] = useState("");
  const [query, setQuery] = useState<Query>({ search: "", categoryId: "", status: null, sort: "added" });
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<Loaded | null>(null);
  const [failure, setFailure] = useState<{ key: string; message: string } | null>(null);
  const [shop, setShop] = useState<Shop | null>(null);
  const [shopError, setShopError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const [found, setFound] = useState<string | null>(null);
  const [menuRow, setMenuRow] = useState<ProductListRow | null>(null);
  const [dialog, setDialog] = useState<StockDialog | null>(null);
  const [deleting, setDeleting] = useState<ProductListRow | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const generation = useRef(0);
  const shopGeneration = useRef(0);
  const pagesToLoad = useRef(1);
  const moreInFlight = useRef(false);
  const openOnLoad = useRef(false);
  const scrollTo = useRef<string | null>(null);
  const focusPlan = useRef<{ index: number } | null>(null);
  // A scan made while a stock line was saving, waiting for its dialog to close.
  const lateScan = useRef<{ complete: boolean } | null>(null);
  const [announce, setAnnounce] = useState("");

  const requestKey = JSON.stringify([query, branchId, attempt]);
  const current = result !== null && result.key === requestKey ? result : null;
  // Rows of the same branch stay on screen while a newer query loads; another branch's rows never do.
  const shown = result !== null && result.branchId === branchId ? result : null;
  const shopShown = shop !== null && shop.branchId === branchId ? shop : null;
  const loadError = failure !== null && failure.key === requestKey ? failure.message : null;
  const error = loadError ?? shopError;
  const busy = current === null && loadError === null;
  // Rows on screen answer the current query only when `current` is set; otherwise they are the previous query's and show dimmed.
  const stale = current === null;
  const filtered = isFiltered(query);
  const total = current?.list.total ?? 0;
  const loaded = current?.list.items.length ?? 0;
  const status = loadError !== null ? "Products could not be loaded" : busy ? "Loading products" : describe(total, loaded, filtered);

  const currency = me.shop.currency;
  // Typing waits for a pause. Enter (below) searches at once instead.
  useEffect(() => {
    const timer = setTimeout(() => setQuery((q) => (q.search === typed.trim() ? q : { ...q, search: typed.trim() })), SEARCH_WAIT_MS);
    return () => clearTimeout(timer);
  }, [typed]);

  // Categories and settings: read once per branch, and again on a reload.
  useEffect(() => {
    const id = ++shopGeneration.current;
    Promise.all([api<{ categories: Category[] }>("GET", "/lists"), api<{ usesExpiry: boolean }>("GET", "/shop/settings")]).then(
      ([lists, settings]) => {
        if (id !== shopGeneration.current) return;
        setShop({ branchId, categories: lists.categories, usesExpiry: settings.usesExpiry });
        setShopError(null);
      },
      (failed: unknown) => {
        if (id === shopGeneration.current) setShopError(messageOf(failed));
      },
    );
  }, [branchId, attempt]);

  // Products and tiles. A change of search, filter, sort or branch starts again from the first page;
  // a reload asks for as many pages as are on screen, so the list comes back in the same place.
  useEffect(() => {
    const id = ++generation.current;
    const key = JSON.stringify([query, branchId, attempt]);
    const pages = pagesToLoad.current;
    pagesToLoad.current = 1;
    const wantOpen = openOnLoad.current;
    openOnLoad.current = false;
    const offsets = Array.from({ length: pages }, (_, i) => i * PAGE);
    Promise.all([Promise.all(offsets.map((offset) => api<ListPage>("GET", listPath(query, offset)))), api<Summary>("GET", "/products/summary")]).then(
      ([pageList, summary]) => {
        if (id !== generation.current) return;
        const items = unique(pageList.flatMap((page) => page.items));
        const total = pageList[0].total;
        setResult({ key, branchId, list: { total, items }, summary, more: { busy: false, error: null } });
        setFailure(null);
        setAnnounce(describe(total, items.length, isFiltered(query)));
        const hit = wantOpen ? markMatch(items) : null;
        if (hit !== null) setAnnounce(foundText(hit, query.search));
      },
      (failed: unknown) => {
        // An older request that fails late must not replace the newer answer.
        if (id !== generation.current) return;
        focusPlan.current = null;
        setFailure({ key, message: messageOf(failed) });
        setAnnounce("Products could not be loaded");
      },
    );
  }, [query, branchId, attempt]);

  // Scrolls the found row into view once it is on screen.
  useEffect(() => {
    const id = scrollTo.current;
    if (id === null) return;
    const row = document.getElementById(`product-${id}`);
    if (row === null) return;
    (row.querySelector('[data-scanned="true"]') ?? row).scrollIntoView({ block: "center" });
    scrollTo.current = null;
  });

  // After a delete, or a Show more that loaded the last page, focus moves to the row that now sits where the change was.
  // It waits for that answer, and does not scroll.
  useEffect(() => {
    const plan = focusPlan.current;
    if (plan === null || result === null) return;
    focusPlan.current = null;
    // The person may have gone somewhere else while the reload ran; their focus stays there.
    if (document.activeElement !== null && document.activeElement !== document.body) return;
    const items = result.list.items;
    if (items.length === 0) {
      searchRef.current?.focus({ preventScroll: true });
      searchRef.current?.select();
      return;
    }
    const row = items[Math.min(plan.index, items.length - 1)];
    const target = document.getElementById(`actions-${row.id}`) ?? document.getElementById(`product-${row.id}`);
    target?.focus({ preventScroll: true });
  }, [result]);

  // Ruling S44: while no dialog is open and the focus is not in a field, a printable key (no Ctrl, Alt or Meta; not Space)
  // starts a scan. The box takes focus with its text selected, so the key replaces it and the rest of the scan lands there.
  // Enter and Space keep their meaning on a focused button.
  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey || event.key.length !== 1 || event.key === " ") return;
      if (document.querySelector('[role="dialog"]') !== null) return;
      const active = document.activeElement;
      if (active instanceof HTMLElement && (active.isContentEditable || ["INPUT", "SELECT", "TEXTAREA"].includes(active.tagName))) return;
      searchRef.current?.focus({ preventScroll: true });
      searchRef.current?.select();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  // A fine pointer gets the search box focused when the page opens, so a first scan is not lost.
  // Touch screens do not (the keyboard would cover the list), and nothing that already has focus loses it.
  useEffect(() => {
    if (typeof window.matchMedia !== "function" || !window.matchMedia("(pointer: fine)").matches) return;
    if (document.activeElement !== null && document.activeElement !== document.body) return;
    searchRef.current?.focus({ preventScroll: true });
  }, []);

  // Asks for as many pages as are on screen now, so a reload (Try again, or after a delete) comes back in the same place.
  const reload = () => {
    pagesToLoad.current = Math.max(1, Math.ceil((shown?.list.items.length ?? 0) / PAGE));
    setAttempt((n) => n + 1);
  };

  // A scan that a stock dialog handed over goes where one made on this screen goes.
  const takeScan = (text: string, complete: boolean) => {
    lateScan.current = { complete };
    setTyped(text);
    if (!complete) return;
    setFound(null);
    openOnLoad.current = true;
    setQuery((q) => ({ ...q, search: text }));
  };
  // Runs after the dialog has given the focus back, so the box takes it from there.
  useEffect(() => {
    const late = lateScan.current;
    if (dialog !== null || late === null) return;
    lateScan.current = null;
    searchRef.current?.focus({ preventScroll: true });
    const box = searchRef.current;
    if (late.complete) box?.select();
    else box?.setSelectionRange(box.value.length, box.value.length);
  }, [dialog]);

  // A barcode that matched exactly one product opens its row. Returns that product, or null.
  // It never touches the search box: the box was selected when Enter was pressed.
  function markMatch(items: ProductListRow[]): ProductListRow | null {
    const matches = items.filter((row) => row.matchedBarcode);
    if (matches.length !== 1) return null;
    setExpanded((open) => new Set(open).add(matches[0].id));
    setFound(matches[0].id);
    scrollTo.current = matches[0].id;
    return matches[0];
  }

  // Enter selects the box text at once, so the next scan replaces it whatever the answer does.
  // Enter on the search text already on screen keeps the loaded pages and only opens the match. A new text searches at once.
  const onSearchKey = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== "Enter") return;
    event.preventDefault();
    event.currentTarget.select();
    const text = typed.trim();
    setFound(null);
    setAnnounce("");
    if (current !== null && text === query.search) {
      const hit = markMatch(current.list.items);
      const message = hit !== null ? foundText(hit, text) : describe(current.list.total, current.list.items.length, filtered);
      // Cleared above; set on the next tick, so the same message is announced again.
      setTimeout(() => setAnnounce(message), 0);
      return;
    }
    openOnLoad.current = true;
    setQuery((q) => ({ ...q, search: text }));
  };

  const showMore = () => {
    if (current === null || moreInFlight.current) return;
    moreInFlight.current = true;
    const id = generation.current;
    const offset = current.list.items.length;
    setResult((r) => r && { ...r, more: { busy: true, error: null } });
    api<ListPage>("GET", listPath(query, offset)).then(
      (page) => {
        moreInFlight.current = false;
        if (id !== generation.current) return;
        const items = unique([...current.list.items, ...page.items]);
        // The button goes once the last page is in; focus then moves to the first new row.
        if (page.total <= items.length) focusPlan.current = { index: offset };
        setResult((r) => r && { ...r, list: { total: page.total, items }, more: { busy: false, error: null } });
        setAnnounce(describe(page.total, items.length, filtered));
      },
      (failed: unknown) => {
        moreInFlight.current = false;
        if (id === generation.current) setResult((r) => r && { ...r, more: { busy: false, error: messageOf(failed) } });
      },
    );
  };

  const toggle = (id: string) =>
    setExpanded((open) => {
      const next = new Set(open);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const remove = async (row: ProductListRow) => {
    const index = Math.max(0, shown?.list.items.findIndex((item) => item.id === row.id) ?? 0);
    setDeleteBusy(true);
    setDeleteError(null);
    try {
      await api<null>("DELETE", `/products/${row.id}`);
      setDeleting(null);
      toast("Product deleted", "success");
      focusPlan.current = { index };
      reload();
    } catch (failed) {
      if (failed instanceof ApiError && failed.code === "NOT_FOUND") {
        setDeleting(null);
        toast("Someone else has already deleted this product.", "info");
        focusPlan.current = { index };
        reload();
      } else {
        setDeleteError(messageOf(failed));
      }
    } finally {
      setDeleteBusy(false);
    }
  };

  const openDelete = (row: ProductListRow) => {
    setMenuRow(null);
    setDeleteError(null);
    setDeleting(row);
  };

  const clearFilters = () => {
    setTyped("");
    setQuery({ search: "", categoryId: "", status: null, sort: query.sort });
  };

  const setFilter = (patch: Partial<Query>) => setQuery((q) => ({ ...q, ...patch }));
  const statusTile = (status: "low" | "expiring" | "short") => setFilter({ status: query.status === status ? null : status });

  const actionsButton = (row: ProductListRow) =>
    canMenu ? (
      <button
        type="button"
        id={`actions-${row.id}`}
        aria-label={`Actions for ${row.name}`}
        aria-haspopup="dialog"
        // Focus moves here first, so the menu and the dialog it opens return focus to this button when they close.
        onClick={(event) => {
          event.currentTarget.focus();
          setMenuRow(row);
        }}
        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-line bg-panel text-ink"
      >
        <Ellipsis size={20} aria-hidden />
      </button>
    ) : null;

  return (
    <div className="min-w-0 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="min-w-0 text-2xl font-extrabold text-ink">Stock</h1>
        <div className="flex flex-wrap gap-2">
          {can("items.create") && (
            <button type="button" onClick={() => setDialog({ kind: "import" })} className={secondaryButton}>
              <Upload size={18} aria-hidden />
              <span className="sr-only sm:not-sr-only">Import</span>
            </button>
          )}
          {can("items.create") && (
            <button type="button" onClick={() => setDialog({ kind: "product" })} className={primaryButton}>
              <Plus size={18} aria-hidden />
              Add product
            </button>
          )}
        </div>
      </div>

      {closed && <p className="rounded-xl border border-line bg-panel px-4 py-3 text-[14px] font-semibold text-ink">{"This branch is closed. Its stock can't be changed."}</p>}

      <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-end sm:gap-2.5">
        <div className="col-span-2 min-w-0 sm:col-auto sm:min-w-[200px] sm:flex-1">
          <label htmlFor="stock-search" className="sr-only">
            Search or scan
          </label>
          <input
            ref={searchRef}
            id="stock-search"
            type="search"
            value={typed}
            onChange={(event) => setTyped(event.target.value)}
            onKeyDown={onSearchKey}
            maxLength={120}
            placeholder="Search or scan…"
            autoComplete="off"
            className={`${inputClass} w-full`}
          />
        </div>
        <div className="min-w-0 sm:w-48">
          <label htmlFor="stock-category" className={`${labelClass} sr-only sm:not-sr-only`}>
            Category
          </label>
          <select id="stock-category" value={query.categoryId} onChange={(event) => setFilter({ categoryId: event.target.value })} className={selectClass}>
            <option value="">All categories</option>
            {(shopShown?.categories ?? []).map((category) => (
              <option key={category.id} value={category.id}>
                {category.name}
              </option>
            ))}
          </select>
        </div>
        <div className="min-w-0 sm:w-48">
          <label htmlFor="stock-sort" className={`${labelClass} sr-only sm:not-sr-only`}>
            Sort by
          </label>
          <select id="stock-sort" value={query.sort} onChange={(event) => setFilter({ sort: event.target.value as Sort })} className={selectClass}>
            {SORTS.map((sort) => (
              <option key={sort.value} value={sort.value}>
                {sort.label}
              </option>
            ))}
          </select>
        </div>
        {!closed && can("stock.in") && (
          <button type="button" onClick={() => setDialog({ kind: "stockIn" })} className={`${secondaryButton} min-w-0`}>
            <PackagePlus size={18} aria-hidden />
            Stock in
          </button>
        )}
        {!closed && can("stock.out") && (
          <button type="button" onClick={() => setDialog({ kind: "stockOut" })} className={`${secondaryButton} min-w-0`}>
            <PackageMinus size={18} aria-hidden />
            Stock out
          </button>
        )}
      </div>

      {error !== null && (
        <div className="flex flex-wrap items-center gap-3">
          <p role="alert" className="text-[14px] font-semibold text-ink">
            {error}
          </p>
          <button type="button" onClick={reload} className={secondaryButton}>
            Try again
          </button>
        </div>
      )}

      {shown !== null && (
        <div aria-busy={busy} className={`transition-opacity ${stale ? "opacity-60" : ""}`}>
          <div className="flex gap-1.5 lg:grid lg:grid-cols-4 lg:gap-3">
            <div className="min-w-0 flex-1 basis-0 rounded-2xl border border-line bg-panel px-2 py-2 lg:flex-none">
              <p className="text-[13px] font-semibold text-ink-muted">Products</p>
              <p className="num text-lg font-extrabold lg:text-xl text-ink">{shown.summary.products}</p>
            </div>
            <div className="min-w-0 flex-[2] basis-0 rounded-2xl border border-line bg-panel px-2 py-2 lg:flex-none">
              <p className="text-[13px] font-semibold text-ink-muted">Stock value</p>
              <p className="num text-lg font-extrabold lg:text-xl text-ink [overflow-wrap:anywhere]">{moneyText(shown.summary.stockValue, currency)}</p>
            </div>
            <button type="button" aria-pressed={query.status === "low"} onClick={() => statusTile("low")} className={tileClass(query.status === "low", "bg-warn-bg")}>
              <span className="block text-[13px] font-semibold text-warn">Low or out</span>
              <span className="num block text-lg font-extrabold lg:text-xl text-ink">{shown.summary.lowOrOut}</span>
            </button>
            {shopShown?.usesExpiry && (
              <button
                type="button"
                aria-pressed={query.status === "expiring"}
                onClick={() => statusTile("expiring")}
                className={tileClass(query.status === "expiring", "bg-danger-bg")}
              >
                <span className="block text-[13px] font-semibold text-danger">Expiring</span>
                <span className="num block text-lg font-extrabold lg:text-xl text-ink">{shown.summary.expiring}</span>
              </button>
            )}
          </div>
          {(shown.summary.short > 0 || query.status === "short") && (
            <button type="button" aria-pressed={query.status === "short"} onClick={() => statusTile("short")} className={`${tileClass(query.status === "short", "bg-warn-bg")} mt-1.5 flex w-full flex-wrap items-baseline gap-x-2 lg:mt-3`}>
              <span className="text-[13px] font-semibold text-warn">Sold without stock</span>
              <span className="num text-lg font-extrabold text-ink">{shown.summary.short}</span>
            </button>
          )}
        </div>
      )}

      <p id="stock-status" className="flex items-center gap-2 text-[14px] font-semibold text-ink-muted">
        {busy && <Loader2 size={16} className="animate-spin" aria-hidden />}
        {status}
      </p>
      <p role="status" aria-live="polite" className="sr-only">
        {announce}
      </p>

      {shown !== null && (
        <div aria-busy={busy} className={`space-y-3 transition-opacity ${stale ? "opacity-60" : ""}`}>
          {shown.list.items.length === 0 ? (
            filtered ? (
              <button type="button" onClick={clearFilters} className={secondaryButton}>
                Clear filters
              </button>
            ) : (
              <p className="text-[14px] text-ink-muted">{can("items.create") ? "Use Add product to make the first one." : ""}</p>
            )
          ) : (
            <div className="rounded-[20px] border border-line bg-panel px-5 py-1 shadow-card">
              <div aria-hidden className={`hidden border-b border-line-soft py-2.5 text-[13px] font-bold text-ink-muted lg:grid lg:gap-4 ${ROW_COLUMNS}`}>
                <span>Product</span>
                <span className="lg:text-right">Price</span>
                <span className="lg:text-right">In stock</span>
                <span>Status</span>
              </div>
              <ul className="divide-y divide-line-soft">
                {shown.list.items.map((row) => (
                  <ProductRow
                    key={row.id}
                    row={row}
                    currency={currency}
                    open={expanded.has(row.id)}
                    onToggle={() => toggle(row.id)}
                    highlighted={found === row.id}
                    scanned={found === row.id ? query.search : undefined}
                    menu={actionsButton(row)}
                  />
                ))}
              </ul>
            </div>
          )}

          {current !== null && loaded < total && (
            <div className="flex flex-col items-center gap-3">
              {current.more.error !== null && (
                <p role="alert" className="text-[14px] font-semibold text-ink">
                  {current.more.error}
                </p>
              )}
              <button type="button" onClick={showMore} aria-disabled={current.more.busy} className={`${secondaryButton} aria-disabled:opacity-60`}>
                {current.more.busy && <Loader2 size={16} className="animate-spin" aria-hidden />}
                Show more
              </button>
            </div>
          )}
        </div>
      )}

      {menuRow !== null && (
        <Modal title={menuRow.name} onClose={() => setMenuRow(null)}>
          <ul className="space-y-2.5">
            {can("items.edit") && (
              <li>
                <button
                  type="button"
                  onClick={() => {
                    setMenuRow(null);
                    setDialog({ kind: "product", productId: menuRow.id });
                  }}
                  className={menuItemClass}
                >
                  Edit
                </button>
              </li>
            )}
            {can("stock.view") && (
              <li>
                <button
                  type="button"
                  onClick={() => {
                    setMenuRow(null);
                    setDialog({ kind: "detail", productId: menuRow.id });
                  }}
                  className={menuItemClass}
                >
                  Details
                </button>
              </li>
            )}
            {!closed && can("stock.in") && menuRow.countsStock && (
              <li>
                <button
                  type="button"
                  onClick={() => {
                    setMenuRow(null);
                    setDialog({ kind: "stockIn", productId: menuRow.id });
                  }}
                  className={menuItemClass}
                >
                  Stock in
                </button>
              </li>
            )}
            {!closed && can("stock.out") && menuRow.countsStock && (
              <li>
                <button
                  type="button"
                  onClick={() => {
                    setMenuRow(null);
                    setDialog({ kind: "stockOut", productId: menuRow.id });
                  }}
                  className={menuItemClass}
                >
                  Stock out
                </button>
              </li>
            )}
            {!closed && can("stock.out") && menuRow.variants.some((v) => shortText(v.short, menuRow.unitName, menuRow.pieceUnitName)) && (
              <li>
                <button
                  type="button"
                  onClick={() => {
                    setMenuRow(null);
                    setDialog({ kind: "count", productId: menuRow.id });
                  }}
                  className={menuItemClass}
                >
                  Correct the count
                </button>
              </li>
            )}
            {can("items.delete") && (
              <li>
                <button type="button" onClick={() => openDelete(menuRow)} className={`${menuItemClass} text-danger`}>
                  Delete
                </button>
              </li>
            )}
          </ul>
        </Modal>
      )}

      {deleting !== null && (
        <Modal title={`Delete ${deleting.name}?`} onClose={() => setDeleting(null)} busy={deleteBusy}>
          <p className="text-[14px] text-ink-muted [overflow-wrap:anywhere]">
            {"This can't be undone. A product with stock history is hidden rather than erased. Either way, its name and barcodes can be used again."}
          </p>
          {deleteError !== null && (
            <p role="alert" className="mt-3 rounded-xl border border-danger bg-danger-bg px-3.5 py-2.5 text-[14px] font-semibold text-ink">
              {deleteError}
            </p>
          )}
          <div className="mt-5 flex gap-2.5">
            <button type="button" onClick={() => void remove(deleting)} disabled={deleteBusy} className={`${primaryButton} flex-1`}>
              {deleteBusy && <Loader2 size={16} className="animate-spin" aria-hidden />}
              Delete
            </button>
            <button type="button" data-modal-initial onClick={() => setDeleting(null)} disabled={deleteBusy} className={`${secondaryButton} flex-1`}>
              Cancel
            </button>
          </div>
        </Modal>
      )}

      {dialog?.kind === "product" && <ProductModal productId={dialog.productId} onClose={() => setDialog(null)} onDone={reload} />}
      {dialog?.kind === "import" && <ImportModal onClose={() => setDialog(null)} onDone={reload} />}
      {dialog?.kind === "stockIn" && <StockInModal productId={dialog.productId} onClose={() => setDialog(null)} onDone={reload} onScanned={takeScan} />}
      {dialog?.kind === "stockOut" && <StockOutModal productId={dialog.productId} onClose={() => setDialog(null)} onDone={reload} onScanned={takeScan} />}
      {dialog?.kind === "count" && <CorrectCountModal productId={dialog.productId} onClose={() => setDialog(null)} onDone={reload} />}
      {dialog?.kind === "detail" && <ProductDetail productId={dialog.productId} onClose={() => setDialog(null)} onDone={reload} />}
    </div>
  );
}
