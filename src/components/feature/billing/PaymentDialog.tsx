"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { TextField, primaryButton, secondaryButton } from "@/components/feature/settings/Field.tsx";
import { FrozenLine } from "@/components/feature/stock/FrozenLine.tsx";
import { useScanKeys } from "@/components/feature/stock/scanKeys.ts";
import { Modal } from "@/components/ui/Modal.tsx";
import { ApiError, api, messageOf } from "@/lib/api.ts";
import { EMPTY_CART, billKindOf, cartTotals, lineName, priceProblem, qtyProblem, type BillSettings, type Cart, type Unit } from "@/lib/cart.ts";
import { changeBill, syncBill, useBills, type Where } from "@/lib/held-bills.ts";
import {
  LOST_BILL,
  METHOD_NAME,
  addMethod,
  amountText,
  amountsOf,
  billBodyOf,
  billKey,
  chooseMethod,
  clearAmounts,
  lastMethod,
  money,
  phoneOf,
  readAmount,
  removeMethod,
  sendBill,
  ELSEWHERE,
  setSend,
  startPay,
  typeAmount,
  useSend,
  type Method,
  type Pay,
} from "@/lib/payment.ts";
import { billBody } from "@/shared/billing-schemas.ts";
import { formatMoney, parseMoney } from "@/shared/decimal.ts";
import { hasPermission } from "@/shared/permissions.ts";
import { hsnBody } from "@/shared/product-schemas.ts";
import { gstin } from "@/shared/schemas.ts";
import { CustomerField, type Account, type Customer } from "./CustomerField.tsx";

export type PayProps = {
  cart: Cart;
  settings: BillSettings;
  units: Unit[];
  where: Where;
  // Says that the discounts came off, when they did.
  takenOff: string | null;
  // Reads the settings and the bill's lines again, and says what changed.
  refresh: () => Promise<string[]>;
  onClose: () => void;
};

type Missing = { id: string; name: string };
type Refusal = { message: string; points: string[]; gone: string[]; hsn: Missing[]; required: string[] };
const NOTHING: Refusal = { message: "", points: [], gone: [], hsn: [], required: [] };
// The server forgets a request key after 7 days; after that a repeat would make a second bill.
const TOO_OLD_MS = 6 * 24 * 60 * 60 * 1000;
const CLOSE_WARNING = "The bill may have been saved. Check Bills before you take this money again. It stays here, to try again.";
const box = "rounded-xl border border-danger bg-danger-bg px-3 py-2 text-[14px] font-semibold text-ink [overflow-wrap:anywhere]";

export function PaymentDialog({ cart, settings, units, where, takenOff, refresh, onClose }: PayProps) {
  const { me, refresh: refreshSession } = useSession();
  const currency = me.shop.currency;
  const key = billKey(where);
  const sending = useSend((s) => s.byKey[key]);
  const pending = cart.pending;
  const busy = sending?.sending === true;

  const [pay, setPay] = useState<Pay>(() => startPay(lastMethod()));
  const [account, setAccount] = useState<Account | null>(null);
  const [again, setAgain] = useState(0);
  const [refusal, setRefusal] = useState<Refusal>(NOTHING);
  const [problem, setProblem] = useState<string | null>(null);
  const [changes, setChanges] = useState<string[]>([]);
  // The new prices are being read, or could not be.
  const [reading, setReading] = useState<"busy" | "failed" | null>(null);
  const [codes, setCodes] = useState<Record<string, string>>({});
  const [savingCodes, setSavingCodes] = useState(false);
  const [lostAsk, setLostAsk] = useState(false);
  const [removeAsk, setRemoveAsk] = useState(false);
  const [openedAt] = useState(() => Date.now());
  const outside = useBills((s) => s.outside[key] ?? 0);
  const [openedOutside] = useState(outside);
  const moved = outside > openedOutside;
  const saveRef = useRef<HTMLButtonElement>(null);
  const formRef = useRef<HTMLFormElement>(null);

  const total = cartTotals(cart, settings).total;
  const [seen, setSeen] = useState<{ total: bigint; was: bigint | null }>({ total, was: null });
  // A total other than the one the amounts were chosen for: they are chosen again.
  if (!pending && seen.total !== total) {
    setSeen({ total, was: seen.total });
    setPay(clearAmounts);
  }

  const customer = cart.customer;
  const kind = billKindOf(cart, settings);
  const phone = customer ? phoneOf(customer.phone) : null;
  const named = phone !== null && customer!.name.trim() !== "";
  const held = account && account.balance < 0n ? -account.balance : 0n;
  const caps = { credit: held };
  const now = amountsOf(pay, total, caps);
  const { amounts, missing, over } = now;
  const cash = amounts.cash ?? 0n;
  const udhaar = amounts.udhaar ?? 0n;
  const credit = amounts.credit ?? 0n;
  const received = readAmount(pay.received);
  const letGo = missing > 0n && pay.letGo === missing ? missing : null;
  const mayUdhaar = hasPermission(me.user, "credit.give");
  const mayLetGo = hasPermission(me.user, "bill.discount");
  const text = (paise: bigint) => money(paise, currency);
  const offered: Method[] = ["cash", "upi", "card", ...(mayUdhaar && named ? (["udhaar"] as const) : []), ...(named && held > 0n ? (["credit"] as const) : [])];
  const unchosen = pay.auto === null && pay.methods.every((m) => !(pay.typed[m] ?? "").trim());

  // What may still go on udhaar, the credit used counted; null when there is no limit.
  const room = !account || account.limitLeft === null ? null : account.limitLeft > credit ? account.limitLeft - credit : 0n;
  const overLimit = udhaar > 0n && room !== null && udhaar > room ? `Only ${text(room)} more can go on this customer's udhaar.` : null;

  // Why the bill can't be saved as the form stands, or null.
  const why = (): string | null => {
    if (cart.lines.length === 0) return "Nothing is left on this bill. Close and add an item.";
    const bad = cart.lines.find((l) => qtyProblem(l, units) !== null || priceProblem(l) !== null);
    if (bad) return `Close, and check the quantity and price of ${lineName(bad)}.`;
    if (refusal.gone.length > 0 || reading !== null) return "Check the new prices first.";
    if (customer && customer.phone.trim() !== "" && phone === null) return "Enter a 10-digit phone number, or clear it.";
    if (kind !== "normal" && customer && !gstin.safeParse(customer.gstin).success) return "Enter a 15-character GSTIN, or clear it.";
    if (total > 0n) {
      if (unchosen) return `Choose how ${text(total)} is paid.`;
      const wrong = pay.methods.find((m) => now.problems[m]);
      if (wrong) return `${METHOD_NAME[wrong]}: ${now.problems[wrong]}`;
      if (over > 0n) return `The amounts are ${text(over)} more than the total.`;
      if (missing > 0n && letGo === null) return `${text(missing)} is still to be paid.`;
    }
    if (udhaar > 0n && !named) return "Add the customer's phone number and name for udhaar.";
    if (credit > 0n && !named) return "Add the customer's phone number and name to use their credit.";
    if (credit > 0n && account && credit > held) return `The shop holds only ${text(held)} of this customer's money.`;
    if (overLimit !== null) return overLimit;
    if (cash > 0n) {
      if (received.problem) return `Cash received: ${received.problem}`;
      if (pay.received.trim() !== "" && received.value < cash) return `Cash received is less than the ${text(cash)} to take in cash.`;
    }
    return null;
  };

  const change = (next: (p: Pay) => Pay) => {
    setPay(next);
    setProblem(null);
  };
  const setCustomer = (update: (c: Customer) => Customer) => {
    setProblem(null);
    changeBill(where, (c) => {
      if (c.pending) return c;
      const next = update(c.customer ?? { phone: "", name: "", gstin: "", placeOfSupply: "", address: "" });
      const empty = !next.phone && !next.name && !next.gstin && !next.address && !next.placeOfSupply;
      return { ...c, customer: empty ? null : next };
    });
  };

  const save = () => {
    // The store, not the screen: a second press comes before the screen has changed.
    if (useBills.getState().bills[key]?.pending) return;
    // Storage once more: another tab may have sold or sent this bill since it was drawn.
    if (syncBill(where) || useBills.getState().bills[key] !== cart) return setProblem(null);
    const stop = why();
    if (stop !== null) return setProblem(stop);
    const body = billBody.safeParse(billBodyOf(cart, settings, { amounts, received: pay.received, letGo, note: pay.note, requestKey: crypto.randomUUID() }));
    if (!body.success) return setProblem(body.error.issues[0]!.message);
    setProblem(null);
    setRefusal(NOTHING);
    setChanges([]);
    setSeen({ total, was: null });
    changeBill(where, (c) => ({ ...c, pending: { body: body.data, at: Date.now(), userId: me.user.id, userName: me.user.name } }));
    void sendBill(where, false);
  };

  // The prices, settings and stock as they are now.
  const read = () => {
    setReading("busy");
    refresh().then(
      (said) => {
        setReading(null);
        setChanges(said);
      },
      () => setReading("failed"),
    );
  };

  const onRefused = useEffectEvent((failure: ApiError) => {
    const d = (failure.details ?? {}) as { gone?: number[]; lines?: { line: number; message?: string }[]; products?: Missing[]; required?: string[]; asksPrice?: boolean };
    const name = (i: number) => (cart.lines[i] ? lineName(cart.lines[i]) : `line ${i + 1}`);
    const next: Refusal = { ...NOTHING, message: failure.message };
    if (failure.code === "PRICE_CHANGED") {
      next.gone = (d.gone ?? []).map(name);
      // Lines that are gone come off only when the person agrees.
      if (next.gone.length === 0) read();
    } else if (failure.code === "NOT_ENOUGH_STOCK") {
      next.message = "There isn't enough stock.";
      next.points = (d.lines ?? []).map((l) => `Line ${l.line + 1}, ${name(l.line)}: ${l.message}`);
      read();
    } else if (failure.code === "HSN_MISSING") next.hsn = d.products ?? [];
    else if (failure.code === "CREDIT_LIMIT" || failure.code === "NOT_ENOUGH_CREDIT") setAgain((n) => n + 1);
    else if (failure.code === "VALIDATION") {
      next.required = d.required ?? [];
      if (d.asksPrice !== undefined) read();
    } else if (failure.code === "FORBIDDEN") void refreshSession();
    setRefusal(next);
  });
  const refused = sending?.refused;
  useEffect(() => {
    if (!refused) return;
    setSend(key, null);
    queueMicrotask(() => onRefused(refused));
  }, [refused, key]);

  const saveCodes = async () => {
    if (savingCodes) return;
    const bodies = refusal.hsn.map((p) => ({ product: p, body: hsnBody.safeParse({ hsn: codes[p.id] ?? "" }) }));
    const bad = bodies.find((b) => !b.body.success);
    if (bad) return setProblem(`${bad.product.name}: ${bad.body.error!.issues[0]!.message}`);
    setSavingCodes(true);
    setProblem(null);
    try {
      for (const b of bodies) await api("PATCH", `/products/${b.product.id}/hsn`, b.body.data);
      setRefusal({ ...NOTHING, message: "HSN saved. Press Save bill." });
      read();
    } catch (failure) {
      setProblem(messageOf(failure));
    } finally {
      setSavingCodes(false);
    }
  };

  // Nothing in this dialog takes a scan: its keys are dropped, and Enter never pays.
  useScanKeys({
    held: () => busy || !!pending || !document.activeElement?.matches("input, select, textarea"),
    onScan: () => setProblem("A barcode was scanned and not added. Close the payment to add items."),
    onBroken: setProblem,
    onFieldEnter: (field) => {
      const fields = [...formRef.current!.querySelectorAll<HTMLElement>("input, select")];
      (fields[fields.indexOf(field) + 1] ?? saveRef.current)?.focus();
    },
    ignoreFast: true,
  });

  const close = () => {
    if (busy) return;
    if (pending) return setLostAsk(true);
    onClose();
  };

  if (pending) {
    const body = pending.body;
    const mine = pending.userId === me.user.id;
    const old = openedAt - pending.at > TOO_OLD_MS;
    const canRetry = mine && !pending.stripped && !old;
    const message = sending?.unknown ?? LOST_BILL;
    const cannot = !mine
      ? `${pending.userName} sent this bill and got no answer. ${pending.userName} must sign in and try again, or check Bills.`
      : "This bill got no answer and can't be sent again. Check Bills to see whether it was saved.";
    return (
      <Modal title="Take payment" onClose={close} busy={busy}>
        <div className="space-y-4">
          <dl className="space-y-1 text-[15px] font-semibold text-ink [overflow-wrap:anywhere]">
            <div className="flex flex-wrap justify-between gap-x-3 text-2xl font-extrabold">
              <dt>Total</dt>
              <dd className="num">{text(parseMoney(body.seenTotal))}</dd>
            </div>
            {Object.entries(body.payments).map(([method, amount]) => (
              <div key={method} className="flex flex-wrap justify-between gap-x-3">
                <dt>{METHOD_NAME[method as Method]}</dt>
                <dd className="num">{text(parseMoney(amount))}</dd>
              </div>
            ))}
            {body.customer?.name && <p className="text-ink-muted">{`Customer: ${body.customer.name}`}</p>}
          </dl>
          {moved && (
            <p role="alert" className={box}>
              {ELSEWHERE}
            </p>
          )}
          {busy && (
            <p role="status" className="text-[15px] font-bold text-ink">
              Saving…
            </p>
          )}
          {!busy && useBills.getState().unsaved && <p className={box}>{"This device couldn't keep this bill. Don't close or reload the page."}</p>}
          {!busy && canRetry && (
            <FrozenLine
              frozen={message}
              busy={busy}
              lostAsk={lostAsk}
              close={close}
              keepOpen={() => setLostAsk(false)}
              retry={() => {
                setLostAsk(false);
                void sendBill(where, true);
              }}
              closeAfterLost={onClose}
              closeWarning={CLOSE_WARNING}
            />
          )}
          {!busy && !canRetry && (
            <p role="alert" className={box}>
              {cannot}
            </p>
          )}
          {/* The way out when trying again can't settle it. It takes the bill off; it never pays it anew. */}
          {!busy && (!canRetry || sending?.stuck) && !removeAsk && (
            <button type="button" onClick={() => setRemoveAsk(true)} className={`${secondaryButton} w-full`}>
              Remove this bill
            </button>
          )}
          {!busy && removeAsk && (
            <div className="space-y-2">
              <p role="alert" className={box}>
                Look in Bills first. If the bill is not there, it was not saved and you must make it again.
              </p>
              <div className="flex flex-wrap gap-2.5">
                <button type="button" autoFocus onClick={() => setRemoveAsk(false)} className={`${secondaryButton} flex-1`}>
                  Keep it
                </button>
                <button
                  type="button"
                  onClick={() => {
                    changeBill(where, (c) => (c.pending?.body.requestKey === body.requestKey ? EMPTY_CART : c));
                    setSend(key, null);
                    onClose();
                  }}
                  className={`${primaryButton} flex-1`}
                >
                  Yes, remove it
                </button>
              </div>
            </div>
          )}
          {!busy && !canRetry && (
            <button type="button" onClick={onClose} className={`${secondaryButton} w-full`}>
              Close
            </button>
          )}
        </div>
      </Modal>
    );
  }

  const amountField = (id: string, label: string, value: string, onValue: (v: string) => void, error?: string | null, placeholder?: string) => (
    <TextField id={id} label={label} inputMode="decimal" autoComplete="off" value={value} onChange={onValue} error={error} placeholder={placeholder} />
  );
  const toggle = "min-h-11 min-w-0 rounded-xl border-[1.5px] px-3 py-2 text-[16px] font-bold";
  const takeCredit = () =>
    change((p) => (held >= total ? chooseMethod(p, "credit") : { ...chooseMethod(p, "credit"), split: true }));
  const cashShort = !pay.split && cash > 0n && !received.problem && pay.received.trim() !== "" && received.value < cash;

  return (
    <Modal title="Take payment" onClose={close}>
      <form ref={formRef} noValidate onSubmit={(event) => event.preventDefault()} className="space-y-4">
        <p className="flex flex-wrap items-baseline justify-between gap-x-3 font-extrabold text-ink">
          <span className="text-[16px]">Total</span>
          <span className="num min-w-0 text-3xl [overflow-wrap:anywhere]">{text(total)}</span>
        </p>

        {(refusal.message !== "" || takenOff !== null || seen.was !== null || changes.length > 0) && (
          <div role="alert" className="space-y-1 rounded-xl bg-warn-bg px-3 py-2 text-[14px] font-semibold text-warn [overflow-wrap:anywhere]">
            {/* The server asks for a discount to be removed: not once it has been. */}
            {refusal.message !== "" && !(takenOff !== null && refusal.message.includes("give discounts")) && <p>{refusal.message}</p>}
            {takenOff !== null && <p>{takenOff}</p>}
            {[...refusal.points, ...changes].map((line) => (
              <p key={line}>{line}</p>
            ))}
            {seen.was !== null && <p>{`The total was ${text(seen.was)}, now ${text(total)}.`}</p>}
            {refusal.gone.length > 0 && (
              <>
                <p>{`No longer sold as on this bill: ${refusal.gone.join(", ")}`}</p>
                <button
                  type="button"
                  onClick={() => {
                    setRefusal(NOTHING);
                    read();
                  }}
                  className={secondaryButton}
                >
                  {refusal.gone.length === 1 ? "Take it off the bill" : "Take them off the bill"}
                </button>
              </>
            )}
          </div>
        )}
        {reading === "failed" && (
          <div className={`${box} flex flex-wrap items-center gap-2`}>
            <p className="min-w-0 flex-1">{"Couldn't read the new prices. Check the connection."}</p>
            <button type="button" onClick={read} className={secondaryButton}>
              Read again
            </button>
          </div>
        )}
        {refusal.hsn.length > 0 && (
          <div className="space-y-2 [overflow-wrap:anywhere]">
            {hasPermission(me.user, "items.edit") ? (
              <>
                {refusal.hsn.map((p) => (
                  <TextField key={p.id} id={`hsn-${p.id}`} label={`HSN code of ${p.name}`} inputMode="numeric" autoComplete="off" maxLength={8} value={codes[p.id] ?? ""} onChange={(v) => setCodes((c) => ({ ...c, [p.id]: v }))} />
                ))}
                <button type="button" aria-disabled={savingCodes} onClick={saveCodes} className={`${secondaryButton} w-full`}>
                  Save HSN codes
                </button>
              </>
            ) : (
              <p className="text-[14px] font-semibold text-ink">{`Ask someone who can edit items to add the HSN code of ${refusal.hsn.map((p) => p.name).join(", ")}, or close and make a normal bill.`}</p>
            )}
          </div>
        )}

        {total > 0n && (
          <fieldset className="min-w-0 space-y-3">
            <legend className="mb-2 text-[15px] font-bold text-ink">How is it paid?</legend>
            {!pay.split ? (
              <>
                <div className="grid grid-cols-3 gap-2">
                  {offered
                    .filter((m) => m !== "credit")
                    .map((m) => {
                      const on = pay.auto === m;
                      return (
                        <button key={m} type="button" aria-pressed={on} onClick={() => change((p) => chooseMethod(p, m))} className={`${toggle} ${on ? "border-primary bg-primary text-on-primary" : "border-line bg-panel text-ink"}`}>
                          {METHOD_NAME[m]}
                        </button>
                      );
                    })}
                </div>
                {offered.includes("credit") && (
                  <button type="button" aria-pressed={pay.auto === "credit"} onClick={takeCredit} className={`${secondaryButton} w-full`}>
                    {`Use credit ${text(held < total ? held : total)}`}
                  </button>
                )}
              </>
            ) : (
              <>
                {pay.methods.map((m) => (
                  <div key={m} className="flex items-start gap-2">
                    <div className="min-w-0 flex-1">
                      {amountField(`pay-${m}`, `${METHOD_NAME[m]} amount`, pay.auto === m ? amountText(amounts[m] ?? 0n) : (pay.typed[m] ?? ""), (v) => change((p) => typeAmount(p, m, v)), now.problems[m])}
                    </div>
                    {pay.methods.length > 1 && (
                      <button type="button" aria-label={`Remove ${METHOD_NAME[m]}`} onClick={() => change((p) => removeMethod(p, m))} className={`${secondaryButton} mt-[26px]`}>
                        ×
                      </button>
                    )}
                  </div>
                ))}
                <div className="flex flex-wrap gap-2">
                  {offered
                    .filter((m) => !pay.methods.includes(m))
                    .map((m) => (
                      <button key={m} type="button" onClick={() => change((p) => addMethod(p, m, amountsOf(p, total, caps)))} className={secondaryButton}>
                        {`Add ${METHOD_NAME[m]}`}
                      </button>
                    ))}
                </div>
              </>
            )}

            {cash > 0n && (
              <>
                {amountField("pay-received", "Cash received", pay.received, (v) => change((p) => ({ ...p, received: v })), received.problem, amountText(cash))}
                {!received.problem && pay.received.trim() !== "" && received.value >= cash && (
                  <p role="status" className="num text-2xl font-extrabold text-ink [overflow-wrap:anywhere]">{`Change ${text(received.value - cash)}`}</p>
                )}
                {cashShort && (
                  <button type="button" onClick={() => change((p) => ({ ...p, split: true, auto: null, typed: { cash: amountText(received.value) }, received: "" }))} className={`${secondaryButton} w-full`}>
                    {`Only ${text(received.value)} was paid`}
                  </button>
                )}
              </>
            )}

            {over > 0n && <p className={box}>{`${text(over)} more than the total. Lower an amount.`}</p>}
            {missing > 0n && !unchosen && (
              <div className="space-y-2 rounded-xl border border-line bg-surface p-3 [overflow-wrap:anywhere]">
                {letGo !== null ? (
                  <>
                    <p className="text-[14px] font-bold text-ink">{`${text(letGo)} will be let go. It will not be collected.`}</p>
                    <TextField id="pay-note" label="Reason (optional)" maxLength={200} autoComplete="off" value={pay.note} onChange={(note) => setPay((p) => ({ ...p, note }))} />
                    <button type="button" onClick={() => change((p) => ({ ...p, letGo: null }))} className={secondaryButton}>
                      Undo
                    </button>
                  </>
                ) : (
                  <>
                    <p className="text-[14px] font-bold text-ink">{`${text(missing)} is not paid.`}</p>
                    <div className="flex flex-wrap gap-2">
                      {mayLetGo && (
                        <button type="button" onClick={() => change((p) => ({ ...p, letGo: missing }))} className={secondaryButton}>
                          Let it go
                        </button>
                      )}
                      {offered.includes("udhaar") && !pay.methods.includes("udhaar") && (
                        <button type="button" onClick={() => change((p) => addMethod(p, "udhaar", amountsOf(p, total, caps)))} className={secondaryButton}>
                          Put on udhaar
                        </button>
                      )}
                    </div>
                  </>
                )}
              </div>
            )}
            {!pay.split && (
              <button type="button" onClick={() => change((p) => ({ ...p, split: true }))} className="min-h-11 text-[14px] font-bold text-primary underline">
                Split or pay part
              </button>
            )}
          </fieldset>
        )}

        {udhaar > 0n && account !== null && <p className="num text-[15px] font-bold text-ink [overflow-wrap:anywhere]">{`Will owe ${text(account.balance + credit + udhaar > 0n ? account.balance + credit + udhaar : 0n)}`}</p>}

        {overLimit !== null && problem !== overLimit && <p className={box}>{overLimit}</p>}

        <CustomerField
          value={customer}
          onChange={setCustomer}
          onAccount={setAccount}
          account={account}
          kind={kind}
          stateCode={settings.stateCode}
          currency={currency}
          offersUdhaar={mayUdhaar}
          required={refusal.required}
          again={again}
        />

        <div className="sticky -bottom-5 -mx-5 -mb-5 space-y-2 border-t border-line bg-panel px-5 py-3">
          {moved && (
            <p role="alert" className={box}>
              {ELSEWHERE}
            </p>
          )}
          {problem !== null && (
            <p role="alert" className={box}>
              {problem}
            </p>
          )}
          <button ref={saveRef} type="button" aria-disabled={why() !== null} aria-label="Save bill" onClick={save} className={`${primaryButton} w-full flex-wrap aria-disabled:opacity-60`}>
            <span>Save bill</span>
            <span aria-hidden className="num min-w-0 [overflow-wrap:anywhere]">
              {formatMoney(total) === "0.00" ? "" : `· ${text(total)}`}
            </span>
          </button>
        </div>
      </form>
    </Modal>
  );
}
