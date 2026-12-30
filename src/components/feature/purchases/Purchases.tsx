"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Loader2, Plus, Truck, Hammer, Armchair } from "lucide-react";
import { rowButton, rowCard, RowIcon, rowList } from "@/components/ui/Row.tsx";
import { DarkPanel } from "@/components/ui/DarkPanel.tsx";
import type { z } from "zod";
import { useTypeToBox } from "@/components/feature/billing/ScanBox.tsx";
import type { Unsent } from "@/components/feature/expenses/ExpenseForm.tsx";
import { inputClass, labelClass, primaryButton, secondaryButton, selectClass } from "@/components/feature/settings/Field.tsx";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { Filters } from "@/components/ui/Filters.tsx";
import { Page } from "@/components/ui/Page.tsx";
import { api, messageOf } from "@/lib/api.ts";
import { useBranch } from "@/lib/branch-store.ts";
import { useGet } from "@/lib/cashbook.ts";
import { billText, mayRecordPurchases, type Kind, type PurchaseDetail } from "@/lib/purchase-form.ts";
import { money } from "@/lib/receipt-text.ts";
import { toast } from "@/lib/ui-store.ts";
import { hasPermission } from "@/shared/permissions.ts";
import type { PurchaseSearchBody, purchaseSearchResponse, unpricedResponse } from "@/shared/purchase-schemas.ts";
import { PurchaseForm } from "./PurchaseForm.tsx";
import { chips, PurchaseView } from "./PurchaseView.tsx";
import { allSuppliers, type SupplierRow } from "./suppliers.ts";

type Found = z.infer<typeof purchaseSearchResponse>;
type Chosen = { from: string; to: string; supplierId: string; state: string };
const NO_FILTERS: Chosen = { from: "", to: "", supplierId: "", state: "" };
const SEARCH_WAIT_MS = 250;
// Where the list is wide enough, a row is a line of a table.
const COLUMNS = "@2xl:grid @2xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_150px_130px]";

// The purchases of the active branch. Another branch starts the screen afresh.
export function Purchases({ tabs, state }: { tabs?: ReactNode; state?: "prices_missing" }) {
  const branchId = useBranch((state) => state.activeBranchId);
  return <BranchPurchases key={branchId} tabs={tabs} state={state} />;
}

function BranchPurchases({ tabs, state = "" }: { tabs?: ReactNode; state?: string }) {
  const { me } = useSession();
  const { currency } = me.shop;
  const cost = hasPermission(me.user, "items.cost");
  const financial = hasPermission(me.user, "suppliers.financial");
  const mayRecord = mayRecordPurchases(me.user);
  const [typed, setTyped] = useState("");
  const [search, setSearch] = useState("");
  const [filters, setFilters] = useState<Chosen>({ ...NO_FILTERS, state });
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ key: string; found: Found } | null>(null);
  const [failure, setFailure] = useState<{ key: string; message: string } | null>(null);
  const [more, setMore] = useState<{ busy: boolean; error: string | null }>({ busy: false, error: null });
  const [adding, setAdding] = useState<Kind | null>(null);
  const [viewing, setViewing] = useState<{ id: string; notice: string | null; unsent?: Unsent[] } | null>(null);
  const [suppliers, setSuppliers] = useState<SupplierRow[]>([]);
  const unpriced = useGet<z.infer<typeof unpricedResponse>>(cost ? "/purchases/unpriced" : null, attempt).data?.count ?? 0;
  const generation = useRef(0);
  const last = useRef<string | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  useTypeToBox(searchRef);

  const body: PurchaseSearchBody = Object.fromEntries(Object.entries({ ...filters, search }).filter(([, v]) => v !== ""));
  const key = JSON.stringify([body, attempt]);
  const current = result?.key === key ? result.found : null;
  const error = failure?.key === key ? failure.message : null;
  const busy = current === null && error === null;

  useEffect(() => {
    const timer = setTimeout(() => setSearch(typed.trim()), SEARCH_WAIT_MS);
    return () => clearTimeout(timer);
  }, [typed]);

  // For the filter, also those put away: their purchases are still here. Without them the list is still whole.
  useEffect(() => {
    let newest = true;
    Promise.all([allSuppliers(), allSuppliers(true)]).then(
      ([used, away]) => newest && setSuppliers([...used, ...away].sort((a, b) => a.name.localeCompare(b.name))),
      () => {},
    );
    return () => {
      newest = false;
    };
  }, [attempt]);

  useEffect(() => {
    const id = ++generation.current;
    const [sent] = JSON.parse(key) as [PurchaseSearchBody];
    api<Found>("POST", "/purchases/search", sent).then(
      (found) => {
        if (id !== generation.current) return;
        setResult({ key, found });
        setFailure(null);
        setMore({ busy: false, error: null });
      },
      (failed: unknown) => id === generation.current && setFailure({ key, message: messageOf(failed) }),
    );
  }, [key]);

  // A dialog gone with its opener: the focus goes to the row it was about.
  useEffect(() => {
    if (viewing !== null || adding !== null || last.current === null) return;
    if (document.activeElement === null || document.activeElement === document.body) document.getElementById(`purchase-${last.current}`)?.focus({ preventScroll: true });
  }, [viewing, adding, result]);

  const showMore = () => {
    const before = current?.rows.at(-1)?.id;
    if (!current?.more || before === undefined || more.busy) return;
    const id = generation.current;
    setMore({ busy: true, error: null });
    api<Found>("POST", "/purchases/search", { ...body, before }).then(
      (page) => {
        if (id !== generation.current) return;
        setMore({ busy: false, error: null });
        setResult((r) => r && { ...r, found: { ...r.found, rows: [...r.found.rows, ...page.rows], more: page.more } });
      },
      (failed: unknown) => id === generation.current && setMore({ busy: false, error: messageOf(failed) }),
    );
  };

  const changed = () => setAttempt((n) => n + 1);
  const added = (saved: PurchaseDetail, notice: string | null, unsent?: Unsent[]) => {
    setAdding(null);
    last.current = saved.id;
    changed();
    // The opened purchase says it itself, and a toast would lie over its buttons.
    if (notice !== null || unsent?.length) setViewing({ id: saved.id, notice, unsent });
    else toast(`${saved.number} saved.`, "success");
  };

  const set = (patch: Partial<Chosen>) => setFilters((f) => ({ ...f, ...patch }));
  const select = (id: "supplierId" | "state", label: string, options: [string, string][]) => (
    <div className="flex-1 basis-36 sm:w-48 sm:flex-none">
      <label htmlFor={`purchases-${id}`} className="sr-only">
        {label}
      </label>
      <select id={`purchases-${id}`} value={filters[id]} onChange={(e) => set({ [id]: e.target.value })} className={selectClass}>
        {options.map(([value, option]) => (
          <option key={value} value={value}>
            {option}
          </option>
        ))}
      </select>
    </div>
  );
  const day = (id: "from" | "to", label: string) => (
    <div className="min-w-0">
      <label htmlFor={`purchases-${id}`} className={labelClass}>
        {label}
      </label>
      <input id={`purchases-${id}`} type="date" value={filters[id]} onChange={(e) => set({ [id]: e.target.value })} className="w-full min-w-0" />
    </div>
  );
  const states: [string, string][] = [
    ["", "Any state"],
    ...(cost ? [["prices_missing", "Prices missing"] as [string, string]] : []),
    ["bill_missing", "Bill missing"],
    ...(financial ? ([["unpaid", "Unpaid"], ["overdue", "Overdue"]] as [string, string][]) : []),
    ["cancelled", "Cancelled"],
    ["still_to_come", "Still to come"],
  ];

  const found = result?.found ?? null;
  // Of the answer shown, not of the filters: the next answer may still be on its way.
  const filtered = result !== null && Object.keys((JSON.parse(result.key) as [object])[0]).length > 0;
  return (
    <Page
      tabs={tabs}
      actions={
        mayRecord && (
          <button type="button" aria-haspopup="dialog" onClick={(e) => (e.currentTarget.focus(), setAdding("made"))} className={secondaryButton}>
            Made here
          </button>
        )
      }
      main={
        mayRecord && (
          <button type="button" aria-haspopup="dialog" onClick={(e) => (e.currentTarget.focus(), setAdding("purchase"))} className={primaryButton}>
            <Plus size={18} aria-hidden />
            New purchase
          </button>
        )
      }
      detail={viewing !== null && <PurchaseView key={viewing.id} place="beside" id={viewing.id} notice={viewing.notice} unsent={viewing.unsent} onClose={() => setViewing(null)} onChanged={changed} />}
    >
      <div className="min-w-0 space-y-[11px]">
        {found?.total !== undefined && found.rows.length > 0 && (
          <DarkPanel name="Total of these purchases" label={filtered ? "These purchases" : "All purchases"} value={money(found.total, currency)} dim={current === null} />
        )}
        {unpriced > 0 && filters.state !== "prices_missing" && (
          <button
            type="button"
            onClick={() => {
              setTyped("");
              setSearch("");
              setFilters({ ...NO_FILTERS, state: "prices_missing" });
            }}
            className="min-h-12 w-full rounded-2xl bg-warn-bg px-4 text-left font-medium text-warn"
          >
            {`${unpriced} waiting for prices. Show ${unpriced === 1 ? "it" : "them"}`}
          </button>
        )}
        <section aria-label="All purchases" className="space-y-[11px]">
          <Filters
            id="purchases"
            search={
              <>
                <label htmlFor="purchases-search" className="sr-only">
                  Search by supplier, bill number, own number or product
                </label>
                <input ref={searchRef} id="purchases-search" type="search" value={typed} onChange={(e) => setTyped(e.target.value)} maxLength={120} placeholder="Search purchases" autoComplete="off" className={`${inputClass} w-full`} />
              </>
            }
            tuck
            quick={
              <>
                {select("state", "State", states)}
                {select("supplierId", "Supplier", [["", "All suppliers"], ...suppliers.map((s): [string, string] => [s.id, s.name])])}
              </>
            }
            more={
              <>
                {day("from", "From")}
                {day("to", "To")}
              </>
            }
            chosen={Object.values(filters).filter(Boolean).length}
            onClear={() => setFilters(NO_FILTERS)}
          />

          {error !== null && (
            <div className="flex flex-wrap items-center gap-3">
              <p role="alert" className="text-[14px] font-semibold text-ink">{`Purchases could not be loaded. ${error}`}</p>
              <button type="button" onClick={changed} className={secondaryButton}>
                Try again
              </button>
            </div>
          )}
          {busy && (
            <p role="status" className="flex items-center gap-2 text-[14px] font-semibold text-ink-muted">
              <Loader2 size={16} className="animate-spin" aria-hidden /> Loading purchases
            </p>
          )}

          {found !== null && (
            <div aria-busy={busy} className={`space-y-3 transition-opacity ${current === null ? "opacity-60" : ""}`}>
              {found.rows.length === 0 ? (
                <p className="text-[14px] text-ink-muted">{Object.keys(body).length > 0 ? "No purchases match." : "No purchases yet in this branch."}</p>
              ) : (
                <>
                  <div className="@container">
                    <ul className={rowList}>
                      {found.rows.map((row) => (
                        <li key={row.id} className={rowCard}>
                          <button
                            type="button"
                            id={`purchase-${row.id}`}
                            aria-haspopup="dialog"
                            aria-current={viewing?.id === row.id ? "true" : undefined}
                            onClick={(event) => {
                              event.currentTarget.focus();
                              last.current = row.id;
                              setViewing({ id: row.id, notice: null });
                            }}
                            className={rowButton}
                          >
                            <RowIcon icon={row.kind === "made" ? Hammer : row.kind === "assets" ? Armchair : Truck} />
                            <span className={`grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 ${COLUMNS}`}>
                            <span className={`min-w-0 text-[17px] font-semibold text-ink [overflow-wrap:anywhere] ${row.cancelled ? "line-through" : ""}`}>{row.kind === "made" ? "Made here" : row.supplierName}</span>
                            <span className={`num text-right text-lg font-bold whitespace-nowrap text-ink @2xl:col-start-4 @2xl:row-start-1 ${row.cancelled ? "line-through" : ""}`}>{row.total === undefined ? "" : money(row.total, currency)}</span>
                            <span className="col-span-2 min-w-0 text-sm text-ink-muted [overflow-wrap:anywhere] @2xl:col-span-1 @2xl:col-start-2 @2xl:row-start-1">{`${billText(row)} · ${row.number}`}</span>
                            <span className="col-span-2 flex flex-wrap gap-1.5 not-empty:mt-1.5 @2xl:col-span-1 @2xl:not-empty:mt-0 @2xl:col-start-3 @2xl:row-start-1">
                              {row.kind === "assets" && <span className="rounded-tag bg-tint px-2.5 py-0.5 text-sm font-medium text-ink">Assets</span>}
                              {chips(row).map((c) => (
                                <span key={c} className={`rounded-tag px-2.5 py-0.5 text-sm font-medium ${c === "Cancelled" ? "bg-danger-bg text-danger" : "bg-warn-bg text-warn"}`}>
                                  {c}
                                </span>
                              ))}
                              {row.money && !row.cancelled && row.money.state !== "paid" && (
                                <span className={`num rounded-tag px-2.5 py-0.5 text-sm font-medium ${row.money.state === "overdue" ? "bg-danger-bg text-danger" : "text-ink-muted"}`}>
                                  {`${row.money.state === "overdue" ? "Overdue" : "Unpaid"} ${money(row.money.left, currency)}`}
                                </span>
                              )}
                            </span>
                            </span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                </>
              )}
              {current?.more && (
                <div className="flex flex-col items-center gap-3">
                  {more.error !== null && <p role="alert" className="text-[14px] font-semibold text-ink">{more.error}</p>}
                  <button type="button" onClick={showMore} aria-disabled={more.busy} className={`${secondaryButton} aria-disabled:opacity-60`}>
                    {more.busy && <Loader2 size={16} className="animate-spin" aria-hidden />}
                    Show more
                  </button>
                </div>
              )}
            </div>
          )}
        </section>
        {adding !== null && <PurchaseForm kind={adding} onClose={() => setAdding(null)} onSaved={added} />}
      </div>
    </Page>
  );
}
