"use client";

import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { ClipboardCheck, Ellipsis, Loader2, PackageMinus, PackagePlus, Plus, Upload, Boxes, CalendarClock, TriangleAlert, PackageX } from "lucide-react";
import { Block, blocks, DarkPanel } from "@/components/ui/DarkPanel.tsx";
import { useRouter } from "next/navigation";
import type { z } from "zod";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { chip } from "@/components/ui/Tabs.tsx";
import { dangerSubmit, inputClass, labelClass, primaryButton, secondaryButton, selectClass } from "@/components/feature/settings/Field.tsx";
import { Filters } from "@/components/ui/Filters.tsx";
import { Modal } from "@/components/ui/Modal.tsx";
import { card, Page, useMedia } from "@/components/ui/Page.tsx";
import { useBranch } from "@/lib/branch-store.ts";
import { ApiError, api, messageOf } from "@/lib/api.ts";
import { moneyText } from "@/lib/money.ts";
import { looksLikeBarcode, rightFor, shortText } from "@/lib/stock-form.ts";
import { toast } from "@/lib/ui-store.ts";
import { toneOf } from "@/lib/tone.ts";
import { hasPermission, type PermissionKey } from "@/shared/permissions.ts";
import type { productListResponse, summaryResponse } from "@/shared/product-schemas.ts";
import { ProductRow, type ProductListRow } from "./ProductRow.tsx";
import { ProductModal } from "./ProductModal.tsx";
import { ImportModal } from "./ImportModal.tsx";
import { ProductDetail } from "./ProductDetail.tsx";
import { StockInModal } from "./StockInModal.tsx";
import { StockOutModal } from "./StockOutModal.tsx";
import { CameraButton } from "./CameraButton.tsx";
import { CorrectCountModal } from "./CorrectCount.tsx";
import { ConsumableView, UsedThisMonth } from "@/components/feature/consumables/ConsumableView.tsx";
import { CountForm } from "@/components/feature/consumables/CountForm.tsx";
import { UseForm } from "@/components/feature/consumables/UseForm.tsx";

type Sort = "added" | "name" | "stock" | "expiry";
type Query = { search: string; categoryId: string; status: "low" | "out" | "expiring" | "short" | null; sort: Sort };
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
  | { kind: "product"; productId?: string; barcode?: string }
  | { kind: "stockIn"; productId?: string }
  | { kind: "stockOut"; productId?: string }
  | { kind: "count"; productId: string }
  | { kind: "use"; productId?: string }
  | { kind: "countAll" }
  | { kind: "import" };

const PAGE = 50;
const SEARCH_WAIT_MS = 250;
const SORTS: { value: Sort; label: string }[] = [
  { value: "added", label: "Newest first" },
  { value: "name", label: "Name (A–Z)" },
  { value: "stock", label: "Stock (low first)" },
  { value: "expiry", label: "Expiry (soonest)" },
];
const menuItemClass = `${secondaryButton} w-full justify-start`;
// As tall as the category box beside them.
const pillClass = `${chip} min-h-12!`;

const STATUSES = ["low", "out", "expiring"] as const;
// The consumables page keeps its filters in its address, so that other screens can open it filtered.
function queryFrom(address: string): Query {
  const at = new URLSearchParams(address);
  return {
    search: at.get("search") ?? "",
    categoryId: at.get("category") ?? "",
    status: STATUSES.find((s) => s === at.get("status")) ?? null,
    sort: SORTS.find((s) => s.value === at.get("sort"))?.value ?? "added",
  };
}
function addressOf(query: Query): string {
  return new URLSearchParams({
    ...(query.search && { search: query.search }),
    ...(query.categoryId && { category: query.categoryId }),
    ...(query.status && { status: query.status }),
    ...(query.sort !== "added" && { sort: query.sort }),
  }).toString();
}

function listPath(query: Query, offset: number, own: boolean): string {
  const params = new URLSearchParams({ sort: query.sort, offset: String(offset) });
  if (query.search) params.set("search", query.search);
  if (query.categoryId) params.set("categoryId", query.categoryId);
  if (query.status) params.set("status", query.status);
  if (own) params.set("use", "own");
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
function describe(total: number, loaded: number, filtered: boolean, own: boolean): string {
  const [one, many] = own ? ["consumable", "consumables"] : ["product", "products"];
  if (total === 0) return filtered ? `No ${many} match` : `No ${many} yet`;
  if (loaded < total) return `Showing ${loaded} of ${total} ${many}`;
  return total === 1 ? `1 ${one}` : `${total} ${many}`;
}

// What a scan found: the product, and the size or colour the barcode belongs to.
function foundText(row: ProductListRow, code: string): string {
  const variant = row.optionNames.length > 0 ? row.variants.find((v) => v.barcode === code) : undefined;
  return `Found ${row.name}${variant ? `, ${variant.optionValues.join(" / ")}` : ""}`;
}

// The stock screen: search and filters, and the products of the active branch, 50 at a time. With `own` (the page's
// address) it is the consumables screen: the same list of what is for own use, used and counted instead of sold.
// Each load carries the key it answers; only the newest load's answer is kept, and a branch change clears the rows.
export function Stock({ initialStatus = null, own, openId = null, takeIn = false }: { initialStatus?: "low" | "expiring" | null; own?: string; openId?: string | null; takeIn?: boolean }) {
  const { me } = useSession();
  const router = useRouter();
  // The address without its id: the list with the status it had.
  const plainAddress = initialStatus ? `/stock?status=${initialStatus}` : "/stock";
  const branchId = useBranch((state) => state.activeBranchId);
  const branch = me.branches.find((item) => item.id === branchId);
  const closed = branch !== undefined && !branch.isOpen && me.user.role !== "Owner";
  const can = (key: PermissionKey) => hasPermission(me.user, key);
  const isOwn = own !== undefined;
  const may = (act: Parameters<typeof rightFor>[1]) => can(rightFor(isOwn, act));
  // Goods for sale go in and out by these; what is for own use is used, and counted, instead.
  const canIn = !closed && may("in");
  const canOut = !closed && may("out");
  const canMenu = may("edit") || may("view") || may("delete") || canIn || canOut;

  const [query, setQuery] = useState<Query>(() => (own === undefined ? { search: "", categoryId: "", status: initialStatus, sort: "added" } : queryFrom(own)));
  const [typed, setTyped] = useState(query.search);
  // A link to this page with other filters, or Back: the list follows the address.
  const [seen, setSeen] = useState(own);
  if (own !== seen) {
    setSeen(own);
    if (own !== undefined && own !== addressOf(query)) {
      setQuery(queryFrom(own));
      setTyped(queryFrom(own).search);
    }
  }
  useEffect(() => {
    if (!isOwn) return;
    const address = addressOf(query);
    if (address !== window.location.search.slice(1)) window.history.replaceState(null, "", address ? `?${address}` : window.location.pathname);
  }, [isOwn, query]);
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<Loaded | null>(null);
  const [failure, setFailure] = useState<{ key: string; message: string } | null>(null);
  const [shop, setShop] = useState<Shop | null>(null);
  const [shopError, setShopError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const [found, setFound] = useState<string | null>(null);
  const [menuRow, setMenuRow] = useState<ProductListRow | null>(null);
  const [dialog, setDialog] = useState<StockDialog | null>(takeIn && canIn ? { kind: "stockIn" } : null);
  // Asked for once: a reload does not open it again.
  useEffect(() => {
    if (takeIn) window.history.replaceState(null, "", window.location.pathname);
  }, [takeIn]);
  // The product whose detail is open: beside the list on a wide screen, so the list and its dialogs stay in use.
  const [detailId, setDetailId] = useState<string | null>(null);
  // Counts the presses on the product that is already open.
  const [again, setAgain] = useState(0);
  // Another branch: the detail closes, and is gone before anything could take the focus. A first branch (none before) closes nothing.
  const [detailBranch, setDetailBranch] = useState(branchId);
  // A switch between branches moves the address out (below), so the product is not opened again.
  // The id the address held at the switch: it is taken out, and not opened. Forgotten once the address moves on.
  const [ignoredId, setIgnoredId] = useState<string | null>(null);
  if (detailBranch !== branchId) {
    setDetailBranch(branchId);
    if (detailBranch !== null) {
      setDetailId(null);
      if (openId !== null) setIgnoredId(openId);
    }
  }
  if (ignoredId !== null && openId !== ignoredId) setIgnoredId(null);
  // The address (`?id=`, from the search) opens that product as its row does; again, the same one moves the focus to it.
  // Without a branch it waits for one. Its id leaving by Back closes it; a row tap takes the id out and keeps its product.
  const [seenId, setSeenId] = useState<string | null>(null);
  const [kept, setKept] = useState(false);
  const wanted = branchId === null ? null : openId;
  if (wanted !== seenId) {
    setSeenId(wanted);
    if (wanted !== null) {
      if (!isOwn) {
        setDetailId(wanted);
        setAgain((n) => n + 1);
      }
    } else if (kept) {
      setKept(false);
    } else if (seenId !== null) {
      setDetailId(null);
    }
  }
  useEffect(() => {
    if (ignoredId !== null && openId === ignoredId) router.replace(plainAddress, { scroll: false });
  }, [ignoredId, openId, plainAddress, router]);
  // From 640 px the category box stands beside the pills; on a phone it is behind "Filters".
  const roomy = useMedia("(min-width: 640px)");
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
  const many = isOwn ? "consumables" : "products";
  const notLoaded = isOwn ? "Consumables could not be loaded" : "Products could not be loaded";
  const status = loadError !== null ? notLoaded : busy ? `Loading ${many}` : describe(total, loaded, filtered, isOwn);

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
    Promise.all([Promise.all(offsets.map((offset) => api<ListPage>("GET", listPath(query, offset, isOwn)))), api<Summary>("GET", isOwn ? "/products/summary?use=own" : "/products/summary")]).then(
      ([pageList, summary]) => {
        if (id !== generation.current) return;
        const items = unique(pageList.flatMap((page) => page.items));
        const total = pageList[0].total;
        setResult({ key, branchId, list: { total, items }, summary, more: { busy: false, error: null } });
        setFailure(null);
        setAnnounce(describe(total, items.length, isFiltered(query), isOwn));
        const hit = wantOpen ? markMatch(items) : null;
        if (hit !== null) setAnnounce(foundText(hit, query.search));
      },
      (failed: unknown) => {
        // An older request that fails late must not replace the newer answer.
        if (id !== generation.current) return;
        focusPlan.current = null;
        setFailure({ key, message: messageOf(failed) });
        setAnnounce(notLoaded);
      },
    );
  }, [query, branchId, attempt, isOwn, notLoaded]);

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
    if (complete) searchNow(text);
  };
  const searchNow = (text: string) => {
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
      const message = hit !== null ? foundText(hit, text) : describe(current.list.total, current.list.items.length, filtered, isOwn);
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
    api<ListPage>("GET", listPath(query, offset, isOwn)).then(
      (page) => {
        moreInFlight.current = false;
        if (id !== generation.current) return;
        const items = unique([...current.list.items, ...page.items]);
        // The button goes once the last page is in; focus then moves to the first new row.
        if (page.total <= items.length) focusPlan.current = { index: offset };
        setResult((r) => r && { ...r, list: { total: page.total, items }, more: { busy: false, error: null } });
        setAnnounce(describe(page.total, items.length, filtered, isOwn));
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
      setDetailId((open) => (open === row.id ? null : open));
      toast(isOwn ? "Consumable deleted" : "Product deleted", "success");
      focusPlan.current = { index };
      reload();
    } catch (failed) {
      if (failed instanceof ApiError && failed.code === "NOT_FOUND") {
        setDeleting(null);
        setDetailId((open) => (open === row.id ? null : open));
        toast(`Someone else has already deleted this ${isOwn ? "consumable" : "product"}.`, "info");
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
  const statusTile = (status: "low" | "out" | "expiring" | "short") => setFilter({ status: query.status === status ? null : status });
  // What is chosen in the category box or behind "Filters"; the Low pill shows itself. Sort is no filter.
  const chosenCount = (query.categoryId ? 1 : 0) + (query.status === "expiring" || query.status === "short" ? 1 : 0);

  // Runs after a closing menu has given the focus back.
  useEffect(() => {
    if (again > 0) document.querySelector<HTMLElement>('[role="region"] h2')?.focus({ preventScroll: true });
  }, [again]);
  const showDetail = (id: string) => {
    // A row takes the id out of the address; the product it opens stays.
    if (openId !== null) {
      setKept(true);
      router.replace(plainAddress, { scroll: false });
    }
    if (id === detailId) setAgain((n) => n + 1);
    else setDetailId(id);
  };
  const closeDetail = () => {
    // An id from the address leaves it with the detail.
    if (openId !== null) router.replace(plainAddress, { scroll: false });
    // Its row may have gone with a search, a filter or a reload; then there is no button to give the focus back to.
    if (document.getElementById(`product-${detailId}`) === null) searchRef.current?.focus({ preventScroll: true });
    setDetailId(null);
  };

  // The row's actions button takes the focus first, so the detail or dialog gives it back there.
  const openDetail = (row: ProductListRow) => {
    document.getElementById(`actions-${row.id}`)?.focus({ preventScroll: true });
    showDetail(row.id);
  };
  const categories = shopShown?.categories ?? [];
  const toneFor = (row: ProductListRow) => toneOf(categories.find((c) => c.name === row.categoryName)?.id ?? null, categories);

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
        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-control text-ink-muted"
      >
        <Ellipsis size={20} aria-hidden />
      </button>
    ) : null;

  // A figure of the previous query is dimmed with its rows.
  const figure = (n: number) => (
    <span aria-busy={busy} className={`num font-normal ${stale ? "opacity-60" : ""}`}>
      {n}
    </span>
  );

  // The two warnings stand beside the other pills while they count something or are chosen, else behind "Filters".
  // "Sold without stock" is not offered at all while nothing is short.
  const warning = (status: "expiring" | "short", label: string, count: number) => ({
    shown: count > 0 || query.status === status,
    pill: (
      <button key={status} type="button" aria-pressed={query.status === status} onClick={() => statusTile(status)} className={`${pillClass} self-end`}>
        {label} {figure(count)}
      </button>
    ),
  });
  const warnings = [
    ...(shown !== null && shopShown?.usesExpiry ? [warning("expiring", isOwn ? "Expires soon" : "Expiring", shown.summary.expiring)] : []),
    ...(shown !== null && (shown.summary.short > 0 || query.status === "short") ? [warning("short", "Sold without stock", shown.summary.short)] : []),
  ];

  const categoryBox = (pill: boolean) => (
    <>
      <label htmlFor="stock-category" className={pill ? "sr-only" : labelClass}>
        Category
      </label>
      <select id="stock-category" value={query.categoryId} onChange={(event) => setFilter({ categoryId: event.target.value })} className={selectClass}>
        <option value="">All categories</option>
        {categories.map((category) => (
          <option key={category.id} value={category.id}>
            {category.name}
          </option>
        ))}
      </select>
    </>
  );

  // What is done most here: a consumable is used, a product is added.
  const mainAction = isOwn
    ? canIn && (
        <button type="button" onClick={() => setDialog({ kind: "use" })} className={primaryButton}>
          <PackageMinus size={18} aria-hidden />
          Use
        </button>
      )
    : may("create") && (
        <button type="button" onClick={() => setDialog({ kind: "product" })} className={primaryButton}>
          <Plus size={18} aria-hidden />
          Add product
        </button>
      );
  const headerActions = (
    <>
      {isOwn ? (
        <>
          {canOut && (
            <button type="button" onClick={() => setDialog({ kind: "countAll" })} className={secondaryButton}>
              <ClipboardCheck size={18} aria-hidden />
              Count
            </button>
          )}
        </>
      ) : (
        <>
          {canIn && (
            <button type="button" onClick={() => setDialog({ kind: "stockIn" })} className={secondaryButton}>
              <PackagePlus size={18} aria-hidden />
              Stock in
            </button>
          )}
          {canOut && (
            <button type="button" onClick={() => setDialog({ kind: "stockOut" })} className={secondaryButton}>
              <PackageMinus size={18} aria-hidden />
              Stock out
            </button>
          )}
        </>
      )}
      {may("create") && (
        <button type="button" onClick={() => setDialog({ kind: "import" })} className={secondaryButton}>
          <Upload size={18} aria-hidden />
          <span className="sr-only sm:not-sr-only">Import</span>
        </button>
      )}
      {isOwn && may("create") && (
        <button type="button" onClick={() => setDialog({ kind: "product" })} className={secondaryButton}>
          <Plus size={18} aria-hidden />
          Add consumable
        </button>
      )}
    </>
  );

  return (
    <Page
      main={mainAction}
      actions={headerActions}
      detail={
        detailId !== null &&
        (isOwn ? (
          <ConsumableView key={detailId} productId={detailId} reloadKey={attempt} onClose={closeDetail} onDone={reload} />
        ) : (
          <ProductDetail key={detailId} productId={detailId} reloadKey={attempt} onClose={closeDetail} onDone={reload} />
        ))
      }
    >
    <div className="min-w-0 space-y-[11px]">
      {shown !== null && (
        <DarkPanel
          name={isOwn ? "Consumables in numbers" : "Stock in numbers"}
          label={isOwn ? "Consumables" : "Stock value"}
          value={isOwn ? shown.summary.products : moneyText(shown.summary.stockValue, currency)}
          aside={isOwn ? undefined : "at the selling price"}
          dim={stale}
        >
          <div className={blocks}>
            {!isOwn && <Block icon={Boxes} label="Products" value={shown.summary.products} />}
            <Block icon={TriangleAlert} label={isOwn ? "Low" : "Low or out"} value={isOwn ? shown.summary.lowOrOut - (shown.summary.out ?? 0) : shown.summary.lowOrOut} />
            {isOwn && <Block icon={PackageX} label="Out" value={shown.summary.out ?? 0} />}
            {shopShown?.usesExpiry && <Block icon={CalendarClock} label={isOwn ? "Expires soon" : "Expiring"} value={shown.summary.expiring} />}
          </div>
        </DarkPanel>
      )}
      {closed && <p className="rounded-xl bg-warn-bg px-4 py-3 text-[15px] font-medium text-warn">{"This branch is closed. Its stock can't be changed."}</p>}

      <Filters
        id="stock"
        search={
          <div className="relative">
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
              className={`${inputClass} min-h-12 w-full !pr-14 !pl-5`}
            />
            <CameraButton
              onCode={(code) => {
                setTyped(code);
                searchNow(code);
              }}
            />
          </div>
        }
        quick={
          <>
            {/* On a phone this ends the search box's line; the pills and "Filters" flow under it. */}
            <span aria-hidden className="-mt-2 h-0 basis-full sm:hidden" />
            <button type="button" aria-pressed={query.status === null} onClick={() => setFilter({ status: null })} className={pillClass}>
              All {shown && figure(shown.summary.products)}
            </button>
            <button type="button" aria-pressed={query.status === "low"} onClick={() => statusTile("low")} className={pillClass}>
              {/* For own use, low and out are shown apart. */}
              {isOwn ? "Low" : "Low or out"} {shown && figure(isOwn ? shown.summary.lowOrOut - (shown.summary.out ?? 0) : shown.summary.lowOrOut)}
            </button>
            {isOwn && (
              <button type="button" aria-pressed={query.status === "out"} onClick={() => statusTile("out")} className={pillClass}>
                Out {shown && figure(shown.summary.out ?? 0)}
              </button>
            )}
            {warnings.filter((w) => w.shown).map((w) => w.pill)}
            {isOwn && <UsedThisMonth stamp={attempt} onChanged={reload} closed={closed} className={pillClass} />}
            {roomy && <div className="w-44">{categoryBox(true)}</div>}
          </>
        }
        more={
          <>
            <div className="min-w-0">
              <label htmlFor="stock-sort" className={labelClass}>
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
            {!roomy && <div className="min-w-0">{categoryBox(false)}</div>}
            {warnings.filter((w) => !w.shown).map((w) => w.pill)}
          </>
        }
        chosen={chosenCount}
        onClear={clearFilters}
      />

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

      <p id="stock-status" className="flex items-center gap-2 text-[14px] text-ink-muted">
        {busy && <Loader2 size={16} className="animate-spin" aria-hidden />}
        {status}
      </p>
      {isOwn && total > 0 && <p className="text-[13px] text-ink-muted">Consumables only: goods for sale used in the shop are not counted here.</p>}
      <p role="status" aria-live="polite" className="sr-only">
        {announce}
      </p>

      {shown !== null && (
        <div aria-busy={busy} className={`space-y-3 transition-opacity ${stale ? "opacity-60" : ""}`}>
          {shown.list.items.length === 0 ? (
            filtered ? (
              <div className="flex flex-wrap gap-2.5">
                {current !== null && may("create") && query.categoryId === "" && query.status === null && looksLikeBarcode(query.search) && (
                  <button type="button" onClick={(e) => (e.currentTarget.focus(), setDialog({ kind: "product", barcode: query.search }))} className={primaryButton}>
                    <Plus size={18} aria-hidden />
                    {`Add ${isOwn ? "consumable" : "product"} with this barcode`}
                  </button>
                )}
                <button type="button" onClick={clearFilters} className={secondaryButton}>
                  Clear filters
                </button>
              </div>
            ) : (
              <div className="max-w-prose space-y-1 text-[14px] text-ink-muted">
                {isOwn && <p>A consumable is something the shop uses up and never sells, such as carry bags, till rolls or cleaning supplies.</p>}
                <p>{may("create") ? `Use ${isOwn ? "Add consumable" : "Add product"} to make the first one.` : ""}</p>
              </div>
            )
          ) : (
            // The container is the list only: older Safari and Android hold a `position: fixed` dialog inside one.
            <div className="@container">
              <ul className="space-y-[11px]">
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
                    tone={toneFor(row)}
                    chosen={detailId === row.id}
                    onOpen={may("view") ? () => openDetail(row) : undefined}
                    quick={isOwn ? "Use" : undefined}
                    onStockIn={
                      canIn && row.countsStock
                        ? (from) => {
                            from.focus();
                            setDialog({ kind: isOwn ? "use" : "stockIn", productId: row.id });
                          }
                        : undefined
                    }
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
            {may("edit") && (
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
            {may("view") && (
              <li>
                <button
                  type="button"
                  onClick={() => {
                    setMenuRow(null);
                    showDetail(menuRow.id);
                  }}
                  className={menuItemClass}
                >
                  Details
                </button>
              </li>
            )}
            {isOwn && canIn && (
              <li>
                <button
                  type="button"
                  onClick={() => {
                    setMenuRow(null);
                    setDialog({ kind: "use", productId: menuRow.id });
                  }}
                  className={menuItemClass}
                >
                  Use
                </button>
              </li>
            )}
            {canIn && menuRow.countsStock && (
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
            {canOut && menuRow.countsStock && (
              <li>
                <button
                  type="button"
                  onClick={() => {
                    setMenuRow(null);
                    setDialog({ kind: "stockOut", productId: menuRow.id });
                  }}
                  className={menuItemClass}
                >
                  {isOwn ? "Take out" : "Stock out"}
                </button>
              </li>
            )}
            {canOut && menuRow.variants.some((v) => shortText(v.short, menuRow.unitName, menuRow.pieceUnitName)) && (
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
            {may("delete") && (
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
            {`This can't be undone. ${isOwn ? "One" : "A product"} with stock history is hidden rather than erased. Either way, its name and barcodes can be used again.`}
          </p>
          {deleteError !== null && (
            <p role="alert" className="mt-3 rounded-xl border border-danger bg-danger-bg px-3.5 py-2.5 text-[14px] font-semibold text-ink">
              {deleteError}
            </p>
          )}
          <div className="mt-5 flex gap-2.5">
            <button type="button" onClick={() => void remove(deleting)} disabled={deleteBusy} className={`${dangerSubmit} flex-1`}>
              {deleteBusy && <Loader2 size={16} className="animate-spin" aria-hidden />}
              Delete
            </button>
            <button type="button" data-modal-initial onClick={() => setDeleting(null)} disabled={deleteBusy} className={`${secondaryButton} flex-1`}>
              Cancel
            </button>
          </div>
        </Modal>
      )}

      {dialog?.kind === "use" && <UseForm productId={dialog.productId} onClose={() => setDialog(null)} onDone={reload} onScanned={takeScan} />}
      {dialog?.kind === "countAll" && <CountForm onClose={() => setDialog(null)} onSaved={reload} />}
      {dialog?.kind === "product" && <ProductModal ownUse={isOwn} productId={dialog.productId} barcode={dialog.barcode} onClose={() => setDialog(null)} onDone={reload} />}
      {dialog?.kind === "import" && <ImportModal onClose={() => setDialog(null)} onDone={reload} />}
      {dialog?.kind === "stockIn" && <StockInModal productId={dialog.productId} onClose={() => setDialog(null)} onDone={reload} onScanned={takeScan} />}
      {dialog?.kind === "stockOut" && <StockOutModal productId={dialog.productId} onClose={() => setDialog(null)} onDone={reload} onScanned={takeScan} />}
      {dialog?.kind === "count" && <CorrectCountModal productId={dialog.productId} onClose={() => setDialog(null)} onDone={reload} />}
    </div>
    </Page>
  );
}
