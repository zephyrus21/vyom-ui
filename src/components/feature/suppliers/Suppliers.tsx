"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Loader2, Plus } from "lucide-react";
import { Avatar } from "@/components/feature/customers/Avatar.tsx";
import { rowButton, rowCard, rowList } from "@/components/ui/Row.tsx";
import type { z } from "zod";
import { useTypeToBox } from "@/components/feature/billing/ScanBox.tsx";
import { inputClass, labelClass, primaryButton, secondaryButton, selectClass } from "@/components/feature/settings/Field.tsx";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { Filters } from "@/components/ui/Filters.tsx";
import { Page } from "@/components/ui/Page.tsx";
import { api, messageOf } from "@/lib/api.ts";
import { money } from "@/lib/receipt-text.ts";
import { isAbove, owedText } from "@/lib/supplier.ts";
import { hasPermission } from "@/shared/permissions.ts";
import type { supplierListResponse } from "@/shared/supplier-schemas.ts";
import { SupplierForm } from "./SupplierForm.tsx";
import { SupplierView } from "./SupplierView.tsx";

type Found = z.infer<typeof supplierListResponse>;
const SEARCH_WAIT_MS = 250;

// The shop's suppliers. `tabs` are the page's; keep them on top.
export function Suppliers({ tabs, sort: startSort = "name" }: { tabs?: ReactNode; sort?: "name" | "overdue" }) {
  const { me } = useSession();
  const { currency } = me.shop;
  const financial = hasPermission(me.user, "suppliers.financial");
  const [typed, setTyped] = useState("");
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<string>(startSort);
  const [archived, setArchived] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ key: string; found: Found } | null>(null);
  const [failure, setFailure] = useState<{ key: string; message: string } | null>(null);
  const [more, setMore] = useState<{ busy: boolean; error: string | null }>({ busy: false, error: null });
  const [adding, setAdding] = useState(false);
  const [viewing, setViewing] = useState<string | null>(null);
  const generation = useRef(0);
  const searchRef = useRef<HTMLInputElement>(null);
  useTypeToBox(searchRef);

  const query = new URLSearchParams({ sort, ...(search && { search }), ...(archived && { archived: "true" }) }).toString();
  const key = `${query} ${attempt}`;
  const current = result?.key === key ? result.found : null;
  const error = failure?.key === key ? failure.message : null;
  const busy = current === null && error === null;

  useEffect(() => {
    const timer = setTimeout(() => setSearch(typed.trim()), SEARCH_WAIT_MS);
    return () => clearTimeout(timer);
  }, [typed]);

  useEffect(() => {
    const id = ++generation.current;
    api<Found>("GET", `/suppliers?${key.split(" ")[0]}&offset=0`).then(
      (found) => {
        if (id !== generation.current) return;
        setResult({ key, found });
        setFailure(null);
        setMore({ busy: false, error: null });
      },
      (failed: unknown) => id === generation.current && setFailure({ key, message: messageOf(failed) }),
    );
  }, [key]);

  const showMore = () => {
    if (!current || more.busy) return;
    const id = generation.current;
    setMore({ busy: true, error: null });
    api<Found>("GET", `/suppliers?${query}&offset=${current.items.length}`).then(
      (page) => {
        if (id !== generation.current) return;
        setMore({ busy: false, error: null });
        setResult((r) => r && { ...r, found: { total: page.total, items: [...r.found.items, ...page.items] } });
      },
      (failed: unknown) => id === generation.current && setMore({ busy: false, error: messageOf(failed) }),
    );
  };

  const changed = () => setAttempt((n) => n + 1);
  const found = result?.found ?? null;

  return (
    <Page
      tabs={tabs}
      main={
        hasPermission(me.user, "suppliers.create") && (
          <button type="button" aria-haspopup="dialog" onClick={(e) => (e.currentTarget.focus(), setAdding(true))} className={primaryButton}>
            <Plus size={18} aria-hidden />
            New supplier
          </button>
        )
      }
      detail={viewing !== null && <SupplierView key={viewing} place="beside" id={viewing} onClose={() => setViewing(null)} onChanged={changed} onOpen={setViewing} />}
    >
      <div className="min-w-0 space-y-[11px]">
        <section aria-label="Suppliers" className="space-y-[11px]">
          <Filters
            id="suppliers"
            search={
              <>
                <label htmlFor="suppliers-search" className="sr-only">
                  Search by name, contact, phone or GSTIN
                </label>
                <input ref={searchRef} id="suppliers-search" type="search" value={typed} onChange={(e) => setTyped(e.target.value)} maxLength={120} placeholder="Search suppliers" autoComplete="off" className={`${inputClass} w-full`} />
              </>
            }
            tuck
            quick={
              financial && (
                <div className="flex-1 basis-36 sm:w-48 sm:flex-none">
                  <label htmlFor="suppliers-sort" className="sr-only">
                    Order
                  </label>
                  <select id="suppliers-sort" value={sort} onChange={(e) => setSort(e.target.value)} className={selectClass}>
                    <option value="name">By name</option>
                    <option value="owed">Most owed</option>
                    <option value="overdue">Most overdue</option>
                  </select>
                </div>
              )
            }
            more={
              <div className="min-w-0">
                <label htmlFor="suppliers-show" className={labelClass}>
                  Show
                </label>
                <select id="suppliers-show" value={archived ? "away" : "use"} onChange={(e) => setArchived(e.target.value === "away")} className={selectClass}>
                  <option value="use">In use</option>
                  <option value="away">Put away</option>
                </select>
              </div>
            }
            chosen={archived ? 1 : 0}
            onClear={() => setArchived(false)}
          />
          {error !== null && (
            <div className="flex flex-wrap items-center gap-3">
              <p role="alert" className="text-[14px] font-semibold text-ink">{`Suppliers could not be loaded. ${error}`}</p>
              <button type="button" onClick={changed} className={secondaryButton}>
                Try again
              </button>
            </div>
          )}
          {busy && (
            <p role="status" className="flex items-center gap-2 text-[14px] font-semibold text-ink-muted">
              <Loader2 size={16} className="animate-spin" aria-hidden /> Loading suppliers
            </p>
          )}
          {found !== null && (
            <div aria-busy={busy} className={`space-y-3 transition-opacity ${current === null ? "opacity-60" : ""}`}>
              {found.items.length === 0 && <p className="text-[14px] text-ink-muted">{search ? "No suppliers match." : archived ? "No supplier is put away." : "No suppliers yet."}</p>}
              <ul className={rowList}>
                {found.items.map((row) => (
                  <li key={row.id} className={rowCard}>
                    <button
                      type="button"
                      aria-haspopup="dialog"
                      aria-current={viewing === row.id ? "true" : undefined}
                      onClick={(e) => {
                        e.currentTarget.focus();
                        setViewing(row.id);
                      }}
                      className={rowButton}
                    >
                      <Avatar id={row.id} name={row.name} />
                      <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-4 gap-y-1">
                      <span className="min-w-0 flex-1 basis-36">
                        <span className="block text-[17px] leading-tight font-semibold text-ink [overflow-wrap:anywhere]">{row.name}</span>
                        <span className="block text-sm text-ink-muted [overflow-wrap:anywhere]">{[row.contact, row.phone].filter(Boolean).join(" · ")}</span>
                      </span>
                      {row.money && (
                        <span className="num ml-auto text-right">
                          <span className="block font-bold text-ink">{`${owedText(row.money.balance, currency)}${row.money.final ? "" : ", not final"}`}</span>
                          {isAbove(row.money.overdue) && <span className="block text-sm font-semibold text-danger">{`Overdue ${money(row.money.overdue, currency)}`}</span>}
                        </span>
                      )}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
              {current && current.items.length < current.total && (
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
        {adding && (
          <SupplierForm
            onClose={() => setAdding(false)}
            onSaved={(id) => {
              setAdding(false);
              changed();
              setViewing(id);
            }}
            onOther={(id) => {
              setAdding(false);
              setViewing(id);
            }}
          />
        )}
      </div>
    </Page>
  );
}
