"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import type { z } from "zod";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { inputClass, labelClass, secondaryButton, selectClass } from "@/components/feature/settings/Field.tsx";
import { ReturnView } from "@/components/feature/returns/ReturnView.tsx";
import { useTypeToBox } from "@/components/feature/billing/ScanBox.tsx";
import { Filters } from "@/components/ui/Filters.tsx";
import { Beside, Page } from "@/components/ui/Page.tsx";
import { Switch } from "@/components/ui/Tabs.tsx";
import { api, messageOf } from "@/lib/api.ts";
import { isBillCode } from "@/lib/bill-code.ts";
import { useBranch } from "@/lib/branch-store.ts";
import { METHOD, billTitle, dayText, money, timeText } from "@/lib/receipt-text.ts";
import type { BillSearchBody, billSearchResponse } from "@/shared/billing-schemas.ts";
import type { billNumberResponse, returnSearchResponse } from "@/shared/return-schemas.ts";
import { todayIn } from "@/shared/stock-rules.ts";
import { BillView } from "./BillView.tsx";
import { DayTotals } from "./DayTotals.tsx";
import { useWeek, WeekBars } from "./WeekBars.tsx";

type Found = z.infer<typeof billSearchResponse>;
type Row = Found["items"][number];
type ReturnRow = z.infer<typeof returnSearchResponse>["items"][number];
type What = "bills" | "returns";
// A page of either list; only bills come with the staff.
type Listed = { items: (Row | ReturnRow)[]; next: string | null; staff?: Found["staff"] };
// The filters as the form holds them; "" is "all".
type Chosen = { from: string; to: string; cancelled: "" | "yes" | "no"; udhaar: "" | "yes" | "no"; returned: "" | "yes" | "no"; kind: "" | "gst" | "normal" | "supply"; staffId: string };
type Loaded = { key: string; what: What; found: Listed; more: { busy: boolean; error: string | null } };

const NO_FILTERS: Chosen = { from: "", to: "", cancelled: "", udhaar: "", returned: "", kind: "", staffId: "" };
const PATH: Record<What, string> = { bills: "/bills/search", returns: "/returns/search" };
const SEARCH_WAIT_MS = 250;
// One row: number and time, customer, marks, total. In a narrow list they stack, the total beside the number.
const COLUMNS = "grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 @xl:grid-cols-[minmax(0,1.2fr)_minmax(0,1.2fr)_minmax(0,1fr)_minmax(8rem,auto)]";
const tag = "rounded-full px-2.5 py-0.5 text-sm font-medium";

// The list of returns takes the search and the dates only.
function bodyOf(what: What, search: string, f: Chosen): BillSearchBody {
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

// The bills of the active branch and what was taken in a day. Another branch starts the screen afresh.
export function Bills() {
  const branchId = useBranch((state) => state.activeBranchId);
  const router = useRouter();
  const linked = useSearchParams().get("id");
  // A switch from one branch to another moves the address out, and the bill it names is not opened again. From no
  // branch, the address waits for the first one.
  const [before, setBefore] = useState(branchId);
  // The id the address held at the switch: it is taken out, and not opened. Forgotten once the address moves on.
  const [ignored, setIgnored] = useState<string | null>(null);
  if (branchId !== before) {
    setBefore(branchId);
    if (before !== null && linked !== null) setIgnored(linked);
  }
  if (ignored !== null && linked !== ignored) setIgnored(null);
  useEffect(() => {
    if (ignored !== null && linked === ignored) router.replace("/bills", { scroll: false });
  }, [ignored, linked, router]);
  return <BranchBills key={branchId} quiet={ignored !== null || branchId === null} />;
}

// Each search carries the body it answers; only the newest one's answer is kept.
function BranchBills({ quiet }: { quiet: boolean }) {
  const { me } = useSession();
  const { currency, timezone } = me.shop;
  const [typed, setTyped] = useState("");
  const [search, setSearch] = useState("");
  const [filters, setFilters] = useState<Chosen>(NO_FILTERS);
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<Loaded | null>(null);
  const [failure, setFailure] = useState<{ key: string; message: string } | null>(null);
  const [viewing, setViewing] = useState<string | null>(null);
  const [what, setWhat] = useState<What>("bills");
  const [slip, setSlip] = useState<string | null>(null);
  // A row pressed again opens its bill afresh, also when the panel has moved on to a return's slip.
  const [presses, setPresses] = useState(0);
  const [version, setVersion] = useState(0);
  // Why a receipt's bill could not be opened.
  const [notFound, setNotFound] = useState<string | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  useTypeToBox(searchRef);
  const generation = useRef(0);
  const moreInFlight = useRef(false);
  const listRef = useRef<HTMLUListElement>(null);
  const focusRow = useRef<number | null>(null);
  const router = useRouter();
  // `?id=`, from the search: that bill opens as a row does. Only an id is ever sent.
  const linked = useSearchParams().get("id");
  const linkedId = linked !== null && /^[0-9a-f-]{36}$/i.test(linked) ? linked : null;
  const [seenLink, setSeenLink] = useState<string | null>(null);
  // A row tap took the id out of the address: the bill it opened stays.
  const [kept, setKept] = useState(false);
  if (linkedId !== seenLink) {
    setSeenLink(linkedId);
    if (linkedId !== null) {
      if (!quiet) {
        setViewing(linkedId);
        setSlip(null);
        setPresses((n) => n + 1);
      }
    } else if (kept) {
      setKept(false);
    } else if (seenLink !== null) {
      // The id went away by Back: the bill closes, as a list's does.
      setViewing(null);
    }
  }
  const closeBill = () => {
    setViewing(null);
    // An id from the address leaves it with the bill.
    if (linkedId !== null) router.replace("/bills", { scroll: false });
  };

  const today = todayIn(timezone);
  // The list's dates choose the day of the totals too: one day alone is that day, anything else today.
  const day = filters.from !== "" && filters.from === filters.to && filters.from <= today ? filters.from : null;
  const date = day ?? today;
  const week = useWeek(today, version);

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

  const set = (patch: Partial<Chosen>) => setFilters((f) => ({ ...f, ...patch }));
  const clear = () => {
    setTyped("");
    setSearch("");
    setFilters(NO_FILTERS);
  };

  const chooseDay = (value: string) => set({ from: value, to: value });

  const select = (id: keyof Chosen, label: string, options: [string, string][]) => (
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
  const dateField = (id: "from" | "to", label: string) => (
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

  // Whatever else is opened takes the id out of the address, so the same id chosen in the search opens again.
  const leaveAddress = () => {
    if (linkedId === null) return;
    setKept(true);
    router.replace("/bills", { scroll: false });
  };
  const openOther = (id: string) => {
    setViewing(id);
    leaveAddress();
  };

  // A receipt's barcode, or a whole bill number and Enter, opens that bill.
  const openByNumber = (code: string) => {
    setNotFound(null);
    api<z.infer<typeof billNumberResponse>>("GET", `/bills/by-number?${new URLSearchParams({ number: code })}`).then(
      (answer) => {
        setTyped("");
        setSearch("");
        setSlip(null);
        openOther(answer.id);
        // Also when it is already the one shown: its panel may be on a return's slip.
        setPresses((n) => n + 1);
      },
      (failed: unknown) => setNotFound(`${code}: ${messageOf(failed)}`),
    );
  };

  // The row keeps its place and gets its mark; the totals are read again.
  const changed = (id: string, cancelled: boolean) => {
    if (cancelled) setResult((r) => r && { ...r, found: { ...r.found, items: r.found.items.map((row) => (row.id === id ? { ...row, cancelled } : row)) } });
    // Not cancelled: something was returned, which the list of returns does not have yet.
    if (!cancelled && what === "returns") setAttempt((n) => n + 1);
    setVersion((n) => n + 1);
  };

  const returnText = (row: ReturnRow) => (
    <span className={COLUMNS}>
      <span className="min-w-0">
        <span className="block font-semibold text-ink [overflow-wrap:anywhere]">{row.number}</span>
        <span className="block text-sm text-ink-muted [overflow-wrap:anywhere]">{`${dayText(row.date)}, ${timeText(row.at, timezone)} · ${row.staffName}`}</span>
      </span>
      <span className="col-span-2 row-start-2 min-w-0 self-center text-ink [overflow-wrap:anywhere] @xl:col-span-1 @xl:row-start-auto">{row.customerName || row.customerPhone || "No customer named"}</span>
      <span className="col-span-2 row-start-3 min-w-0 self-center text-sm text-ink-muted [overflow-wrap:anywhere] @xl:col-span-1 @xl:row-start-auto">{`Bill ${row.billNumber}`}</span>
      <span className="num col-start-2 row-start-1 self-center whitespace-nowrap text-right text-lg font-bold text-ink @xl:col-start-auto @xl:row-start-auto">{money(row.value, currency)}</span>
    </span>
  );

  // Udhaar is said by its own mark, with the amount.
  const paidBy = (row: Row) =>
    row.paidBy
      .filter((way) => way !== "udhaar" || !/[1-9]/.test(row.udhaar))
      .map((way) => METHOD[way])
      .join(", ");

  const rowText = (row: Row) => (
    <span className={COLUMNS}>
      <span className="min-w-0">
        <span className="block font-semibold text-ink [overflow-wrap:anywhere]">{row.number}</span>
        <span className="block text-sm text-ink-muted [overflow-wrap:anywhere]">
          {`${dayText(row.date)}, ${timeText(row.at, timezone)} · ${row.staffName}`}
          {/* In a narrow list the ways stand here; in a wide one in their column. */}
          {paidBy(row) && <span className="@xl:hidden">{` · ${paidBy(row)}`}</span>}
        </span>
      </span>
      <span className="col-span-2 row-start-2 min-w-0 self-center text-ink [overflow-wrap:anywhere] @xl:col-span-1 @xl:row-start-auto">{row.customerName || row.customerPhone || <span className="text-ink-muted">No customer named</span>}</span>
      <span className="col-span-2 row-start-3 flex min-w-0 flex-wrap items-center gap-1.5 self-center @xl:col-span-1 @xl:row-start-auto">
        {paidBy(row) && <span className="hidden text-ink @xl:inline">{paidBy(row)}</span>}
        {row.cancelled && <span className={`${tag} bg-danger-bg text-danger`}>Cancelled</span>}
        {/[1-9]/.test(row.udhaar) && <span className={`${tag} bg-warn-bg text-warn`}>{`Udhaar ${money(row.udhaar, currency)}`}</span>}
      </span>
      <span className={`num col-start-2 row-start-1 self-center whitespace-nowrap text-right text-lg font-bold @xl:col-start-auto @xl:row-start-auto ${row.cancelled ? "text-ink-muted" : "text-ink"}`}>{money(row.total, currency)}</span>
    </span>
  );

  const staff = result?.found.staff ?? [];
  const heads = what === "bills" ? ["Bill", "Customer", "Paid by", "Total"] : ["Return", "Customer", "Bill", "Value"];
  // Placed beside the list here rather than by Page, to lie below the day's figure as drawn.
  const detail =
    viewing !== null ? (
      <BillView key={`${viewing} ${presses}`} billId={viewing} place="beside" onOpenBill={openOther} onClose={closeBill} onChanged={(bill) => changed(bill.id, bill.cancelled !== null)} />
    ) : slip !== null ? (
      <ReturnView
        key={slip}
        returnId={slip}
        place="beside"
        onClose={() => setSlip(null)}
        onOpenBill={(id) => {
          setSlip(null);
          setViewing(id);
        }}
      />
    ) : null;

  return (
    <Page
      title="Bills"
      actions={
        <div className="flex flex-wrap items-end gap-x-4 gap-y-2 max-sm:w-[calc(100vw-2rem)]">
          <WeekBars week={week} today={today} chosen={date} currency={currency} onChoose={chooseDay} />
          <label htmlFor="day" className="flex min-h-11 items-center gap-2 rounded-full bg-ink/5 pl-4 pr-2 text-[15px] font-medium text-ink">
            Other day
            <input id="day" type="date" value={day ?? ""} max={today} onChange={(event) => event.target.value <= today && chooseDay(event.target.value)} className="min-h-11 !w-40 !bg-transparent !px-2 !py-2" />
          </label>
        </div>
      }
    >
      <DayTotals date={date} today={today} version={version} />

      <section aria-label={`All ${what}`} className="space-y-3">
        <Switch label="Which list" options={[["bills", "Bills"], ["returns", "Returns"]]} value={what} onPick={setWhat} className="w-full sm:w-60" />

        <Filters
          id="bills"
          chosen={chosen}
          onClear={clear}
          search={
            <>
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
                className={`${inputClass} w-full !rounded-full`}
              />
            </>
          }
          tuck
          quick={
            what === "bills" && (
              <div className="min-w-0 max-w-full">
                <label htmlFor="bills-staffId" className="sr-only">
                  Staff
                </label>
                <select id="bills-staffId" value={filters.staffId} onChange={(event) => set({ staffId: event.target.value })} className={`${selectClass} !w-auto max-w-[14rem] !rounded-full`}>
                  <option value="">All staff</option>
                  {staff.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>
            )
          }
          more={
            <>
              {dateField("from", "From")}
              {dateField("to", "To")}
              {what === "bills" && (
                <>
                  {select("cancelled", "Cancelled", [["", "All bills"], ["no", "Not cancelled"], ["yes", "Cancelled only"]])}
                  {select("udhaar", "On udhaar", [["", "All bills"], ["yes", "On udhaar"], ["no", "Without udhaar"]])}
                  {select("returned", "Returns", [["", "All bills"], ["yes", "With a return"], ["no", "Without a return"]])}
                  {select("kind", "Kind of bill", [["", "All kinds"], ["normal", billTitle("normal")], ["gst", billTitle("gst")], ["supply", billTitle("supply")]])}
                </>
              )}
            </>
          }
        />

        <Beside detail={detail} className="space-y-3">
        {notFound !== null && (
          <p ref={notFoundRef} role="alert" className="rounded-xl border border-danger bg-danger-bg px-3.5 py-2.5 text-sm font-medium text-ink [overflow-wrap:anywhere]">
            {notFound}
          </p>
        )}
        {error !== null && (
          <div className="flex flex-wrap items-center gap-3">
            <p role="alert" className="text-sm font-medium text-ink">{`${what === "bills" ? "Bills" : "Returns"} could not be loaded. ${error}`}</p>
            <button type="button" onClick={() => setAttempt((n) => n + 1)} className={secondaryButton}>
              Try again
            </button>
          </div>
        )}
        {busy && (
          <p role="status" className="flex items-center gap-2 text-sm font-medium text-ink-muted">
            <Loader2 size={16} className="animate-spin" aria-hidden />
            {`Loading ${what}`}
          </p>
        )}

        {rows !== null && (
          <div aria-busy={busy} className={`@container space-y-3 transition-opacity ${current === null ? "opacity-60" : ""}`}>
            {rows.length === 0 ? (
              <p className="text-sm text-ink-muted">{filtered ? `No ${what} match.` : `No ${what} yet in this branch.`}</p>
            ) : (
              <div>
                <div aria-hidden className={`${COLUMNS} hidden px-3 pb-2 text-sm font-semibold text-ink @xl:grid`}>
                  {heads.map((head, i) => (
                    <span key={head} className={i === 3 ? "text-right" : ""}>
                      {head}
                    </span>
                  ))}
                </div>
                <ul ref={listRef} className="divide-y divide-line-soft">
                  {rows.map((row) => {
                    const shown = row.id === (viewing ?? slip);
                    return (
                      <li key={row.id}>
                        <button
                          type="button"
                          aria-current={shown ? "true" : undefined}
                          // Focus moves here first, so the detail gives it back to this row.
                          onClick={(event) => {
                            event.currentTarget.focus();
                            setViewing(what === "bills" ? row.id : null);
                            setSlip(what === "bills" ? null : row.id);
                            setPresses((n) => n + 1);
                            leaveAddress();
                          }}
                          className="block min-h-11 w-full rounded-[14px] px-3 py-3 text-left max-sm:-mx-3 max-sm:w-[calc(100%+24px)] hover:bg-surface aria-[current=true]:bg-tint"
                        >
                          {"billNumber" in row ? returnText(row) : rowText(row)}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}
            {current !== null && current.found.next !== null && (
              <div className="flex flex-col items-center gap-3">
                {current.more.error !== null && (
                  <p role="alert" className="text-sm font-medium text-ink">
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
        </Beside>
      </section>
    </Page>
  );
}
