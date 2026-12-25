"use client";

import { useRef, useState } from "react";
import { Loader2, MessageCircle, Phone } from "lucide-react";
import type { z } from "zod";
import { TextField, primaryButton, secondaryButton } from "@/components/feature/settings/Field.tsx";
import { useFocusAfterDialog } from "@/components/feature/settings/focus.ts";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { api, messageOf } from "@/lib/api.ts";
import { phoneOf } from "@/lib/payment.ts";
import { money, reminderText, whatsAppUrl } from "@/lib/receipt-text.ts";
import type { customerLookupResponse, owingResponse } from "@/shared/customer-schemas.ts";
import { RetryNotice } from "@/components/feature/stock/RetryNotice.tsx";
import { PagedList, pill } from "./PagedList.tsx";
import { PaymentForm, nameOf, owesText, paiseOf, type Person } from "./PaymentForm.tsx";

type Found = z.infer<typeof customerLookupResponse>["customer"];
type Page = z.infer<typeof owingResponse>;
const wrap = "[overflow-wrap:anywhere]";

// The quick way to take a payment: a phone number finds one customer. It never goes into the address bar.
export function QuickReceive({ onDone }: { onDone: () => void }) {
  const { me } = useSession();
  const currency = me.shop.currency;
  const [typed, setTyped] = useState("");
  const [looked, setLooked] = useState<{ phone: string; found: Found } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // The person the payment dialog is for, kept here so that a lookup which fails behind it can't take the dialog away.
  const [paying, setPaying] = useState<Person | null>(null);
  const generation = useRef(0);
  const lastPhone = useRef("");
  // The button that opened the payment goes when nothing is owed any more.
  const heading = useRef<HTMLHeadingElement>(null);
  useFocusAfterDialog(paying !== null, heading);

  const find = (phone: string) => {
    const id = ++generation.current;
    lastPhone.current = phone;
    setBusy(true);
    setError(null);
    api<{ customer: Found }>("POST", "/customers/lookup", { phone }).then(
      ({ customer }) => {
        if (id !== generation.current) return;
        setLooked({ phone, found: customer });
        if (customer) setPaying((person) => person && { ...customer, phone });
        setBusy(false);
      },
      (failed: unknown) => {
        if (id !== generation.current) return;
        // What was read before is no longer known: it goes, and Try again reads again.
        setLooked(null);
        setError(messageOf(failed));
        setBusy(false);
      },
    );
  };
  const found = looked?.found ?? null;

  return (
    <section aria-labelledby="quick-title" className="max-w-[560px] space-y-3 rounded-[22px] bg-surface p-5">
      <h2 id="quick-title" ref={heading} tabIndex={-1} className="text-xl font-semibold text-ink focus:outline-none">
        Receive a payment
      </h2>
      <form
        noValidate
        className="flex flex-wrap items-end gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          const phone = phoneOf(typed);
          if (phone === null) return setProblem("Enter a 10-digit phone number.");
          find(phone);
        }}
      >
        <div className="min-w-0 flex-1 basis-52">
          <TextField
            id="quick-phone"
            label="Phone number"
            inputMode="tel"
            autoComplete="off"
            value={typed}
            onChange={(text) => {
              setTyped(text);
              setProblem(null);
              setError(null);
              // What was found belongs to the old number, and an answer on its way is no longer wanted.
              generation.current++;
              setLooked(null);
              setBusy(false);
            }}
            error={problem}
          />
        </div>
        <button type="submit" aria-disabled={busy} className={`${primaryButton} aria-disabled:opacity-60`}>
          {busy && <Loader2 size={16} className="animate-spin" aria-hidden />}
          Find
        </button>
      </form>
      {error !== null && <RetryNotice message={error} onRetry={() => find(lastPhone.current)} />}
      <div role="status" className="space-y-2 empty:hidden">
        {looked !== null && found === null && <p className="text-[15px] font-semibold text-ink">No customer has this number.</p>}
        {found !== null && (
          <>
            <p className={`font-semibold text-ink ${wrap}`}>{found.name || looked!.phone}</p>
            <p className={`num w-fit rounded-2xl text-2xl font-bold ${wrap} ${paiseOf(found.balance) > 0n ? "bg-warn-bg px-3 py-1 text-warn" : "text-ink"}`}>{owesText(paiseOf(found.balance), currency)}</p>
          </>
        )}
      </div>
      {found !== null && paiseOf(found.balance) > 0n && (
        <button
          type="button"
          onClick={(event) => {
            event.currentTarget.focus();
            setPaying({ ...found, phone: looked!.phone });
          }}
          className={primaryButton}
        >
          Receive udhaar
        </button>
      )}
      {paying !== null && (
        <PaymentForm
          person={paying}
          onClose={() => setPaying(null)}
          onDone={() => {
            find(paying.phone);
            onDone();
          }}
        />
      )}
    </section>
  );
}

// Who owes: the total, sorted by amount or by the age of the oldest debt, with a call and a reminder to send.
export function Owing({ stamp, openId = null, onOpen }: { stamp: number; openId?: string | null; onOpen: (id: string) => void }) {
  const { me } = useSession();
  const currency = me.shop.currency;
  const [sort, setSort] = useState<"amount" | "age">("amount");
  const link = `${secondaryButton} min-w-0 flex-1 sm:flex-none`;
  return (
    <div className="min-w-0 space-y-3">
      <div role="group" aria-label="Sort by" className="flex flex-wrap gap-2">
        {(["amount", "age"] as const).map((value) => (
          <button key={value} type="button" aria-pressed={sort === value} onClick={() => setSort(value)} className={pill}>
            {value === "amount" ? "Largest first" : "Oldest first"}
          </button>
        ))}
      </div>
      <PagedList<Page["items"][number], Page>
        query={sort}
        stamp={stamp}
        load={(offset) => api("GET", `/customers/owing?sort=${sort}&offset=${offset}`)}
        noun={["customer owes", "customers owe"]}
        empty="Nobody owes anything."
        summary={(page) => (
          <p className={`w-fit max-w-full rounded-[22px] bg-warn-bg px-5 py-3 ${wrap}`}>
            <span className="block font-medium text-warn">Total owed</span>
            <span className="num block text-[clamp(36px,11vw,60px)] leading-none font-bold text-warn">{money(page.owed, currency)}</span>
          </p>
        )}
        row={(o) => (
          <div className="space-y-2 rounded-[14px] px-3 py-3 has-[[aria-current]]:bg-tint @2xl:flex @2xl:items-center @2xl:gap-4 @2xl:space-y-0">
            <div className="min-w-0 flex-1">
              <button type="button" id={`o-${o.id}`} aria-current={openId === o.id ? "true" : undefined} onClick={() => onOpen(o.id)} className="flex min-h-11 w-full flex-wrap items-center justify-between gap-x-3 text-left">
                <span className={`min-w-0 font-semibold text-ink ${wrap}`}>{nameOf(o)}</span>
                <span className="num rounded-full bg-warn-bg px-2.5 py-0.5 font-bold text-warn">{owesText(paiseOf(o.balance), currency)}</span>
              </button>
              <p className="text-sm text-ink-muted">{`${o.phone} · ${o.days === 0 ? "Oldest debt is from today" : `Oldest debt is ${o.days} ${o.days === 1 ? "day" : "days"} old`}`}</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <a href={`tel:${o.phone}`} className={link}>
                <Phone size={18} aria-hidden />
                Call
              </a>
              <a href={whatsAppUrl(o.phone, reminderText(o, me.shop))} target="_blank" rel="noopener noreferrer" className={link}>
                <MessageCircle size={18} aria-hidden />
                Remind on WhatsApp
              </a>
            </div>
          </div>
        )}
      />
    </div>
  );
}
