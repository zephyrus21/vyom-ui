"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2, SlidersHorizontal } from "lucide-react";
import type { z } from "zod";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { inputClass, labelClass, secondaryButton } from "@/components/feature/settings/Field.tsx";
import { ReturnView } from "@/components/feature/returns/ReturnView.tsx";
import { useTypeToBox } from "@/components/feature/billing/ScanBox.tsx";
import { api, messageOf } from "@/lib/api.ts";
import { isBillCode } from "@/lib/bill-code.ts";
import { useBranch } from "@/lib/branch-store.ts";
import { billTitle, dayText, money, timeText } from "@/lib/receipt-text.ts";
import type { BillSearchBody, billSearchResponse } from "@/shared/billing-schemas.ts";
import type { billNumberResponse, returnSearchResponse } from "@/shared/return-schemas.ts";
import { BillView } from "./BillView.tsx";
import { DayTotals } from "./DayTotals.tsx";

type Found = z.infer<typeof billSearchResponse>;
type Row = Found["items"][number];
type ReturnRow = z.infer<typeof returnSearchResponse>["items"][number];
type What = "bills" | "returns";
// A page of either list; only bills come with the staff.
type Listed = { items: (Row | ReturnRow)[]; next: string | null; staff?: Found["staff"] };
// The filters as the form holds them; "" is "all".
type Filters = { from: string; to: string; cancelled: "" | "yes" | "no"; udhaar: "" | "yes" | "no"; returned: "" | "yes" | "no"; kind: "" | "gst" | "normal" | "supply"; staffId: string };
type Loaded = { key: string; what: What; found: Listed; more: { busy: boolean; error: string | null } };

const NO_FILTERS: Filters = { from: "", to: "", cancelled: "", udhaar: "", returned: "", kind: "", staffId: "" };
const PATH: Record<What, string> = { bills: "/bills/search", returns: "/returns/search" };
const SEARCH_WAIT_MS = 250;
const selectClass = "min-h-11 w-full min-w-0 rounded-xl border-[1.5px] border-line bg-panel px-3 text-[15px] text-ink outline-none focus:border-primary";

// The list of returns takes the search and the dates only.
function bodyOf(what: What, search: string, f: Filters): BillSearchBody {
  if (what === "returns") return bodyOf("bills", search, { ...NO_FILTERS, from: f.from, to: f.to });
  return {
    ...(search ? { search } : {}),
    ...(f.from ? { from: f.from } : {}),
    ...(f.to ? { to: f.to } : {}),
    ...(f.cancelled ? { cancelled: f.cancelled === "yes" } : {}),
    ...(f.udhaar ? { udhaar: f.udhaar === "yes" } : {}),
    ...(f.returned ? { returned: f.returned === "yes" } : {}),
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
  const [what, setWhat] = useState<What>("bills");
  const [slip, setSlip] = useState<string | null>(null);
  // Why a receipt's bill could not be opened.
  const [notFound, setNotFound] = useState<string | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  useTypeToBox(searchRef);
  const [version, setVersion] = useState(0);
  const generation = useRef(0);
  const moreInFlight = useRef(false);
  const listRef = useRef<HTMLUListElement>(null);
  const focusRow = useRef<number | null>(null);

  const body = bodyOf(what, search, filters);
  const key = JSON.stringify([what, body, attempt]);
  const current = result !== null && result.key === key ? result : null;
  const error = failure !== null && failure.key === key ? failure.message : null;
  const busy = current === null && error === null;
  const chosen = Object.values(what === "bills" ? filters : { from: filters.from, to: filters.to }).filter(Boolean).length;
  const filtered = search !== "" || chosen > 0;
  // The other list's rows are never shown in this one's place.
  const rows = result?.what === what ? result.found.items : null;

  useEffect(() => {
    const timer = setTimeout(() => setSearch(typed.trim()), SEARCH_WAIT_MS);
    return () => clearTimeout(timer);
  }, [typed]);

  useEffect(() => {
    const id = ++generation.current;
    moreInFlight.current = false;
    const [asked, sent] = JSON.parse(key) as [What, BillSearchBody];
    api<Listed>("POST", PATH[asked], sent).then(
      (found) => {
        if (id !== generation.current) return;
        setResult({ key, what: asked, found, more: { busy: false, error: null } });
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
    api<Listed>("POST", PATH[what], { ...body, before: current.found.next }).then(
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

  // Drawn below the filters: brought into view, or a scan seems to have done nothing.
  const notFoundRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    notFoundRef.current?.scrollIntoView?.({ block: "center" });
  }, [notFound]);

  // A receipt's barcode, or a whole bill number and Enter, opens that bill.
  const openByNumber = (code: string) => {
    setNotFound(null);
    api<z.infer<typeof billNumberResponse>>("GET", `/bills/by-number?${new URLSearchParams({ number: code })}`).then(
      (answer) => {
        setTyped("");
        setSearch("");
        setViewing(answer.id);
      },
      (failed: unknown) => setNotFound(`${code}: ${messageOf(failed)}`),
    );
  };

  // The row keeps its place and gets its mark; the totals are read again.
  const changed = (id: string, cancelled: boolean) => {
    if (cancelled) setResult((r) => r && { ...r, found: { ...r.found, items: r.found.items.map((row) => (row.id === id ? { ...row, cancelled } : row)) } });
    setVersion((n) => n + 1);
  };

  const returnText = (row: ReturnRow) => (
    <>
      <span className="flex flex-wrap items-baseline justify-between gap-x-3">
        <span className="min-w-0 text-[15px] font-extrabold text-ink [overflow-wrap:anywhere]">{row.number}</span>
        <span className="num ml-auto whitespace-nowrap text-[16px] font-extrabold text-ink">{money(row.value, currency)}</span>
      </span>
      <span className="block text-[14px] text-ink [overflow-wrap:anywhere]">{row.customerName || row.customerPhone || "No customer named"}</span>
      <span className="block text-[13px] text-ink-muted [overflow-wrap:anywhere]">{`Bill ${row.billNumber}`}</span>
      <span className="block text-[13px] text-ink-muted [overflow-wrap:anywhere]">{`${dayText(row.date)}, ${timeText(row.at, timezone)} · ${row.staffName}`}</span>
    </>
  );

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

      <div role="group" aria-label="Which list" className="flex gap-2">
        {(["bills", "returns"] as const).map((value) => (
          <button
            key={value}
            type="button"
            aria-pressed={what === value}
            onClick={() => setWhat(value)}
            className={`${secondaryButton} flex-1 sm:flex-none ${what === value ? "!border-primary !bg-primary !text-on-primary" : ""}`}
          >
            {value === "bills" ? "Bills" : "Returns"}
          </button>
        ))}
      </div>

      <section aria-label={`All ${what}`} className="space-y-3">
        <div className="flex flex-wrap items-end gap-2">
          <div className="min-w-[160px] flex-1">
            <label htmlFor="bills-search" className="sr-only">
              Search by number, name or phone
            </label>
            <input
              ref={searchRef}
              id="bills-search"
              type="search"
              value={typed}
              onChange={(event) => {
                setTyped(event.target.value);
                setNotFound(null);
              }}
              onKeyDown={(event) => {
                if (event.key !== "Enter") return;
                const text = event.currentTarget.value.trim();
                setSearch(text);
                if (!isBillCode(text)) return;
                // Selected, so that the next scan replaces it.
                event.currentTarget.select();
                openByNumber(text);
              }}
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
        <div id="bills-filters" className={`${open ? "grid" : "hidden"} grid-cols-2 gap-2 sm:grid sm:grid-cols-3 lg:grid-cols-4`}>
          {day("from", "From")}
          {day("to", "To")}
          {what === "bills" && (
            <>
              {select("cancelled", "Cancelled", [["", "All bills"], ["no", "Not cancelled"], ["yes", "Cancelled only"]])}
              {select("udhaar", "On udhaar", [["", "All bills"], ["yes", "On udhaar"], ["no", "Without udhaar"]])}
              {select("returned", "Returns", [["", "All bills"], ["yes", "With a return"], ["no", "Without a return"]])}
              {select("kind", "Kind of bill", [["", "All kinds"], ["normal", billTitle("normal")], ["gst", billTitle("gst")], ["supply", billTitle("supply")]])}
              {select("staffId", "Staff", [["", "All staff"], ...(result?.found.staff ?? []).map((s): [string, string] => [s.id, s.name])])}
            </>
          )}
        </div>
        {chosen > 0 && (
          <button type="button" onClick={clear} className={secondaryButton}>
            Clear filters
          </button>
        )}

        {notFound !== null && (
          <p ref={notFoundRef} role="alert" className="rounded-xl border border-danger bg-danger-bg px-3.5 py-2.5 text-[14px] font-semibold text-ink [overflow-wrap:anywhere]">
            {notFound}
          </p>
        )}
        {error !== null && (
          <div className="flex flex-wrap items-center gap-3">
            <p role="alert" className="text-[14px] font-semibold text-ink">{`${what === "bills" ? "Bills" : "Returns"} could not be loaded. ${error}`}</p>
            <button type="button" onClick={() => setAttempt((n) => n + 1)} className={secondaryButton}>
              Try again
            </button>
          </div>
        )}
        {busy && (
          <p role="status" className="flex items-center gap-2 text-[14px] font-semibold text-ink-muted">
            <Loader2 size={16} className="animate-spin" aria-hidden />
            {`Loading ${what}`}
          </p>
        )}

        {rows !== null && (
          <div aria-busy={busy} className={`space-y-3 transition-opacity ${current === null ? "opacity-60" : ""}`}>
            {rows.length === 0 ? (
              <p className="text-[14px] text-ink-muted">{filtered ? `No ${what} match.` : `No ${what} yet in this branch.`}</p>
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
                        if (what === "bills") setViewing(row.id);
                        else setSlip(row.id);
                      }}
                      className="block min-h-11 w-full py-3 text-left"
                    >
                      {"billNumber" in row ? returnText(row) : rowText(row)}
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

      {viewing !== null && <BillView billId={viewing} onClose={() => setViewing(null)} onChanged={(bill) => changed(bill.id, bill.cancelled !== null)} />}
      {slip !== null && (
        <ReturnView
          returnId={slip}
          onClose={() => setSlip(null)}
          onOpenBill={(id) => {
            setSlip(null);
            setViewing(id);
          }}
        />
      )}
    </div>
  );
}
