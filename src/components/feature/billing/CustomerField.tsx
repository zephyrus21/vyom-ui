"use client";

import { useEffect, useEffectEvent, useState, type ReactNode } from "react";
import { FieldNotes, TextField, inputClass, labelClass, secondaryButton, selectClass } from "@/components/feature/settings/Field.tsx";
import { api } from "@/lib/api.ts";
import type { CartCustomer } from "@/lib/cart.ts";
import { money, phoneOf } from "@/lib/payment.ts";
import type { BillKind } from "@/shared/bill-math.ts";
import { parseMoney } from "@/shared/decimal.ts";
import { GST_STATES, stateText } from "@/shared/gst-states.ts";
import type { Occasion } from "@/shared/loyalty.ts";

export type Customer = NonNullable<CartCustomer>;
// What the shop's record of a phone number says. Paise; a balance below zero is the customer's money the shop holds.
// `loyalty`: left out while the shop's loyalty is off.
export type Account = { balance: bigint; limitLeft: bigint | null; loyalty?: { points: number; offer: Occasion | null } };

type Answer = { name: string; balance: string; limitLeft: string | null; loyalty?: Account["loyalty"] };

const BLANK: Customer = { phone: "", name: "", gstin: "", placeOfSupply: "", address: "" };
const signed = (text: string) => (text.startsWith("-") ? -parseMoney(text.slice(1)) : parseMoney(text));
const wrap = "[overflow-wrap:anywhere]";

// Phone first, then name; on an invoice and a bill of supply also GSTIN and address, on an invoice the place of supply. What is typed here belongs to the
// bill, so it is still there when the payment dialog is opened again.
export function CustomerField({
  value,
  onChange,
  onAccount,
  account,
  kind,
  stateCode,
  currency,
  offersUdhaar,
  required,
  again,
  fixed = false,
  startOpen = false,
  rewards,
}: {
  // Points and offer, under what the account says.
  rewards?: ReactNode;
  // An exchange of an account's bill: the new bill is that customer's.
  fixed?: boolean;
  // Opened at once, as when the payment step is started to name the customer.
  startOpen?: boolean;
  value: CartCustomer;
  onChange: (change: (customer: Customer) => Customer) => void;
  onAccount: (account: Account | null) => void;
  account: Account | null;
  kind: BillKind;
  stateCode: string;
  currency: string;
  offersUdhaar: boolean;
  // Fields a refusal asked for.
  required: string[];
  // Raised to read the account again.
  again: number;
}) {
  const customer = value ?? BLANK;
  const [open, setOpen] = useState(value !== null || startOpen);
  // The answer to the last read, and which read it answered.
  const [looked, setLooked] = useState<{ ask: string; status: "found" | "new" | "failed" } | null>(null);
  const [retry, setRetry] = useState(0);
  const phone = phoneOf(customer.phone);
  const ask = `${phone} ${again} ${retry}`;
  const looking = phone === null ? null : looked?.ask === ask ? looked.status : "busy";

  const found = useEffectEvent((answer: Answer) => {
    onAccount({ balance: signed(answer.balance), limitLeft: answer.limitLeft === null ? null : parseMoney(answer.limitLeft), loyalty: answer.loyalty });
    // The stored name stays, whatever was typed.
    if (answer.name) onChange((c) => ({ ...c, name: answer.name, known: true }));
  });
  const reset = useEffectEvent(() => onAccount(null));
  // The cleanup makes an answer for an older number, or an older read, count for nothing.
  useEffect(() => {
    reset();
    if (phone === null) return;
    let stale = false;
    api<{ customer: Answer | null }>("POST", "/customers/lookup", { phone }).then(
      (answer) => {
        if (stale) return;
        setLooked({ ask, status: answer.customer ? "found" : "new" });
        if (answer.customer) found(answer.customer);
      },
      () => !stale && setLooked({ ask, status: "failed" }),
    );
    return () => {
      stale = true;
    };
  }, [phone, ask]);

  if (!open && required.length === 0) {
    return (
      <button type="button" onClick={() => setOpen(true)} className={`${secondaryButton} w-full`}>
        {offersUdhaar ? "Add customer or udhaar" : "Add customer"}
      </button>
    );
  }

  const set = (patch: Partial<Customer>) => onChange((c) => ({ ...c, ...patch }));
  const gst = kind === "gst";
  const place = customer.placeOfSupply || (customer.gstin.trim().length === 15 ? customer.gstin.slice(0, 2) : "") || stateCode;
  // A customer with a GSTIN is named on the bill with their address.
  const registered = kind !== "normal" && customer.gstin.trim() !== "";
  const needed = (key: "name" | "address") => ((registered || required.includes(key)) && customer[key].trim() === "" ? "Needed for this bill." : null);

  return (
    <fieldset className="min-w-0 space-y-3">
      <legend className="text-[15px] font-semibold text-ink">Customer</legend>
      <TextField
        id="pay-phone"
        label="Phone number"
        inputMode="tel"
        autoComplete="off"
        autoFocus={value === null}
        readOnly={fixed}
        value={customer.phone}
        // The name found for one number does not belong to another.
        onChange={(text) => onChange((c) => ({ ...c, phone: text, ...(c.known && phoneOf(text) !== phoneOf(c.phone) && { name: "", known: false }) }))}
        error={customer.phone.trim() !== "" && phone === null && customer.phone.replace(/\D/g, "").length >= 10 ? "Enter a 10-digit phone number." : null}
      />
      <div role="status" className={`text-[14px] font-medium text-ink empty:hidden ${wrap}`}>
        {looking === "busy" && <p>Looking…</p>}
        {looking === "new" && <p>A new customer.</p>}
        {looking === "failed" && (
          <p>
            {"Couldn't look up this number. "}
            <button type="button" onClick={() => setRetry((n) => n + 1)} className="min-h-11 text-link">
              Look again
            </button>
          </p>
        )}
        {account !== null && (
          <>
            <p>{account.balance > 0n ? `Owes ${money(account.balance, currency)} now` : account.balance < 0n ? `Credit ${money(-account.balance, currency)}` : "Owes nothing now"}</p>
            {account.limitLeft !== null && <p>{`Limit left: ${money(account.limitLeft, currency)}`}</p>}
          </>
        )}
      </div>
      {rewards}
      {customer.known ? (
        <p className={`text-[15px] font-semibold text-ink ${wrap}`}>{customer.name}</p>
      ) : (
        <TextField id="pay-name" label="Customer name" autoComplete="off" maxLength={80} value={customer.name} onChange={(name) => set({ name })} error={needed("name")} />
      )}
      {kind !== "normal" && (
        <TextField
          id="pay-gstin"
          label="Customer GSTIN"
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          maxLength={15}
          value={customer.gstin}
          // The place of supply follows the GSTIN until it is chosen.
          onChange={(text) => set({ gstin: text.toUpperCase(), placeOfSupply: "" })}
        />
      )}
      {gst && (
        <div className="min-w-0">
          <label htmlFor="pay-place" className={labelClass}>
            Place of supply
          </label>
          <select id="pay-place" value={place} onChange={(event) => set({ placeOfSupply: event.target.value })} className={selectClass}>
            {!GST_STATES.some(([code]) => code === place) && <option value={place}>{stateText(place) || "Choose a state"}</option>}
            {GST_STATES.map(([code]) => (
              <option key={code} value={code}>
                {stateText(code)}
              </option>
            ))}
          </select>
        </div>
      )}
      {kind !== "normal" && (
        <div className="min-w-0">
          <label htmlFor="pay-address" className={labelClass}>
            Address
          </label>
          <input id="pay-address" autoComplete="off" maxLength={300} value={customer.address} onChange={(event) => set({ address: event.target.value })} aria-invalid={needed("address") ? true : undefined} className={`${inputClass} w-full`} />
          <FieldNotes id="pay-address" error={needed("address")} />
        </div>
      )}
    </fieldset>
  );
}
