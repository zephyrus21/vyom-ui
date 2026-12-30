"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2, Plus, ChevronDown, Wallet } from "lucide-react";
import { rowButton, rowCard, RowIcon, rowList } from "@/components/ui/Row.tsx";
import { DarkPanel } from "@/components/ui/DarkPanel.tsx";
import type { z } from "zod";
import { useTypeToBox } from "@/components/feature/billing/ScanBox.tsx";
import { inputClass, labelClass, primaryButton, secondaryButton, selectClass } from "@/components/feature/settings/Field.tsx";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { Filters } from "@/components/ui/Filters.tsx";
import { Page } from "@/components/ui/Page.tsx";
import { api, messageOf } from "@/lib/api.ts";
import { useBranch } from "@/lib/branch-store.ts";
import { useGet } from "@/lib/cashbook.ts";
import { WAY_TEXT } from "@/lib/expense-form.ts";
import { dayText, money } from "@/lib/receipt-text.ts";
import { assetNo } from "@/shared/asset-rules.ts";
import { toneOf } from "@/lib/tone.ts";
import { toast } from "@/lib/ui-store.ts";
import { EXPENSE_WAYS, type ExpenseDetail, type ExpenseSearchBody, type ExpenseSearchResponse, type expenseCategoriesResponse, type expensePayeesResponse } from "@/shared/expense-schemas.ts";
import { hasPermission } from "@/shared/permissions.ts";
import { Categories } from "./Categories.tsx";
import { ExpenseForm, type Unsent } from "./ExpenseForm.tsx";
import { ExpenseView, stateText } from "./ExpenseView.tsx";
import { expensesChanged, useWaiting } from "./waiting.ts";

type Chosen = { from: string; to: string; categoryId: string; state: string; way: string; payee: string };
const NO_FILTERS: Chosen = { from: "", to: "", categoryId: "", state: "", way: "", payee: "" };
const SEARCH_WAIT_MS = 250;
// Where the list is wide enough, a row is a line of a table.
const COLUMNS = "@2xl:grid @2xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_110px_130px]";

// The expenses of the active branch. Another branch starts the screen afresh.
export function Expenses({ state = "", add = false }: { state?: "" | "waiting"; add?: boolean }) {
  const branchId = useBranch((state) => state.activeBranchId);
  // Asked for once: neither a reload nor another branch opens the form again.
  useEffect(() => {
    if (add) window.history.replaceState(null, "", window.location.pathname);
  }, [add]);
  return <BranchExpenses key={branchId} state={state} add={add} />;
}

function BranchExpenses({ state, add }: { state: string; add: boolean }) {
  const { me } = useSession();
  const { currency } = me.shop;
  const waiting = useWaiting();
  const [typed, setTyped] = useState("");
  const [text, setText] = useState({ search: "", payee: "" });
  const [filters, setFilters] = useState<Chosen>({ ...NO_FILTERS, state });
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ key: string; found: ExpenseSearchResponse } | null>(null);
  const [failure, setFailure] = useState<{ key: string; message: string } | null>(null);
  const [more, setMore] = useState<{ busy: boolean; error: string | null }>({ busy: false, error: null });
  const [adding, setAdding] = useState(add && hasPermission(me.user, "expense.create"));
  const [viewing, setViewing] = useState<{ id: string; notice: string | null; unsent?: Unsent[] } | null>(null);
  const [listing, setListing] = useState(false);
  // For the filters; asked again with the list, and after the categories dialog.
  const stamp = attempt * 2 + Number(listing);
  const categories = useGet<z.infer<typeof expenseCategoriesResponse>>("/expense-categories", stamp).data?.items ?? [];
  const payees = useGet<z.infer<typeof expensePayeesResponse>>("/expenses/payees", stamp).data?.payees ?? [];
  const generation = useRef(0);
  const last = useRef<string | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  useTypeToBox(searchRef);

  const body: ExpenseSearchBody = Object.fromEntries(Object.entries({ ...filters, payee: text.payee, search: text.search }).filter(([, v]) => v !== ""));
  const key = JSON.stringify([body, attempt]);
  const current = result?.key === key ? result.found : null;
  const error = failure?.key === key ? failure.message : null;
  const busy = current === null && error === null;
  const chosen = Object.values(filters).filter(Boolean).length;

  useEffect(() => {
    const timer = setTimeout(() => setText({ search: typed.trim(), payee: filters.payee.trim() }), SEARCH_WAIT_MS);
    return () => clearTimeout(timer);
  }, [typed, filters.payee]);

  useEffect(() => {
    const id = ++generation.current;
    const [sent] = JSON.parse(key) as [ExpenseSearchBody];
    api<ExpenseSearchResponse>("POST", "/expenses/search", sent).then(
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
    if (viewing !== null || adding || last.current === null) return;
    if (document.activeElement === null || document.activeElement === document.body) document.getElementById(`expense-${last.current}`)?.focus({ preventScroll: true });
  }, [viewing, adding, result]);

  const showMore = () => {
    if (current?.next == null || more.busy) return;
    const id = generation.current;
    setMore({ busy: true, error: null });
    api<ExpenseSearchResponse>("POST", "/expenses/search", { ...body, before: current.next }).then(
      (page) => {
        if (id !== generation.current) return;
        setMore({ busy: false, error: null });
        setResult((r) => r && { ...r, found: { ...page, items: [...r.found.items, ...page.items] } });
      },
      (failed: unknown) => id === generation.current && setMore({ busy: false, error: messageOf(failed) }),
    );
  };

  const changed = () => setAttempt((n) => n + 1);
  const added = (saved: ExpenseDetail, notice: string | null, unsent?: Unsent[]) => {
    setAdding(false);
    last.current = saved.id;
    expensesChanged();
    changed();
    // The opened expense says it itself, and a toast would lie over its buttons.
    if (notice !== null || unsent?.length) setViewing({ id: saved.id, notice, unsent });
    else toast(saved.state === "paid" ? `${saved.number} saved.` : `${saved.number} sent for approval.`, "success");
  };

  const set = (patch: Partial<Chosen>) => setFilters((f) => ({ ...f, ...patch }));
  const select = (id: "categoryId" | "state" | "way", label: string, options: [string, string][], quick = false) => (
    <div className={`${quick ? "flex-1 basis-36 sm:w-48 sm:flex-none" : ""}`}>
      <label htmlFor={`expenses-${id}`} className={quick ? "sr-only" : labelClass}>
        {label}
      </label>
      <select id={`expenses-${id}`} value={filters[id]} onChange={(e) => set({ [id]: e.target.value })} className={selectClass}>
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
      <label htmlFor={`expenses-${id}`} className={labelClass}>
        {label}
      </label>
      <input id={`expenses-${id}`} type="date" value={filters[id]} onChange={(e) => set({ [id]: e.target.value })} className="w-full min-w-0" />
    </div>
  );

  const found = result?.found ?? null;
  // Of the answer shown, not of the filters: the next answer may still be on its way.
  const filtered = result !== null && Object.keys((JSON.parse(result.key) as [object])[0]).length > 0;
  return (
    <Page
      actions={
        hasPermission(me.user, "store.lists") && (
          <button type="button" aria-haspopup="dialog" onClick={() => setListing(true)} className={secondaryButton}>
            Categories
          </button>
        )
      }
      main={
        hasPermission(me.user, "expense.create") && (
          <button type="button" aria-haspopup="dialog" onClick={() => setAdding(true)} className={primaryButton}>
            <Plus size={18} aria-hidden />
            Add expense
          </button>
        )
      }
      detail={
        viewing !== null && <ExpenseView key={viewing.id} place="beside" expenseId={viewing.id} notice={viewing.notice} unsent={viewing.unsent} onClose={() => setViewing(null)} onChanged={changed} />
      }
    >
    <div className="min-w-0 space-y-[11px]">
      {found !== null && found.items.length > 0 && (
        <DarkPanel name="Total of these expenses" label={filtered ? "These expenses" : hasPermission(me.user, "expense.view") ? "All expenses" : "Your expenses"} value={money(found.total, currency)} aside="Refused and cancelled ones are not counted" dim={current === null}>
                  <div aria-hidden className="mt-3.5 flex h-3.5 gap-1">
                    {found.categories.map((c) => (
                      <i key={c.id} className={`min-w-1 rounded-full ${toneOf(c.id, categories)}`} style={{ flexGrow: Number(c.total), flexBasis: 0 }} />
                    ))}
                  </div>
                  <details className="group">
                    <summary className="flex min-h-11 w-fit cursor-pointer list-none items-center gap-2 text-[15px] font-medium text-ink [&::-webkit-details-marker]:hidden">
                      <ChevronDown size={18} aria-hidden className="shrink-0 group-open:rotate-180 motion-safe:transition-transform" />
                      Total by category
                    </summary>
                    <ul className="flex flex-wrap gap-x-10 gap-y-2 pt-2">
                      {found.categories.map((c) => (
                        <li key={c.id} className="min-w-0">
                          <span className="flex items-center gap-2 text-[15px] text-ink-muted">
                            <i aria-hidden className={`h-2.5 w-2.5 shrink-0 rounded-full ${toneOf(c.id, categories)}`} />
                            <span className="min-w-0 [overflow-wrap:anywhere]">{c.name}</span>
                          </span>
                          <span className="num block text-[22px] font-bold text-ink">{money(c.total, currency)}</span>
                        </li>
                      ))}
                    </ul>
                  </details>
        </DarkPanel>
      )}
      {!hasPermission(me.user, "expense.view") && <p className="text-[14px] text-ink-muted">These are the expenses you recorded.</p>}
      {/* Without expense.view the list holds one's own only, so the number would not match it. */}
      {hasPermission(me.user, "expense.view") && waiting > 0 && filters.state !== "waiting" && (
        <button type="button" onClick={() => {
            setTyped("");
            setText({ search: "", payee: "" });
            setFilters({ ...NO_FILTERS, state: "waiting" });
          }} className="min-h-12 w-full rounded-2xl bg-warn-bg px-4 text-left font-medium text-warn">
          {`${waiting} waiting for approval. Show ${waiting === 1 ? "it" : "them"}`}
        </button>
      )}

      <section aria-label="All expenses" className="space-y-[11px]">
        <Filters
          id="expenses"
          search={
            <>
              <label htmlFor="expenses-search" className="sr-only">
                Search by number, person, bill number or note
              </label>
              <input ref={searchRef} id="expenses-search" type="search" value={typed} onChange={(e) => setTyped(e.target.value)} maxLength={120} placeholder="Search expenses" autoComplete="off" className={`${inputClass} w-full`} />
            </>
          }
          tuck
          quick={
            <>
              {select("state", "State", [["", "Any state"], ["waiting", "Waiting"], ["paid", "Paid"], ["refused", "Refused"], ["cancelled", "Cancelled"]], true)}
              {select("categoryId", "Category", [["", "All categories"], ...categories.map((c): [string, string] => [c.id, c.name])], true)}
            </>
          }
          more={
            <>
              {day("from", "From")}
              {day("to", "To")}
              {select("way", "Paid by", [["", "Any way"], ...EXPENSE_WAYS.map((w): [string, string] => [w, WAY_TEXT[w]])])}
              <div className="min-w-0">
                <label htmlFor="expenses-payee" className={labelClass}>
                  Paid to
                </label>
                <input id="expenses-payee" list="expenses-payees" value={filters.payee} onChange={(e) => set({ payee: e.target.value })} maxLength={80} autoComplete="off" placeholder="Whole name" className="w-full min-w-0" />
                <datalist id="expenses-payees">
                  {payees.map((p) => (
                    <option key={p} value={p} />
                  ))}
                </datalist>
              </div>
            </>
          }
          chosen={chosen}
          onClear={() => setFilters(NO_FILTERS)}
        />

        {error !== null && (
          <div className="flex flex-wrap items-center gap-3">
            <p role="alert" className="text-[14px] font-semibold text-ink">{`Expenses could not be loaded. ${error}`}</p>
            <button type="button" onClick={changed} className={secondaryButton}>
              Try again
            </button>
          </div>
        )}
        {busy && (
          <p role="status" className="flex items-center gap-2 text-[14px] font-semibold text-ink-muted">
            <Loader2 size={16} className="animate-spin" aria-hidden /> Loading expenses
          </p>
        )}

        {found !== null && (
          <div aria-busy={busy} className={`space-y-3 transition-opacity ${current === null ? "opacity-60" : ""}`}>
            {found.items.length === 0 ? (
              <p className="text-[14px] text-ink-muted">{Object.keys(body).length > 0 ? "No expenses match." : "No expenses yet in this branch."}</p>
            ) : (
              <>
                <div className="@container">
                  <ul className={rowList}>
                    {found.items.map((row) => (
                      <li key={row.id} className={rowCard}>
                        <button
                          type="button"
                          id={`expense-${row.id}`}
                          aria-haspopup="dialog"
                          aria-current={viewing?.id === row.id ? "true" : undefined}
                          onClick={(event) => {
                            event.currentTarget.focus();
                            last.current = row.id;
                            setViewing({ id: row.id, notice: null });
                          }}
                          className={rowButton}
                        >
                          <RowIcon icon={Wallet} tone={toneOf(row.categoryId, categories)} />
                          <span className={`grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 ${COLUMNS}`}>
                          <span className="min-w-0 [overflow-wrap:anywhere]">
                            <span className="block text-[17px] leading-tight font-semibold text-ink">{row.categoryName}</span>
                            {(row.asset || row.payee || row.note) && (
                              <span className="line-clamp-2 text-[15px] text-ink">
                                {[row.asset && `${assetNo(row.asset.no)} ${row.asset.name ?? ""}`.trim(), row.payee, row.note].filter(Boolean).join(" · ")}
                              </span>
                            )}
                          </span>
                          <span className="num text-right text-lg font-bold whitespace-nowrap text-ink @2xl:col-start-4 @2xl:row-start-1">{money(row.amount, currency)}</span>
                          <span className="col-span-2 min-w-0 text-sm text-ink-muted [overflow-wrap:anywhere] @2xl:col-span-1 @2xl:col-start-2 @2xl:row-start-1">{`${dayText(row.costDate)} · ${row.number}${row.mine ? "" : ` · ${row.recordedBy}`}`}</span>
                          <span className="col-span-2 @2xl:col-span-1 @2xl:col-start-3 @2xl:row-start-1">
                            {row.state !== "paid" ? (
                              <span className={`mt-1 inline-block rounded-tag px-2.5 py-0.5 text-sm font-medium @2xl:mt-0 ${row.state === "waiting" ? "bg-warn-bg text-warn" : "bg-danger-bg text-danger"}`}>{stateText(row)}</span>
                            ) : (
                              <span className="hidden text-sm text-ink-muted @2xl:inline">Paid</span>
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
            {current !== null && current.next !== null && (
              <div className="flex flex-col items-center gap-3">
                {more.error !== null && (
                  <p role="alert" className="text-[14px] font-semibold text-ink">
                    {more.error}
                  </p>
                )}
                <button type="button" onClick={showMore} aria-disabled={more.busy} className={`${secondaryButton} aria-disabled:opacity-60`}>
                  {more.busy && <Loader2 size={16} className="animate-spin" aria-hidden />}
                  Show more
                </button>
              </div>
            )}
          </div>
        )}
      </section>

      {adding && <ExpenseForm onClose={() => setAdding(false)} onDone={added} />}
      {listing && <Categories canAdd={hasPermission(me.user, "expense.create")} onClose={() => setListing(false)} />}
    </div>
    </Page>
  );
}
