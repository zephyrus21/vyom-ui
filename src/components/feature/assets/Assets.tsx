"use client";

import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Loader2, Plus } from "lucide-react";
import type { z } from "zod";
import { useTypeToBox } from "@/components/feature/billing/ScanBox.tsx";
import { inputClass, labelClass, primaryButton, secondaryButton, selectClass } from "@/components/feature/settings/Field.tsx";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { Filters } from "@/components/ui/Filters.tsx";
import { Page } from "@/components/ui/Page.tsx";
import { api, messageOf } from "@/lib/api.ts";
import { useGet } from "@/lib/cashbook.ts";
import { dayText, money } from "@/lib/receipt-text.ts";
import { toneOf } from "@/lib/tone.ts";
import { assetNo, ASSET_STATES, parseAssetNo } from "@/shared/asset-rules.ts";
import type { assetListResponse, assetPeople, assetTiles } from "@/shared/asset-schemas.ts";
import { hasPermission } from "@/shared/permissions.ts";
import { AssetForm } from "./AssetForm.tsx";
import { AssetView } from "./AssetView.tsx";
import { STATE_TEXT, tagClass, useNames, whereText, wrap, type AssetRow } from "./words.ts";

type Found = z.infer<typeof assetListResponse>;
type Lists = { assetCategories: { id: string; name: string }[] };
const KEYS = ["state", "category", "person", "branch", "due", "search"] as const;
type Filter = (typeof KEYS)[number];
// A scanned or typed asset number is looked for among all of them.
const NO_FILTERS = { state: "", category: "", person: "", branch: "", due: "" };
const filtersFor = (search: string) => (parseAssetNo(search) === null ? { search } : { ...NO_FILTERS, search });
const DUE: [string, string][] = [
  ["service", "Service due"],
  ["warranty", "Warranty ends soon"],
  ["away", "Away too long"],
];
const SEARCH_WAIT_MS = 250;
// Where the list is wide enough, a row is a line of a table.
const COLUMNS = "@2xl:grid @2xl:grid-cols-[84px_minmax(0,1.6fr)_minmax(0,1.2fr)_minmax(0,1fr)_100px] @2xl:items-center";

const queryOf = (values: Record<string, string>) => {
  const query = new URLSearchParams(KEYS.flatMap((k) => (values[k] ? [[k, values[k]]] : []))).toString();
  return query === "" ? "" : `?${query}`;
};

// The next thing due, for the list.
const dueText = (a: AssetRow) => [a.nextService ? `Service ${dayText(a.nextService)}` : "", a.warrantyUntil ? `Warranty to ${dayText(a.warrantyUntil)}` : ""].filter(Boolean)[0] ?? "";

// The asset register of every branch one works in.
export function Assets() {
  const { me } = useSession();
  const { currency } = me.shop;
  const params = useSearchParams();
  const filters = Object.fromEntries(KEYS.map((k) => [k, params.get(k) ?? ""])) as Record<Filter, string>;
  const query = queryOf(filters);
  const [typed, setTyped] = useState(filters.search);
  // The address changed from outside (a link to this page): the box follows.
  const [addressed, setAddressed] = useState(filters.search);
  if (addressed !== filters.search) {
    setAddressed(filters.search);
    if (typed.trim() !== filters.search) setTyped(filters.search);
  }
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ query: string; found: Found } | null>(null);
  const [failure, setFailure] = useState<{ query: string; message: string } | null>(null);
  const [more, setMore] = useState<{ busy: boolean; error: string | null }>({ busy: false, error: null });
  const [adding, setAdding] = useState(false);
  const [viewing, setViewing] = useState<{ id: string; notice: string | null } | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  useTypeToBox(searchRef);
  // An asset number that was scanned, or came in the address: its asset is opened once it is found.
  const wanted = useRef(parseAssetNo(filters.search) === null ? null : filters.search);
  const generation = useRef(0);

  const set = (patch: Partial<Record<Filter, string>>) => window.history.replaceState(null, "", `${window.location.pathname}${queryOf({ ...filters, ...patch })}`);

  const { names: categories } = useNames<Lists>("/lists", (l) => l.assetCategories, undefined, attempt);
  const mayName = hasPermission(me.user, "assets.assign") || hasPermission(me.user, "consumables.issue");
  const { names: people } = useNames<z.infer<typeof assetPeople>>(mayName ? "/assets/people" : null, (a) => a.people);
  const tiles = useGet<z.infer<typeof assetTiles>>(`/assets/tiles${queryOf({ branch: filters.branch })}`, attempt).data;

  useEffect(() => {
    const value = typed.trim();
    if (value === filters.search) return;
    const timer = setTimeout(() => set(filtersFor(value)), SEARCH_WAIT_MS);
    return () => clearTimeout(timer);
  });

  useEffect(() => {
    const id = ++generation.current;
    api<Found>("GET", `/assets${query}`).then(
      (found) => {
        if (id !== generation.current) return;
        setResult({ query, found });
        setFailure(null);
        setMore({ busy: false, error: null });
        const search = new URLSearchParams(query).get("search");
        if (search !== null && wanted.current === search) {
          wanted.current = null;
          if (found.assets.length === 1) setViewing({ id: found.assets[0]!.id, notice: null });
        }
      },
      (failed: unknown) => id === generation.current && setFailure({ query, message: messageOf(failed) }),
    );
  }, [query, attempt]);

  const found = result?.found ?? null;
  const error = failure?.query === query ? failure.message : null;
  const busy = result?.query !== query && error === null;
  const changed = () => setAttempt((n) => n + 1);

  const showMore = () => {
    if (!found?.next || busy || more.busy) return;
    const id = generation.current;
    setMore({ busy: true, error: null });
    api<Found>("GET", `/assets${query}${query ? "&" : "?"}before=${found.next}`).then(
      (page) => {
        if (id !== generation.current) return;
        setMore({ busy: false, error: null });
        setResult((r) => r && { ...r, found: { assets: [...r.found.assets, ...page.assets], next: page.next } });
      },
      (failed: unknown) => id === generation.current && setMore({ busy: false, error: messageOf(failed) }),
    );
  };

  // Enter, which a scanner sends.
  const search = () => {
    const value = typed.trim();
    searchRef.current?.select();
    const next = filtersFor(value);
    const moved = queryOf({ ...filters, ...next }) !== query;
    if (parseAssetNo(value) !== null) {
      if (!moved && result?.query === query) {
        if (found?.assets.length === 1) setViewing({ id: found.assets[0]!.id, notice: null });
      } else wanted.current = value;
    }
    if (moved) set(next);
  };

  const clear = () => {
    setTyped("");
    set({ state: "", category: "", person: "", branch: "", due: "", search: "" });
  };
  const chosen = KEYS.filter((k) => k !== "search" && filters[k] !== "").length;

  // The people to filter by: those one may name, and those the list shows holding something.
  const holders = new Map(people.map((p) => [p.id, p.name]));
  for (const a of found?.assets ?? []) if (a.personId && a.personName) holders.set(a.personId, a.personName);
  if (filters.person && !holders.has(filters.person)) holders.set(filters.person, "The person asked for");

  const select = (id: Filter, label: string, all: string, options: [string, string][]) => (
    <div className="min-w-0">
      <label htmlFor={`assets-${id}`} className={labelClass}>
        {label}
      </label>
      <select id={`assets-${id}`} value={filters[id]} onChange={(e) => set({ [id]: e.target.value })} className={selectClass}>
        <option value="">{all}</option>
        {options.map(([value, text]) => (
          <option key={value} value={value}>
            {text}
          </option>
        ))}
      </select>
    </div>
  );

  const tile = (label: string, count: number, patch: Partial<Record<Filter, string>>) => {
    const on = Object.entries(patch).every(([k, v]) => filters[k as Filter] === v || (v === "" && filters[k as Filter] === ""));
    return (
      <button
        key={label}
        type="button"
        aria-pressed={on}
        onClick={() => set(on ? { state: "", due: "" } : patch)}
        // The number is read after its words, and seen above them.
        className="flex min-h-[76px] min-w-0 flex-col-reverse justify-end rounded-[18px] bg-ink/5 px-3 py-3 text-left aria-pressed:bg-tint sm:px-4 aria-pressed:ring-2 aria-pressed:ring-inset aria-pressed:ring-primary-ink"
      >
        <span className="text-[13px] font-medium text-ink-muted">{label}</span>
        <span className="num text-[28px] leading-none font-bold text-ink">{count}</span>
      </button>
    );
  };

  return (
    <Page
      title="Assets"
      actions={
        hasPermission(me.user, "assets.create") && (
          <button type="button" aria-haspopup="dialog" onClick={(e) => (e.currentTarget.focus(), setAdding(true))} className={primaryButton}>
            <Plus size={18} aria-hidden />
            Add asset
          </button>
        )
      }
      detail={
        viewing !== null && (
          <AssetView
            key={viewing.id}
            place="beside"
            id={viewing.id}
            notice={viewing.notice}
            onClose={() => setViewing(null)}
            onChanged={changed}
            onDeleted={() => {
              setViewing(null);
              changed();
              // Its row, which opened the view, is going.
              requestAnimationFrame(() => searchRef.current?.focus());
            }}
          />
        )
      }
    >
      <div className="min-w-0 space-y-3">
        {tiles && (
          <div className="grid grid-cols-3 gap-2 lg:grid-cols-5">
            {tile("In the shop", tiles.shop, { state: "shop", due: "" })}
            {tile("With people", tiles.person, { state: "person", due: "" })}
            {tile("Away for repair", tiles.repair, { state: "repair", due: "" })}
            {tile("Service due", tiles.serviceDue, { due: "service", state: "" })}
            {tile("Warranty ends soon", tiles.warrantyEnds, { due: "warranty", state: "" })}
          </div>
        )}
        <Filters
          id="assets"
          search={
            <>
              <label htmlFor="assets-search" className="sr-only">
                Search or scan
              </label>
              <input
                ref={searchRef}
                id="assets-search"
                type="search"
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), search())}
                maxLength={120}
                placeholder="Search or scan…"
                autoComplete="off"
                className={`${inputClass} min-h-12 w-full !rounded-full !px-5`}
              />
            </>
          }
          more={
            <>
              {select("state", "State", "All but gone", ASSET_STATES.map((s) => [s, STATE_TEXT[s]]))}
              {select("category", "Category", "All categories", categories.map((c) => [c.id, c.name]))}
              {select("person", "With whom", "Anyone", [...holders])}
              {(me.branches.length > 1 || filters.branch !== "") && select("branch", "Branch", "All branches", me.branches.map((b) => [b.id, b.name]))}
              {select("due", "Due", "Anything", DUE)}
            </>
          }
          chosen={chosen}
          onClear={clear}
        />

        {error !== null && (
          <div className="flex flex-wrap items-center gap-3">
            <p role="alert" className="text-[14px] font-semibold text-ink">{`Assets could not be loaded. ${error}`}</p>
            <button type="button" onClick={changed} className={secondaryButton}>
              Try again
            </button>
          </div>
        )}
        {busy && (
          <p role="status" className="flex items-center gap-2 text-[14px] font-semibold text-ink-muted">
            <Loader2 size={16} className="animate-spin" aria-hidden /> Loading assets
          </p>
        )}

        {found !== null && (
          <section aria-label="Assets" aria-busy={busy} className={busy ? "opacity-60" : ""}>
            {found.assets.length === 0 ? (
              <p className="text-[14px] text-ink-muted">
                {chosen > 0 || filters.search ? "Nothing matches." : `No assets to show.${hasPermission(me.user, "assets.create") ? " Use Add asset to enter one." : ""} Those that are gone are under Filters, State.`}
              </p>
            ) : (
              <div className="@container">
                <div aria-hidden className={`hidden gap-x-4 px-3 pb-2 text-[14px] font-medium text-ink-muted ${COLUMNS}`}>
                  <span>Number</span>
                  <span>Name</span>
                  <span>Where</span>
                  <span>Due</span>
                  <span className="text-right">{found.assets.some((a) => a.price !== undefined) ? "Price" : ""}</span>
                </div>
                <ul className="divide-y divide-line-soft">
                  {found.assets.map((a) => (
                    <li key={a.id} className="py-0.5">
                      <button
                        type="button"
                        aria-haspopup="dialog"
                        aria-current={viewing?.id === a.id ? "true" : undefined}
                        onClick={(e) => (e.currentTarget.focus(), setViewing({ id: a.id, notice: null }))}
                        className={`flex min-h-11 w-full flex-col items-start gap-x-4 gap-y-1 rounded-[14px] px-3 py-3 text-left hover:bg-ink/5 aria-[current]:bg-tint ${COLUMNS}`}
                      >
                        <span>
                          <span className={tagClass}>{assetNo(a.no)}</span>
                        </span>
                        <span className={`min-w-0 max-w-full ${wrap}`}>
                          <span className="block font-semibold text-ink">{a.name}</span>
                          {a.categoryName && <span className={`mt-0.5 inline-block max-w-full rounded-full px-2 text-[13px] font-medium ${toneOf(a.categoryId, categories)}`}>{a.categoryName}</span>}
                        </span>
                        <span className={`min-w-0 max-w-full text-sm ${wrap}`}>
                          <span className="block font-medium text-ink">{whereText(a)}</span>
                          <span className="block text-ink-muted">{[me.branches.length > 1 ? a.branchName : "", a.place].filter(Boolean).join(", ")}</span>
                        </span>
                        <span className="min-w-0 text-sm text-ink-muted">{dueText(a)}</span>
                        <span className="num text-[15px] font-semibold whitespace-nowrap text-ink @2xl:text-right">{a.price != null ? money(a.price, currency) : ""}</span>
                      </button>
                    </li>
                  ))}
                </ul>
                {found.next !== null && (
                  <div className="space-y-2 pt-2">
                    <button type="button" aria-disabled={more.busy} onClick={showMore} className={secondaryButton}>
                      Show more
                    </button>
                    {more.error !== null && (
                      <p role="alert" className="text-[14px] font-semibold text-ink">
                        {more.error}
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}
          </section>
        )}
        {adding && (
          <AssetForm
            // A lost answer may still have added it.
            onClose={() => {
              setAdding(false);
              changed();
            }}
            onSaved={(id, notice) => {
              setAdding(false);
              changed();
              setViewing({ id, notice });
            }}
          />
        )}
      </div>
    </Page>
  );
}
