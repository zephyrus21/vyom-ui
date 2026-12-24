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
import { PagedList } from "./PagedList.tsx";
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
    <section aria-labelledby="quick-title" className="space-y-3 rounded-[20px] border border-line bg-panel p-4 shadow-card">
      <h2 id="quick-title" ref={heading} tabIndex={-1} className="text-lg font-extrabold text-ink focus:outline-none">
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
            <p className={`text-[16px] font-extrabold text-ink ${wrap}`}>{found.name || looked!.phone}</p>
            <p className={`num text-[18px] font-extrabold text-ink ${wrap}`}>{owesText(paiseOf(found.balance), currency)}</p>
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
export function Owing({ stamp, onOpen }: { stamp: number; onOpen: (id: string) => void }) {
  const { me } = useSession();
  const currency = me.shop.currency;
  const [sort, setSort] = useState<"amount" | "age">("amount");
  const link = `${secondaryButton} min-w-0 flex-1 sm:flex-none`;
  return (
    <div className="min-w-0 space-y-3">
      <div role="group" aria-label="Sort by" className="flex flex-wrap gap-2">
        {(["amount", "age"] as const).map((value) => (
          <button key={value} type="button" aria-pressed={sort === value} onClick={() => setSort(value)} className={sort === value ? primaryButton : secondaryButton}>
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
          <p className={`rounded-2xl border border-line bg-warn-bg px-4 py-3 ${wrap}`}>
            <span className="block text-[13px] font-semibold text-warn">Total owed</span>
            <span className="num block text-2xl font-extrabold text-ink">{money(page.owed, currency)}</span>
          </p>
        )}
        row={(o) => (
          <div className="space-y-2 py-3">
            <button type="button" id={`o-${o.id}`} onClick={() => onOpen(o.id)} className="flex min-h-11 w-full flex-wrap items-center justify-between gap-x-3 text-left">
              <span className={`min-w-0 text-[15px] font-extrabold text-ink ${wrap}`}>{nameOf(o)}</span>
              <span className="num text-[16px] font-extrabold text-ink">{money(o.balance, currency)}</span>
            </button>
            <p className="text-[13px] text-ink-muted">{`${o.phone} · ${o.days === 0 ? "Oldest debt is from today" : `Oldest debt is ${o.days} ${o.days === 1 ? "day" : "days"} old`}`}</p>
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
