"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Plus } from "lucide-react";
import type { z } from "zod";
import { inputClass, labelClass, primaryButton, secondaryButton } from "@/components/feature/settings/Field.tsx";
import { selectClass } from "@/components/feature/stock/TextBox.tsx";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { api } from "@/lib/api.ts";
import { dayText, money } from "@/lib/receipt-text.ts";
import type { customerSearchResponse } from "@/shared/customer-schemas.ts";
import { hasPermission } from "@/shared/permissions.ts";
import { CustomerForm } from "./AccountForms.tsx";
import { CustomerPage } from "./CustomerPage.tsx";
import { Owing, QuickReceive } from "./Owing.tsx";
import { PagedList } from "./PagedList.tsx";
import { nameOf, owesText, paiseOf } from "./PaymentForm.tsx";

type Page = z.infer<typeof customerSearchResponse>;
type Sort = "name" | "spend" | "visits" | "lastVisit";
type Show = "all" | "owing" | "30" | "60" | "90";
const SEARCH_WAIT_MS = 250;
const wrap = "[overflow-wrap:anywhere]";

// One menu entry, two tabs: Customers and Udhaar (who owes). A customer is opened by id, in the address bar.
export function Customers() {
  const { me } = useSession();
  const views = hasPermission(me.user, "customers.view");
  const receives = hasPermission(me.user, "credit.receive");
  const router = useRouter();
  const linked = useSearchParams().get("id");
  // Only an id is ever put in a path.
  const openId = views && linked !== null && /^[0-9a-f-]{36}$/i.test(linked) ? linked : null;
  const [tab, setTab] = useState<"customers" | "udhaar">("customers");
  const [stamp, setStamp] = useState(0);
  const [adding, setAdding] = useState(false);
  const left = useRef<string | null>(null);
  const open = (id: string) => router.push(`/customers?id=${id}`, { scroll: false });

  // Back from a customer: the lists are read again, and the focus returns to that row.
  useEffect(() => {
    if (openId !== null) {
      left.current = openId;
      return;
    }
    const id = left.current;
    if (id === null) return;
    left.current = null;
    setStamp((n) => n + 1);
    document.getElementById(`c-${id}`)?.focus();
    document.getElementById(`o-${id}`)?.focus();
  }, [openId]);

  if (!views) {
    return (
      <div className="min-w-0 space-y-3">
        <h1 className="text-2xl font-extrabold text-ink">Udhaar</h1>
        <QuickReceive onDone={() => {}} />
      </div>
    );
  }

  const tabButton = (value: typeof tab, label: string) => (
    <button type="button" aria-pressed={tab === value} onClick={() => setTab(value)} className={`${tab === value ? primaryButton : secondaryButton} flex-1 sm:flex-none`}>
      {label}
    </button>
  );
  return (
    <>
      {openId !== null && <CustomerPage key={openId} id={openId} onBack={() => router.push("/customers", { scroll: false })} onOpen={open} />}
      {/* Kept while a customer is open, so the search and the place in the list are still there on the way back. */}
      <div hidden={openId !== null} className="min-w-0 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-2xl font-extrabold text-ink">Customers</h1>
          {hasPermission(me.user, "customers.edit") && (
            <button
              type="button"
              onClick={(event) => {
                event.currentTarget.focus();
                setAdding(true);
              }}
              className={primaryButton}
            >
              <Plus size={18} aria-hidden />
              Add customer
            </button>
          )}
        </div>
        <div className="flex gap-2">
          {tabButton("customers", "Customers")}
          {tabButton("udhaar", "Udhaar")}
        </div>
        {tab === "customers" ? (
          <Directory stamp={stamp} onOpen={open} />
        ) : (
          <>
            {receives && <QuickReceive onDone={() => setStamp((n) => n + 1)} />}
            <Owing stamp={stamp} onOpen={open} />
          </>
        )}
      </div>
      {adding && (
        <CustomerForm
          onClose={() => {
            setAdding(false);
            setStamp((n) => n + 1);
          }}
          onSaved={(id) => {
            setAdding(false);
            open(id);
          }}
          onOpen={(id) => {
            setAdding(false);
            open(id);
          }}
        />
      )}
    </>
  );
}

function Directory({ stamp, onOpen }: { stamp: number; onOpen: (id: string) => void }) {
  const { me } = useSession();
  const currency = me.shop.currency;
  const [typed, setTyped] = useState("");
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<Sort>("name");
  const [show, setShow] = useState<Show>("all");
  useEffect(() => {
    const timer = setTimeout(() => setSearch(typed.trim()), SEARCH_WAIT_MS);
    return () => clearTimeout(timer);
  }, [typed]);
  const body = { ...(search && { search }), sort, ...(show === "owing" ? { owing: true } : show !== "all" && { lapsed: Number(show) }) };

  return (
    <div className="min-w-0 space-y-3">
      <div className="grid grid-cols-2 gap-2 sm:flex sm:items-end">
        <div className="col-span-2 min-w-0 sm:flex-1">
          <label htmlFor="customer-search" className={labelClass}>
            Search by name or phone
          </label>
          <input id="customer-search" type="search" value={typed} onChange={(event) => setTyped(event.target.value)} maxLength={120} autoComplete="off" className={`${inputClass} w-full`} />
        </div>
        <div className="min-w-0 sm:w-44">
          <label htmlFor="customer-sort" className={labelClass}>
            Sort by
          </label>
          <select id="customer-sort" value={sort} onChange={(event) => setSort(event.target.value as Sort)} className={selectClass}>
            <option value="name">Name (A–Z)</option>
            <option value="spend">Spent most</option>
            <option value="visits">Most visits</option>
            <option value="lastVisit">Last visit</option>
          </select>
        </div>
        <div className="min-w-0 sm:w-52">
          <label htmlFor="customer-show" className={labelClass}>
            Show
          </label>
          <select id="customer-show" value={show} onChange={(event) => setShow(event.target.value as Show)} className={selectClass}>
            <option value="all">Everyone</option>
            <option value="owing">Owing money</option>
            <option value="30">Not seen for 30 days</option>
            <option value="60">Not seen for 60 days</option>
            <option value="90">Not seen for 90 days</option>
          </select>
        </div>
      </div>
      <PagedList<Page["items"][number], Page>
        query={JSON.stringify(body)}
        stamp={stamp}
        load={(offset) => api("POST", "/customers/search", { ...body, offset })}
        noun={["customer", "customers"]}
        empty={search || show !== "all" ? "No customers match" : "No customers yet"}
        row={(c) => (
          <button type="button" id={`c-${c.id}`} onClick={() => onOpen(c.id)} className="block min-h-11 w-full py-3 text-left">
            <span className="flex flex-wrap items-baseline justify-between gap-x-3">
              <span className={`min-w-0 text-[15px] font-extrabold text-ink ${wrap}`}>{nameOf(c)}</span>
              {paiseOf(c.balance) !== 0n && <span className={`num text-[15px] font-bold text-ink ${wrap}`}>{owesText(paiseOf(c.balance), currency)}</span>}
            </span>
            <span className={`block text-[13px] text-ink-muted ${wrap}`}>
              {[c.name && c.phone, `Spent ${money(c.spend, currency)}`, c.visits === 1 ? "1 visit" : `${c.visits} visits`, c.lastVisit && `Last ${dayText(c.lastVisit)}`].filter(Boolean).join(" · ")}
            </span>
          </button>
        )}
      />
    </div>
  );
}
