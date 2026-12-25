"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { MessageCircle, Plus } from "lucide-react";
import type { z } from "zod";
import { inputClass, primaryButton, secondaryButton, selectClass } from "@/components/feature/settings/Field.tsx";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { Filters } from "@/components/ui/Filters.tsx";
import { Page, useWide } from "@/components/ui/Page.tsx";
import { api } from "@/lib/api.ts";
import { MONTHS, greetingText, pointsText, useLoyalty } from "@/lib/loyalty.ts";
import { dayText, money, whatsAppUrl } from "@/lib/receipt-text.ts";
import { occasionDays, type LoyaltySettings, type Occasion } from "@/shared/loyalty.ts";
import { todayIn } from "@/shared/stock-rules.ts";
import type { customerSearchResponse } from "@/shared/customer-schemas.ts";
import { hasPermission } from "@/shared/permissions.ts";
import { CustomerForm } from "./AccountForms.tsx";
import { CustomerPage } from "./CustomerPage.tsx";
import { Owing, QuickReceive } from "./Owing.tsx";
import { PagedList, pill } from "./PagedList.tsx";
import { nameOf, owesText, paiseOf } from "./PaymentForm.tsx";

type Found = z.infer<typeof customerSearchResponse>;
type Sort = "name" | "spend" | "visits" | "lastVisit";
type Show = "all" | "owing" | "30" | "60" | "90" | "today" | "week";
const SEARCH_WAIT_MS = 250;
const wrap = "[overflow-wrap:anywhere]";
// Where the list is wide enough, a row is a line of a table.
const COLUMNS = "@xl:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_minmax(0,160px)]";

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
  // Beside the list, a change on the customer's page shows in the list at once; alone, the list is read on the way back.
  const wide = useWide();
  const changed = useCallback(() => {
    if (wide) setStamp((n) => n + 1);
  }, [wide]);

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
      <Page title="Udhaar">
        <QuickReceive onDone={() => {}} />
      </Page>
    );
  }

  const tabButton = (value: typeof tab, label: string) => (
    <button type="button" aria-pressed={tab === value} onClick={() => setTab(value)} className={`${pill} flex-1 sm:flex-none`}>
      {label}
    </button>
  );
  // On a phone an open customer has the page alone.
  const behind = openId !== null ? "max-lg:hidden" : "";
  return (
    <Page
      title={<span className={openId !== null ? "max-lg:sr-only" : ""}>Customers</span>}
      actions={
        hasPermission(me.user, "customers.edit") && (
          <button
            type="button"
            onClick={(event) => {
              event.currentTarget.focus();
              setAdding(true);
            }}
            className={`${primaryButton} ${openId !== null ? "max-lg:hidden" : ""}`}
          >
            <Plus size={18} aria-hidden />
            Add customer
          </button>
        )
      }
      detail={openId !== null && <CustomerPage key={openId} id={openId} onBack={() => router.push("/customers", { scroll: false })} onOpen={open} onChanged={changed} />}
    >
      {/* Kept while a customer is open, so the search and the place in the list are still there on the way back. */}
      <div data-list className={`min-w-0 space-y-3 ${behind}`}>
        <div className="flex gap-2">
          {tabButton("customers", "Customers")}
          {tabButton("udhaar", "Udhaar")}
        </div>
        {tab === "customers" ? (
          <Directory stamp={stamp} openId={openId} onOpen={open} />
        ) : (
          <>
            {receives && <QuickReceive onDone={() => setStamp((n) => n + 1)} />}
            <Owing stamp={stamp} openId={openId} onOpen={open} />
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
    </Page>
  );
}

// The birthday or anniversary that comes first from today, a birthday before an anniversary of the same day.
// The occasion whose offer is due today goes before either.
function nextOccasion(dates: { birthday: string | null; anniversary: string | null; offer: Occasion | null }, today: string) {
  for (const day of occasionDays(today, 7)) {
    const occasion: Occasion | null = dates.offer ?? (dates.birthday === day ? "birthday" : dates.anniversary === day ? "anniversary" : null);
    if (occasion) return { occasion, today: occasionDays(today, 1).includes(day), day: `${Number(day.slice(3))} ${MONTHS[Number(day.slice(0, 2)) - 1]!.slice(0, 3)}` };
  }
  return null;
}

function Directory({ stamp, openId, onOpen }: { stamp: number; openId: string | null; onOpen: (id: string) => void }) {
  // A row says `loyalty` only while the shop's is on: then, and only then, the rates are read and the occasions offered.
  const [rewarding, setRewarding] = useState(false);
  const rates = useLoyalty(rewarding);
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
  const occasions = show === "today" || show === "week";
  const body = { ...(search && { search }), sort, ...(show === "owing" ? { owing: true } : occasions ? { occasion: show } : show !== "all" && { lapsed: Number(show) }) };

  return (
    <div className="min-w-0 space-y-3">
      <Filters
        id="customer"
        search={
          <>
            <label htmlFor="customer-search" className="sr-only">
              Search by name or phone
            </label>
            <input id="customer-search" type="search" value={typed} onChange={(event) => setTyped(event.target.value)} maxLength={120} placeholder="Name or phone" autoComplete="off" className={`${inputClass} w-full !rounded-full`} />
          </>
        }
        quick={
          <>
            <div className="flex-1 basis-36 sm:w-44 sm:flex-none">
              <label htmlFor="customer-sort" className="sr-only">
                Sort by
              </label>
              <select id="customer-sort" value={sort} onChange={(event) => setSort(event.target.value as Sort)} className={`${selectClass} !rounded-full`}>
                <option value="name">Name (A–Z)</option>
                <option value="spend">Spent most</option>
                <option value="visits">Most visits</option>
                <option value="lastVisit">Last visit</option>
              </select>
            </div>
            {/* The occasions have long names: a row of its own on a phone. */}
            <div className={`flex-1 basis-36 sm:flex-none ${rates ? "basis-full sm:w-72 sm:basis-auto" : "sm:w-60"}`}>
              <label htmlFor="customer-show" className="sr-only">
                Show
              </label>
              <select id="customer-show" value={show} onChange={(event) => setShow(event.target.value as Show)} className={`${selectClass} !rounded-full`}>
                <option value="all">Everyone</option>
                <option value="owing">Owing money</option>
                <option value="30">Not seen for 30 days</option>
                <option value="60">Not seen for 60 days</option>
                <option value="90">Not seen for 90 days</option>
                {rates && (
                  <>
                    <option value="today">Birthday or anniversary today</option>
                    <option value="week">Birthday or anniversary, next 7 days</option>
                  </>
                )}
              </select>
            </div>
          </>
        }
        chosen={show === "all" ? 0 : 1}
        onClear={() => setShow("all")}
      />
      <PagedList<Found["items"][number], Found>
        query={JSON.stringify(body)}
        stamp={stamp}
        load={async (offset) => {
          const page = await api<Found>("POST", "/customers/search", { ...body, offset });
          if (page.items.some((c) => c.loyalty)) setRewarding(true);
          return page;
        }}
        noun={["customer", "customers"]}
        empty={search || show !== "all" ? "No customers match" : "No customers yet"}
        row={(c) => {
          const next = occasions && rates && c.loyalty ? nextOccasion(c.loyalty, todayIn(me.shop.timezone)) : null;
          const balance = paiseOf(c.balance);
          const line = (
            <button
              type="button"
              id={`c-${c.id}`}
              aria-current={openId === c.id ? "true" : undefined}
              onClick={() => onOpen(c.id)}
              className={`grid min-h-11 w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 rounded-[14px] px-3 py-3 text-left hover:bg-ink/5 aria-[current]:bg-tint ${COLUMNS}`}
            >
              <span className={`min-w-0 font-semibold text-ink ${wrap}`}>{nameOf(c)}</span>
              <span className="min-w-0 text-right @xl:col-start-3 @xl:row-start-1">
                {balance !== 0n && <span className={`num inline-block rounded-full font-bold ${wrap} ${balance > 0n ? "bg-warn-bg px-2.5 py-0.5 text-warn" : "text-ink"}`}>{owesText(balance, currency)}</span>}
              </span>
              <span className={`col-span-2 min-w-0 text-sm text-ink-muted @xl:col-span-1 @xl:col-start-2 @xl:row-start-1 ${wrap}`}>
                {[c.name && c.phone, `Spent ${money(c.spend, currency)}`, c.visits === 1 ? "1 visit" : `${c.visits} visits`, c.lastVisit && `Last ${dayText(c.lastVisit)}`].filter(Boolean).join(" · ")}
              </span>
            </button>
          );
          if (!next || !rates || !c.loyalty) return line;
          const greeting = greetingText({ name: c.name, shop: me.shop.name, currency, ...next, points: c.loyalty.points, offer: c.loyalty.offer !== null, rates });
          return (
            <>
              {line}
              <div className="flex flex-wrap items-center justify-between gap-2 px-3 pb-3">
                <p className={`font-medium text-ink ${wrap}`}>{`${next.occasion === "birthday" ? "Birthday" : "Anniversary"} ${next.today ? "today" : `on ${next.day}`} · ${pointsText(c.loyalty.points)}`}</p>
                <a href={whatsAppUrl(c.phone, greeting)} target="_blank" rel="noopener noreferrer" className={secondaryButton}>
                  <MessageCircle size={18} aria-hidden />
                  WhatsApp greeting
                </a>
              </div>
            </>
          );
        }}
      />
    </div>
  );
}
