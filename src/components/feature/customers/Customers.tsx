"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { MessageCircle, Search, UserPlus } from "lucide-react";
import type { z } from "zod";
import { primaryButton, secondaryButton } from "@/components/feature/settings/Field.tsx";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { Page, useWide } from "@/components/ui/Page.tsx";
import { rowButton } from "@/components/ui/Row.tsx";
import { chip } from "@/components/ui/Tabs.tsx";
import { api } from "@/lib/api.ts";
import { MONTHS, greetingText, pointsText, useLoyalty } from "@/lib/loyalty.ts";
import { whatsAppUrl } from "@/lib/receipt-text.ts";
import { shortDate } from "@/lib/short-date.ts";
import { occasionDays, type LoyaltySettings, type Occasion } from "@/shared/loyalty.ts";
import { todayIn } from "@/shared/stock-rules.ts";
import type { customerSearchResponse } from "@/shared/customer-schemas.ts";
import { hasPermission } from "@/shared/permissions.ts";
import { CustomerForm } from "./AccountForms.tsx";
import { CustomerPage } from "./CustomerPage.tsx";
import { Avatar } from "./Avatar.tsx";
import { Owed, Owing, QuickReceive, useOwed } from "./Owing.tsx";
import { PagedList, SortBy } from "./PagedList.tsx";
import { nameOf, owesText, paiseOf } from "./PaymentForm.tsx";

type Found = z.infer<typeof customerSearchResponse>;
type Sort = "name" | "spend" | "visits" | "lastVisit";
type View = "all" | "owing" | "away" | "occasion";
const SORTS = [["name", "Name (A–Z)"], ["spend", "Spent most"], ["visits", "Most visits"], ["lastVisit", "Last visit"]] as const;
const SEARCH_WAIT_MS = 250;
const wrap = "[overflow-wrap:anywhere]";
// One menu entry, two tabs: Customers and Udhaar (who owes). A customer is opened by id, in the address bar.
export function Customers() {
  const { me } = useSession();
  const views = hasPermission(me.user, "customers.view");
  const receives = hasPermission(me.user, "credit.receive");
  const router = useRouter();
  const params = useSearchParams();
  const linked = params.get("id");
  // Only an id is ever put in a path.
  const openId = views && linked !== null && /^[0-9a-f-]{36}$/i.test(linked) ? linked : null;
  const [stamp, setStamp] = useState(0);
  const owed = useOwed(stamp, views);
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
      <Page>
        <QuickReceive onDone={() => {}} />
      </Page>
    );
  }

  // On a phone an open customer has the page alone.
  const behind = openId !== null ? "max-lg:hidden" : "";
  return (
    <Page
      main={
        hasPermission(me.user, "customers.edit") && (
          <button
            type="button"
            onClick={(event) => {
              event.currentTarget.focus();
              setAdding(true);
            }}
            className={`${primaryButton} ${openId !== null ? "max-lg:hidden" : ""}`}
          >
            <UserPlus size={20} aria-hidden />
            Add customer
          </button>
        )
      }
      detail={openId !== null && <CustomerPage key={openId} id={openId} onBack={() => router.push("/customers", { scroll: false })} onOpen={open} onChanged={changed} />}
    >
      {/* Kept while a customer is open, so the search and the place in the list are still there on the way back. */}
      <div data-list className={`min-w-0 space-y-[11px] ${behind}`}>
        {owed && <Owed page={owed} />}
        <Directory stamp={stamp} owing={owed?.total ?? null} first={params.get("tab") === "udhaar" ? "owing" : "all"} openId={openId} onOpen={open}>
          <div className="space-y-[11px]">
            {receives && <QuickReceive onDone={() => setStamp((n) => n + 1)} />}
            <Owing stamp={stamp} openId={openId} onOpen={open} />
          </div>
        </Directory>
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

const SHOWN: [View, string][] = [["all", "Everyone"], ["owing", "Owing"], ["away", "Not seen lately"]];

// The list: everyone, who owes, who was not seen lately, or whose day it is; and among them who is searched for.
function Directory({ stamp, owing, first, openId, onOpen, children }: { stamp: number; owing: number | null; first: View; openId: string | null; onOpen: (id: string) => void; children: ReactNode }) {
  // A row says `loyalty` only while the shop's is on: then, and only then, the rates are read and the occasions offered.
  const [rewarding, setRewarding] = useState(false);
  const rates = useLoyalty(rewarding);
  const { me } = useSession();
  const { currency } = me.shop;
  const today = todayIn(me.shop.timezone);
  const [typed, setTyped] = useState("");
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<Sort>("name");
  const [view, setView] = useState<View>(first);
  const [days, setDays] = useState<"30" | "60" | "90">("30");
  const [occasion, setOccasion] = useState<"today" | "week">("week");
  useEffect(() => {
    const timer = setTimeout(() => setSearch(typed.trim()), SEARCH_WAIT_MS);
    return () => clearTimeout(timer);
  }, [typed]);
  const occasions = view === "occasion";
  const body = { ...(search && { search }), sort, ...(view === "owing" ? { owing: true } : occasions ? { occasion } : view === "away" && { lapsed: Number(days) }) };
  const chips = rates ? [...SHOWN, ["occasion", "Birthdays"] as [View, string]] : SHOWN;

  return (
    <div className="min-w-0 space-y-[11px]">
      <div className="flex flex-col gap-[11px] lg:flex-row-reverse lg:items-center lg:justify-between">
        <div className="relative min-w-0 lg:w-56 lg:shrink">
          <Search size={20} aria-hidden className="pointer-events-none absolute top-[15px] left-4 text-ink-muted lg:top-[12px]" />
          <label htmlFor="customer-search" className="sr-only">
            Search by name or phone
          </label>
          <input id="customer-search" type="search" value={typed} onChange={(event) => setTyped(event.target.value)} maxLength={120} placeholder="Name or phone" autoComplete="off" className="h-[50px] bg-panel! pl-[46px] ring-1 ring-line lg:h-11" />
        </div>
        <div role="group" aria-label="Show" className="-mx-3 flex min-w-0 gap-2 overflow-x-auto px-3 [scrollbar-width:none] lg:mx-0 lg:px-0">
          {chips.map(([key, text]) => (
            <button key={key} type="button" aria-pressed={view === key} onClick={() => setView(key)} className={chip}>
              {text}
              {key === "owing" && owing !== null && owing > 0 ? ` ${owing}` : ""}
            </button>
          ))}
        </div>
      </div>
      {view === "away" && <SortBy label="Not seen for" options={[["30", "Not seen for 30 days"], ["60", "Not seen for 60 days"], ["90", "Not seen for 90 days"]]} value={days} onPick={setDays} />}
      {occasions && <SortBy label="When" options={[["week", "Birthday or anniversary, next 7 days"], ["today", "Birthday or anniversary today"]]} value={occasion} onPick={setOccasion} />}
      {view === "owing" && !search ? children : (
      <PagedList<Found["items"][number], Found>
        query={JSON.stringify(body)}
        stamp={stamp}
        load={async (offset) => {
          const page = await api<Found>("POST", "/customers/search", { ...body, offset });
          if (page.items.some((c) => c.loyalty)) setRewarding(true);
          return page;
        }}
        noun={["customer", "customers"]}
        sort={<SortBy options={SORTS} value={sort} onPick={setSort} />}
        empty={search || view !== "all" ? "No customers match" : "No customers yet"}
        row={(c) => {
          const next = occasions && rates && c.loyalty ? nextOccasion(c.loyalty, today) : null;
          const balance = paiseOf(c.balance);
          const line = (
            <button
              type="button"
              id={`c-${c.id}`}
              aria-current={openId === c.id ? "true" : undefined}
              onClick={() => onOpen(c.id)}
              className={rowButton}
            >
              <Avatar id={c.id} name={c.name} />
              <span className={`min-w-0 flex-1 ${wrap}`}>
                <span className="block text-[17px] leading-tight font-semibold text-ink">{nameOf(c)}</span>
                <span className="block text-sm text-ink-muted">
                  {c.visits === 0 ? "No bills yet" : `${c.visits === 1 ? "1 bill" : `${c.visits} bills`}${c.lastVisit ? `, last ${shortDate(c.lastVisit, today)}` : ""}`}
                </span>
              </span>
              <span className={`max-w-[45%] shrink-0 text-right ${wrap}`}>
                {balance > 0n ? (
                  <span className="num inline-block rounded-tag bg-warn-bg px-2 py-0.5 text-[13px] font-bold text-warn">{owesText(balance, currency)}</span>
                ) : (
                  <span className={balance === 0n ? "text-sm text-ink-muted" : "num text-sm font-semibold text-ink"}>{owesText(balance, currency)}</span>
                )}
              </span>
            </button>
          );
          if (!next || !rates || !c.loyalty) return line;
          const greeting = greetingText({ name: c.name, shop: me.shop.name, currency, ...next, points: c.loyalty.points, offer: c.loyalty.offer !== null, rates });
          return (
            <>
              {line}
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 sm:px-3">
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
      )}
    </div>
  );
}
