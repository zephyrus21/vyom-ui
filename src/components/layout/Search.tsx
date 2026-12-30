"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import { Search as SearchIcon } from "lucide-react";
import type { z } from "zod";
import { nameOf, owesText, paiseOf } from "@/components/feature/customers/PaymentForm.tsx";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { Modal } from "@/components/ui/Modal.tsx";
import { api } from "@/lib/api.ts";
import { useBranch } from "@/lib/branch-store.ts";
import { priceRange } from "@/lib/money.ts";
import { money } from "@/lib/receipt-text.ts";
import { billSearchResponse } from "@/shared/billing-schemas.ts";
import { customerSearchResponse } from "@/shared/customer-schemas.ts";
import { formatQty, parseQty } from "@/shared/decimal.ts";
import { productListResponse } from "@/shared/product-schemas.ts";
import { hasPermission, type Access } from "@/shared/permissions.ts";
import { stockText } from "@/shared/stock-rules.ts";

const SEARCH_WAIT_MS = 250;
const LIMIT = 5;

// Without any of these three rights there is no search; each list is asked only with its own.
export const canFind = (who: Access) => (["bill.history", "customers.view", "stock.view"] as const).some((key) => hasPermission(who, key));

type Hit = { href: string; main: string; sub: string; side: ReactNode };
type Part = Hit[] | "failed" | null;
type Answer = { term: string; bills: Part; customers: Part; products: Part };

// A list that fails says so by itself; the others still stand.
const settle = <T, U>(request: Promise<T>, pick: (value: T) => U[]): Promise<U[] | "failed"> => request.then(pick, () => "failed" as const);

const sumOf = (values: string[]) => formatQty(values.reduce((n, v) => n + parseQty(v), 0n));

const hintOf = () => (/Mac|iPhone|iPad/.test(navigator.userAgent) ? "⌘K" : "Ctrl K");
const noHint = () => "Ctrl K";
const noSubscribe = () => () => {};

// The search field and, under it, the answers in groups. A result opens its record; `onDone` runs then, and when the
// search is closed without a result.
export function FindField({ inputRef, onDone = () => {} }: { inputRef?: RefObject<HTMLInputElement | null>; onDone?: () => void }) {
  const { me } = useSession();
  const who = me.user;
  const currency = me.shop.currency;
  const [typed, setTyped] = useState("");
  const [term, setTerm] = useState("");
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const boxRef = useRef<HTMLDivElement>(null);
  const hint = useSyncExternalStore(noSubscribe, hintOf, noHint);

  useEffect(() => {
    const timer = setTimeout(() => setTerm(typed.trim()), SEARCH_WAIT_MS);
    return () => clearTimeout(timer);
  }, [typed]);

  // A newer word ends the older request's wait: its answer is dropped.
  useEffect(() => {
    if (term.length < 2) return;
    let live = true;
    const may = (key: Parameters<typeof hasPermission>[1]) => hasPermission(who, key);
    Promise.all([
      may("bill.history")
        ? settle(api<z.infer<typeof billSearchResponse>>("POST", "/bills/search", { search: term }), (found) =>
            found.items.slice(0, LIMIT).map((b) => ({ href: `/bills?id=${b.id}`, main: b.number, sub: b.customerName || "No customer named", side: money(b.total, currency) })),
          )
        : null,
      may("customers.view")
        ? settle(api<z.infer<typeof customerSearchResponse>>("POST", "/customers/search", { search: term, sort: "name", offset: 0 }), (found) =>
            found.items.slice(0, LIMIT).map((c) => {
              const balance = paiseOf(c.balance);
              return {
                href: `/customers?id=${c.id}`,
                main: nameOf(c),
                sub: c.name ? c.phone : "",
                side: balance > 0n ? <span className="num inline-block rounded-tag bg-warn-bg px-2.5 py-0.5 font-bold text-warn">{owesText(balance, currency)}</span> : null,
              };
            }),
          )
        : null,
      may("stock.view")
        ? settle(api<z.infer<typeof productListResponse>>("GET", `/products?${new URLSearchParams({ search: term, sort: "added", offset: "0" })}`), (found) =>
            found.items.slice(0, LIMIT).map((p) => ({
              href: `/stock?id=${p.id}`,
              main: p.name,
              sub: priceRange(
                p.variants.map((v) => v.price),
                currency,
              ),
              side: p.countsStock ? stockText({ packs: sumOf(p.variants.map((v) => v.stock.packs)), loose: sumOf(p.variants.map((v) => v.stock.loose)) }, p.unitName, p.pieceUnitName) : "Not counted",
            })),
          )
        : null,
    ]).then(([bills, customers, products]) => {
      if (!live) return;
      setAnswer({ term, bills, customers, products });
      setActive(-1);
    });
    return () => {
      live = false;
    };
  }, [term, who, currency]);

  // The highlighted result is kept on screen as the arrows move (not in jsdom, which has no layout).
  useEffect(() => {
    if (active >= 0) document.getElementById(`find-${active}`)?.scrollIntoView?.({ block: "nearest" });
  }, [active]);

  useEffect(() => {
    const away = (event: MouseEvent) => {
      if (!boxRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", away);
    return () => document.removeEventListener("mousedown", away);
  }, []);

  // Answers to the words searched only: while the typed words differ, nothing old can be chosen.
  const ready = answer !== null && answer.term === term && term === typed.trim() ? answer : null;
  const groups: [string, Part][] = ready ? [["Bills", ready.bills], ["Customers", ready.customers], ["Products", ready.products]] : [];
  const flat = groups.flatMap(([, items]) => (Array.isArray(items) ? items : []));
  const showList = open && typed.trim().length >= 2;
  const nothing = ready !== null && groups.every(([, items]) => items === null || (Array.isArray(items) && items.length === 0));
  const message = !showList ? "" : ready === null ? "Searching…" : nothing ? `Nothing found for “${term}”.` : "";

  const clear = () => {
    setTyped("");
    setTerm("");
    setAnswer(null);
    setOpen(false);
    setActive(-1);
  };
  const finish = () => {
    clear();
    onDone();
  };

  const onKey = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      setOpen(true);
      if (flat.length === 0) return;
      const step = event.key === "ArrowDown" ? 1 : -1;
      setActive((n) => (n < 0 ? (step > 0 ? 0 : flat.length - 1) : (n + step + flat.length) % flat.length));
    } else if (event.key === "Enter") {
      // Only a highlighted result: a scanner's keys ending in Enter pick nothing by themselves.
      if (!showList || active < 0) return;
      event.preventDefault();
      document.getElementById(`find-${active}`)?.click();
    } else if (event.key === "Escape") {
      if (showList) {
        event.preventDefault();
        event.stopPropagation();
        setOpen(false);
        setActive(-1);
      } else if (typed !== "") {
        event.preventDefault();
        event.stopPropagation();
        clear();
      }
    }
  };

  return (
    <div
      ref={boxRef}
      className="relative min-w-0 flex-1"
      // Tab away closes the list; a press on a result does not move the focus, so its click still comes.
      onBlur={(event) => {
        if (!boxRef.current?.contains(event.relatedTarget as Node | null)) setOpen(false);
      }}
    >
      <label className="flex min-h-11 items-center gap-2.5 rounded-[14px] bg-ink/5 px-4 text-ink ring-line lg:min-h-12 lg:bg-panel lg:ring-1 focus-within:ring-2 focus-within:ring-primary-ink">
        <SearchIcon size={18} strokeWidth={1.9} aria-hidden className="shrink-0 text-ink-muted" />
        <input
          ref={inputRef}
          type="search"
          role="combobox"
          aria-label="Find a bill, customer or product"
          placeholder="Find a bill, customer or product"
          autoComplete="off"
          maxLength={120}
          value={typed}
          onChange={(event) => {
            setTyped(event.target.value);
            setOpen(true);
            setActive(-1);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={onKey}
          aria-expanded={showList}
          aria-controls="find-list"
          aria-autocomplete="list"
          aria-activedescendant={showList && active >= 0 ? `find-${active}` : undefined}
          className="min-w-0 flex-1 border-0 bg-transparent p-0 text-base text-ink lg:text-[15px] outline-none! placeholder:text-ink-muted"
        />
        <kbd className="hidden shrink-0 rounded-md bg-panel px-1.5 text-[13px] text-ink-muted ring-1 ring-line xl:inline" aria-hidden>
          {hint}
        </kbd>
      </label>
      {/* The status is kept in the page, outside the list, so a screen reader hears "Searching…" and "Nothing found". */}
      <div
        onMouseDown={(event) => event.preventDefault()}
        className={`text-ink ${showList ? "-mx-3 mt-2 lg:absolute lg:inset-x-0 lg:top-full lg:z-50 lg:mx-0 lg:max-h-[70vh] lg:overflow-y-auto lg:rounded-2xl lg:bg-panel lg:p-2 lg:shadow-card lg:ring-1 lg:ring-line" : "lg:hidden"}`}
      >
        <p role="status" className="px-3 py-2 text-[14.5px] text-ink-muted empty:hidden">
          {message || undefined}
        </p>
        <div id="find-list" role="listbox" aria-label="Results" hidden={!showList}>
        {showList &&
          ready !== null &&
          groups.map(([title, items]) =>
            items === null || items.length === 0 ? null : (
              <div key={title} role="group" aria-label={title}>
                <p aria-hidden className="px-3 pb-1 pt-2 text-[13px] font-medium text-ink-muted">
                  {title}
                </p>
                {items === "failed" && <p className="px-3 py-2 text-[14.5px] text-danger">{`${title} could not be loaded.`}</p>}
                {Array.isArray(items) &&
                  items.map((hit) => {
                    const index = flat.indexOf(hit);
                    return (
                      <Link
                        key={hit.href}
                        id={`find-${index}`}
                        role="option"
                        aria-selected={index === active}
                        href={hit.href}
                        onClick={finish}
                        className={`flex min-h-11 items-center gap-3 rounded-xl px-3 py-2 ${index === active ? "bg-tint" : "hover:bg-ink/5"}`}
                      >
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-semibold">{hit.main}</span>
                          {hit.sub && <span className="block truncate text-[14px] text-ink-muted">{hit.sub}</span>}
                        </span>
                        <span className="num shrink-0 text-right text-[15px] font-medium">{hit.side}</span>
                      </Link>
                    );
                  })}
              </div>
            ),
          )}
        </div>
      </div>
    </div>
  );
}

// The phone's search: from More, or Ctrl K / Cmd K.
export function FindDialog({ onClose }: { onClose: () => void }) {
  const branchId = useBranch((state) => state.activeBranchId);
  return (
    <Modal title="Find anything" onClose={onClose}>
      {/* One height, so the field stays where it is while results come. */}
      <div className="min-h-[70dvh]">
        <FindField key={branchId ?? "none"} onDone={onClose} />
      </div>
    </Modal>
  );
}
