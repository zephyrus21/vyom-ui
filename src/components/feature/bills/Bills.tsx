"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2, SlidersHorizontal } from "lucide-react";
import type { z } from "zod";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { inputClass, labelClass, secondaryButton } from "@/components/feature/settings/Field.tsx";
import { api, messageOf } from "@/lib/api.ts";
import { useBranch } from "@/lib/branch-store.ts";
import { billTitle, dayText, money, timeText } from "@/lib/receipt-text.ts";
import type { BillSearchBody, billSearchResponse } from "@/shared/billing-schemas.ts";
import { BillView } from "./BillView.tsx";
import { DayTotals } from "./DayTotals.tsx";

type Found = z.infer<typeof billSearchResponse>;
type Row = Found["items"][number];
// The filters as the form holds them; "" is "all".
type Filters = { from: string; to: string; cancelled: "" | "yes" | "no"; udhaar: "" | "yes" | "no"; kind: "" | "gst" | "normal" | "supply"; staffId: string };
type Loaded = { key: string; found: Found; more: { busy: boolean; error: string | null } };

const NO_FILTERS: Filters = { from: "", to: "", cancelled: "", udhaar: "", kind: "", staffId: "" };
const SEARCH_WAIT_MS = 250;
const selectClass = "min-h-11 w-full min-w-0 rounded-xl border-[1.5px] border-line bg-panel px-3 text-[15px] text-ink outline-none focus:border-primary";

function bodyOf(search: string, f: Filters): BillSearchBody {
  return {
    ...(search ? { search } : {}),
    ...(f.from ? { from: f.from } : {}),
    ...(f.to ? { to: f.to } : {}),
    ...(f.cancelled ? { cancelled: f.cancelled === "yes" } : {}),
    ...(f.udhaar ? { udhaar: f.udhaar === "yes" } : {}),
    ...(f.kind ? { kind: f.kind } : {}),
    ...(f.staffId ? { staffId: f.staffId } : {}),
  };
}

// The bills of the active branch and the day's totals. Another branch starts the screen afresh.
export function Bills() {
  const branchId = useBranch((state) => state.activeBranchId);
  return <BranchBills key={branchId} />;
}

// Each search carries the body it answers; only the newest one's answer is kept.
function BranchBills() {
  const { me } = useSession();
  const { currency, timezone } = me.shop;
  const [typed, setTyped] = useState("");
  const [search, setSearch] = useState("");
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const [open, setOpen] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<Loaded | null>(null);
  const [failure, setFailure] = useState<{ key: string; message: string } | null>(null);
  const [viewing, setViewing] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const generation = useRef(0);
  const moreInFlight = useRef(false);
  const listRef = useRef<HTMLUListElement>(null);
  const focusRow = useRef<number | null>(null);

  const body = bodyOf(search, filters);
  const key = JSON.stringify([body, attempt]);
  const current = result !== null && result.key === key ? result : null;
  const error = failure !== null && failure.key === key ? failure.message : null;
  const busy = current === null && error === null;
  const chosen = Object.values(filters).filter(Boolean).length;
  const filtered = search !== "" || chosen > 0;
  const rows = result?.found.items ?? null;

  useEffect(() => {
    const timer = setTimeout(() => setSearch(typed.trim()), SEARCH_WAIT_MS);
    return () => clearTimeout(timer);
  }, [typed]);

  useEffect(() => {
    const id = ++generation.current;
    moreInFlight.current = false;
    const [sent] = JSON.parse(key) as [BillSearchBody];
    api<Found>("POST", "/bills/search", sent).then(
      (found) => {
        if (id !== generation.current) return;
        setResult({ key, found, more: { busy: false, error: null } });
        setFailure(null);
      },
      (failed: unknown) => {
        // An older search that fails late must not replace the newer answer.
        if (id === generation.current) setFailure({ key, message: messageOf(failed) });
      },
    );
  }, [key]);

  // When the last page removes Show more, the focus goes to the first new row.
  useEffect(() => {
    if (focusRow.current === null) return;
    const row = listRef.current?.querySelectorAll("button")[focusRow.current];
    focusRow.current = null;
    if (document.activeElement === null || document.activeElement === document.body) row?.focus({ preventScroll: true });
  }, [result]);

  const showMore = () => {
    if (current === null || current.found.next === null || moreInFlight.current) return;
    moreInFlight.current = true;
    const id = generation.current;
    setResult((r) => r && { ...r, more: { busy: true, error: null } });
    api<Found>("POST", "/bills/search", { ...body, before: current.found.next }).then(
      (page) => {
        if (id !== generation.current) return;
        moreInFlight.current = false;
        if (page.next === null) focusRow.current = current.found.items.length;
        setResult((r) => r && { ...r, found: { ...page, items: [...r.found.items, ...page.items] }, more: { busy: false, error: null } });
      },
      (failed: unknown) => {
        if (id !== generation.current) return;
        moreInFlight.current = false;
        setResult((r) => r && { ...r, more: { busy: false, error: messageOf(failed) } });
      },
    );
  };

  const set = (patch: Partial<Filters>) => setFilters((f) => ({ ...f, ...patch }));
  const clear = () => {
    setTyped("");
    setSearch("");
    setFilters(NO_FILTERS);
  };

  const select = (id: keyof Filters, label: string, options: [string, string][]) => (
    <div className="min-w-0">
      <label htmlFor={`bills-${id}`} className={labelClass}>
        {label}
      </label>
      <select id={`bills-${id}`} value={filters[id]} onChange={(event) => set({ [id]: event.target.value })} className={selectClass}>
        {options.map(([value, text]) => (
          <option key={value} value={value}>
            {text}
          </option>
        ))}
      </select>
    </div>
  );
  const day = (id: "from" | "to", label: string) => (
    <div className="min-w-0">
      <label htmlFor={`bills-${id}`} className={labelClass}>
        {label}
      </label>
      <input id={`bills-${id}`} type="date" value={filters[id]} onChange={(event) => set({ [id]: event.target.value })} className="w-full min-w-0" />
    </div>
  );

  // The row keeps its place and gets its mark; the totals are read again.
  const changed = (id: string) => {
    setResult((r) => r && { ...r, found: { ...r.found, items: r.found.items.map((row) => (row.id === id ? { ...row, cancelled: true } : row)) } });
    setVersion((n) => n + 1);
  };

  const rowText = (row: Row) => (
    <>
      <span className="flex flex-wrap items-baseline justify-between gap-x-3">
        <span className="min-w-0 text-[15px] font-extrabold text-ink [overflow-wrap:anywhere]">{row.number}</span>
        <span className="num ml-auto whitespace-nowrap text-[16px] font-extrabold text-ink">{money(row.total, currency)}</span>
      </span>
      <span className="block text-[14px] text-ink [overflow-wrap:anywhere]">{row.customerName || row.customerPhone || "No customer named"}</span>
      <span className="block text-[13px] text-ink-muted [overflow-wrap:anywhere]">{`${dayText(row.date)}, ${timeText(row.at, timezone)} · ${row.staffName}`}</span>
      {(row.cancelled || /[1-9]/.test(row.udhaar)) && (
        <span className="mt-1 flex flex-wrap gap-1.5">
          {row.cancelled && <span className="rounded-full bg-danger-bg px-2 py-0.5 text-[12px] font-bold text-danger">Cancelled</span>}
          {/[1-9]/.test(row.udhaar) && <span className="rounded-full bg-warn-bg px-2 py-0.5 text-[12px] font-bold text-warn">{`Udhaar ${money(row.udhaar, currency)}`}</span>}
        </span>
      )}
    </>
  );

  return (
    <div className="min-w-0 space-y-4">
      <h1 className="text-2xl font-extrabold text-ink">Bills</h1>
      <DayTotals version={version} />

      <section aria-label="All bills" className="space-y-3">
        <div className="flex flex-wrap items-end gap-2">
          <div className="min-w-[160px] flex-1">
            <label htmlFor="bills-search" className="sr-only">
              Search by number, name or phone
            </label>
            <input
              id="bills-search"
              type="search"
              value={typed}
              onChange={(event) => setTyped(event.target.value)}
              onKeyDown={(event) => event.key === "Enter" && setSearch(typed.trim())}
              maxLength={120}
              placeholder="Number, name or phone"
              autoComplete="off"
              className={`${inputClass} w-full`}
            />
          </div>
          <button type="button" aria-expanded={open} aria-controls="bills-filters" onClick={() => setOpen((o) => !o)} className={`${secondaryButton} sm:hidden`}>
            <SlidersHorizontal size={18} aria-hidden />
            {chosen > 0 ? `Filters (${chosen})` : "Filters"}
          </button>
        </div>
        <div id="bills-filters" className={`${open ? "grid" : "hidden"} grid-cols-2 gap-2 sm:grid sm:grid-cols-3 lg:grid-cols-6`}>
          {day("from", "From")}
          {day("to", "To")}
          {select("cancelled", "Cancelled", [["", "All bills"], ["no", "Not cancelled"], ["yes", "Cancelled only"]])}
          {select("udhaar", "On udhaar", [["", "All bills"], ["yes", "On udhaar"], ["no", "Without udhaar"]])}
          {select("kind", "Kind of bill", [["", "All kinds"], ["normal", billTitle("normal")], ["gst", billTitle("gst")], ["supply", billTitle("supply")]])}
          {select("staffId", "Staff", [["", "All staff"], ...(result?.found.staff ?? []).map((s): [string, string] => [s.id, s.name])])}
        </div>
        {chosen > 0 && (
          <button type="button" onClick={clear} className={secondaryButton}>
            Clear filters
          </button>
        )}

        {error !== null && (
          <div className="flex flex-wrap items-center gap-3">
            <p role="alert" className="text-[14px] font-semibold text-ink">{`Bills could not be loaded. ${error}`}</p>
            <button type="button" onClick={() => setAttempt((n) => n + 1)} className={secondaryButton}>
              Try again
            </button>
          </div>
        )}
        {busy && (
          <p role="status" className="flex items-center gap-2 text-[14px] font-semibold text-ink-muted">
            <Loader2 size={16} className="animate-spin" aria-hidden />
            Loading bills
          </p>
        )}

        {rows !== null && (
          <div aria-busy={busy} className={`space-y-3 transition-opacity ${current === null ? "opacity-60" : ""}`}>
            {rows.length === 0 ? (
              <p className="text-[14px] text-ink-muted">{filtered ? "No bills match." : "No bills yet in this branch."}</p>
            ) : (
              <ul ref={listRef} className="divide-y divide-line-soft rounded-[20px] border border-line bg-panel px-4 py-1 shadow-card">
                {rows.map((row) => (
                  <li key={row.id}>
                    <button
                      type="button"
                      aria-haspopup="dialog"
                      // Focus moves here first, so the dialog gives it back to this row.
                      onClick={(event) => {
                        event.currentTarget.focus();
                        setViewing(row.id);
                      }}
                      className="block min-h-11 w-full py-3 text-left"
                    >
                      {rowText(row)}
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {current !== null && current.found.next !== null && (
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
      </section>

      {viewing !== null && <BillView billId={viewing} onClose={() => setViewing(null)} onChanged={(bill) => changed(bill.id)} />}
    </div>
  );
}
