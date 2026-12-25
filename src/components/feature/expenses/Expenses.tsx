"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2, Plus, SlidersHorizontal } from "lucide-react";
import type { z } from "zod";
import { useTypeToBox } from "@/components/feature/billing/ScanBox.tsx";
import { inputClass, labelClass, primaryButton, secondaryButton } from "@/components/feature/settings/Field.tsx";
import { selectClass } from "@/components/feature/stock/TextBox.tsx";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { api, messageOf } from "@/lib/api.ts";
import { useBranch } from "@/lib/branch-store.ts";
import { useGet } from "@/lib/cashbook.ts";
import { WAY_TEXT } from "@/lib/expense-form.ts";
import { dayText, money } from "@/lib/receipt-text.ts";
import { toast } from "@/lib/ui-store.ts";
import { EXPENSE_WAYS, type ExpenseDetail, type ExpenseSearchBody, type ExpenseSearchResponse, type expenseCategoriesResponse, type expensePayeesResponse } from "@/shared/expense-schemas.ts";
import { hasPermission } from "@/shared/permissions.ts";
import { Categories } from "./Categories.tsx";
import { ExpenseForm, type Unsent } from "./ExpenseForm.tsx";
import { ExpenseView, stateText } from "./ExpenseView.tsx";
import { expensesChanged, useWaiting } from "./waiting.ts";

type Filters = { from: string; to: string; categoryId: string; state: string; way: string; payee: string };
const NO_FILTERS: Filters = { from: "", to: "", categoryId: "", state: "", way: "", payee: "" };
const SEARCH_WAIT_MS = 250;

// The expenses of the active branch. Another branch starts the screen afresh.
export function Expenses() {
  const branchId = useBranch((state) => state.activeBranchId);
  return <BranchExpenses key={branchId} />;
}

function BranchExpenses() {
  const { me } = useSession();
  const { currency } = me.shop;
  const waiting = useWaiting();
  const [typed, setTyped] = useState("");
  const [text, setText] = useState({ search: "", payee: "" });
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const [open, setOpen] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ key: string; found: ExpenseSearchResponse } | null>(null);
  const [failure, setFailure] = useState<{ key: string; message: string } | null>(null);
  const [more, setMore] = useState<{ busy: boolean; error: string | null }>({ busy: false, error: null });
  const [adding, setAdding] = useState(false);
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

  const set = (patch: Partial<Filters>) => setFilters((f) => ({ ...f, ...patch }));
  const select = (id: "categoryId" | "state" | "way", label: string, options: [string, string][]) => (
    <div className="min-w-0">
      <label htmlFor={`expenses-${id}`} className={labelClass}>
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
  return (
    <div className="min-w-0 space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="mr-auto text-2xl font-extrabold text-ink">Expenses</h1>
        {(hasPermission(me.user, "store.lists")) && (
          <button type="button" aria-haspopup="dialog" onClick={() => setListing(true)} className={secondaryButton}>
            Categories
          </button>
        )}
        {hasPermission(me.user, "expense.create") && (
          <button type="button" aria-haspopup="dialog" onClick={() => setAdding(true)} className={primaryButton}>
            <Plus size={18} aria-hidden />
            Add expense
          </button>
        )}
      </div>
      {!hasPermission(me.user, "expense.view") && <p className="text-[14px] text-ink-muted">These are the expenses you recorded.</p>}
      {/* Without expense.view the list holds one's own only, so the number would not match it. */}
      {hasPermission(me.user, "expense.view") && waiting > 0 && filters.state !== "waiting" && (
        <button type="button" onClick={() => {
            setTyped("");
            setText({ search: "", payee: "" });
            setFilters({ ...NO_FILTERS, state: "waiting" });
          }} className={`${secondaryButton} w-full !justify-start bg-warn-bg`}>
          {`${waiting} waiting for approval. Show ${waiting === 1 ? "it" : "them"}`}
        </button>
      )}

      <section aria-label="All expenses" className="space-y-3">
        <div className="flex flex-wrap items-end gap-2">
          <div className="min-w-[160px] flex-1">
            <label htmlFor="expenses-search" className="sr-only">
              Search by number, person, bill number or note
            </label>
            <input ref={searchRef} id="expenses-search" type="search" value={typed} onChange={(e) => setTyped(e.target.value)} maxLength={120} placeholder="Number, person, bill or note" autoComplete="off" className={`${inputClass} w-full`} />
          </div>
          <button type="button" aria-expanded={open} aria-controls="expenses-filters" onClick={() => setOpen((o) => !o)} className={`${secondaryButton} sm:hidden`}>
            <SlidersHorizontal size={18} aria-hidden />
            {chosen > 0 ? `Filters (${chosen})` : "Filters"}
          </button>
        </div>
        <div id="expenses-filters" className={`${open ? "grid" : "hidden"} grid-cols-2 gap-2 sm:grid sm:grid-cols-3`}>
          {day("from", "From")}
          {day("to", "To")}
          {select("categoryId", "Category", [["", "All categories"], ...categories.map((c): [string, string] => [c.id, c.name])])}
          {select("state", "State", [["", "All"], ["waiting", "Waiting"], ["paid", "Paid"], ["refused", "Refused"], ["cancelled", "Cancelled"]])}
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
        </div>
        {chosen > 0 && (
          <button type="button" onClick={() => setFilters(NO_FILTERS)} className={secondaryButton}>
            Clear filters
          </button>
        )}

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
                <details className="rounded-[20px] border border-line bg-panel px-4 shadow-card">
                  <summary className="num min-h-11 cursor-pointer py-3 text-[17px] font-extrabold text-ink">{`Total ${money(found.total, currency)}`}</summary>
                  <ul className="space-y-1 pb-3 text-[14px] text-ink">
                    {found.categories.map((c) => (
                      <li key={c.id} className="flex flex-wrap justify-between gap-x-3">
                        <span className="min-w-0 [overflow-wrap:anywhere]">{c.name}</span>
                        <span className="num ml-auto font-bold">{money(c.total, currency)}</span>
                      </li>
                    ))}
                  </ul>
                  <p className="pb-3 text-[13px] text-ink-muted">Refused and cancelled expenses are not counted.</p>
                </details>
                <ul className="divide-y divide-line-soft rounded-[20px] border border-line bg-panel px-4 py-1 shadow-card">
                  {found.items.map((row) => (
                    <li key={row.id}>
                      <button
                        type="button"
                        id={`expense-${row.id}`}
                        aria-haspopup="dialog"
                        onClick={(event) => {
                          event.currentTarget.focus();
                          last.current = row.id;
                          setViewing({ id: row.id, notice: null });
                        }}
                        className="block min-h-11 w-full py-3 text-left"
                      >
                        <span className="flex flex-wrap items-baseline justify-between gap-x-3">
                          <span className="min-w-0 text-[15px] font-extrabold text-ink [overflow-wrap:anywhere]">{row.categoryName}</span>
                          <span className="num ml-auto whitespace-nowrap text-[16px] font-extrabold text-ink">{money(row.amount, currency)}</span>
                        </span>
                        {(row.payee || row.note) && <span className="line-clamp-2 text-[14px] text-ink [overflow-wrap:anywhere]">{[row.payee, row.note].filter(Boolean).join(" · ")}</span>}
                        <span className="block text-[13px] text-ink-muted [overflow-wrap:anywhere]">{`${dayText(row.costDate)} · ${row.number}${row.mine ? "" : ` · ${row.recordedBy}`}`}</span>
                        {row.state !== "paid" && (
                          <span className={`mt-1 inline-block rounded-full px-2 py-0.5 text-[12px] font-bold ${row.state === "waiting" ? "bg-warn-bg text-warn" : "bg-danger-bg text-danger"}`}>{stateText(row)}</span>
                        )}
                      </button>
                    </li>
                  ))}
                </ul>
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
      {viewing !== null && <ExpenseView expenseId={viewing.id} notice={viewing.notice} unsent={viewing.unsent} onClose={() => setViewing(null)} onChanged={changed} />}
      {listing && <Categories canAdd={hasPermission(me.user, "expense.create")} onClose={() => setListing(false)} />}
    </div>
  );
}
