"use client";

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Banknote, CreditCard, NotebookPen, Smartphone, X, type LucideIcon } from "lucide-react";
import { primaryButton } from "@/components/feature/settings/Field.tsx";
import { billKindOf, billParts, cartTotals, exchangeFigures, itemsText, lineShown, loyaltyFigures, lineWarning, linePrice, qtyOf, setLine, signedMoneyText, taxOf, type BillSettings, type Cart as Bill, type CartLine as Line, type Unit } from "@/lib/cart.ts";
import { OFFER_NAME } from "@/lib/loyalty.ts";
import { shortfall, type Method } from "@/lib/payment.ts";
import { toneOf } from "@/lib/tone.ts";
import { CartLine, DiscountField } from "./CartLine.tsx";

const alert = "rounded-xl border border-danger bg-danger-bg px-3 py-2 text-[14px] font-medium text-ink [overflow-wrap:anywhere]";
const link = "min-h-11 font-semibold text-primary-ink";

const KIND = { gst: "GST invoice", normal: "Normal bill", supply: "Bill of supply" } as const;

// The ways of payment at the foot of a normal bill: the shop's colour, and udhaar in yellow.
const WAYS: { method: Method; label: string; Icon: LucideIcon }[] = [
  { method: "cash", label: "Cash", Icon: Banknote },
  { method: "upi", label: "UPI", Icon: Smartphone },
  { method: "card", label: "Card", Icon: CreditCard },
];
const quickWay = "press flex min-h-16 min-w-0 flex-col items-center justify-center gap-[3px] rounded-control px-1 font-semibold aria-disabled:opacity-45";

// What is less often pressed on the dark, beside the ways of payment.
const quiet = "press min-h-11 rounded-chip bg-white/12 px-3 font-semibold text-white aria-disabled:opacity-45";

// The total counts up or down to what it has become. It stands still while a scan is being read, and where motion is off.
export function useCounted(value: bigint, reading: () => boolean): bigint {
  const [step, setStep] = useState<{ to: bigint; at: bigint } | null>(null);
  const before = useRef(value);
  useLayoutEffect(() => {
    const from = before.current;
    before.current = value;
    if (from === value || reading() || !window.matchMedia?.("(prefers-reduced-motion: no-preference)").matches) return setStep(null);
    let start: number | null = null;
    const tick = (now: number) => {
      start ??= now;
      const done = Math.min(1, (now - start) / 250);
      // Whole rupees on the way, so that paise do not flicker.
      const at = from + (((value - from) * BigInt(Math.round((1 - (1 - done) ** 3) * 1000))) / 100_000n) * 100n;
      setStep(done < 1 ? { to: value, at } : null);
      if (done < 1) frame = requestAnimationFrame(tick);
    };
    setStep({ to: value, at: from });
    let frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
    // Only a new total counts; `reading` is asked then.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  return step?.to === value ? step.at : value;
}

// The bill: its lines, the total and the two buttons. `messages` says what just happened, next to the buttons.
export function Cart({
  cart,
  settings,
  units,
  categories,
  currency,
  canDiscount,
  heldCount,
  blocked,
  locked,
  messages,
  open,
  reading,
  onChange,
  onRemove,
  onScan,
  onTrouble,
  onHeld,
  onClear,
  onHold,
  onPay,
  canUdhaar,
  onBack,
}: {
  cart: Bill;
  settings: BillSettings;
  units: Unit[];
  categories: { id: string }[];
  currency: string;
  canDiscount: boolean;
  heldCount: number;
  // Payment can't be taken now; the button stays pressable and says why.
  blocked: boolean;
  // The bill was sent and has no answer: nothing on it can change.
  locked: boolean;
  messages: ReactNode;
  // On a phone, whether the bill is on screen.
  open?: boolean;
  // A scan is arriving.
  reading: () => boolean;
  onChange: (change: (cart: Bill) => Bill) => void;
  onRemove: (line: Line) => void;
  onScan: (code: string) => void;
  // A discount box that can't be read, by its key ("bill" or "line:" and the line's key); null when it can again.
  onTrouble: (key: string, problem: string | null) => void;
  onHeld: () => void;
  onClear: () => void;
  onHold: () => void;
  // What the bill's buttons chose: a way of payment, or the customer. Nothing for the split.
  onPay: (how?: Method | "customer") => void;
  // Whether this person may give udhaar: the button is there only then.
  canUdhaar: boolean;
  onBack: () => void;
}) {
  const totals = cartTotals(cart, settings);
  const kind = billKindOf(cart, settings);
  const money = (paise: bigint) => signedMoneyText(paise, currency);
  const exchange = exchangeFigures(cart, settings);
  const swapped = billParts(cart, settings).filter((p) => p.swapOf !== undefined);
  // Where the shop gives nothing back, the new items must be worth at least what came back.
  const short = shortfall(cart, exchange);
  const rewards = loyaltyFigures(cart, settings);
  const tax = taxOf(totals);
  const sectionRef = useRef<HTMLElement>(null);
  // A line added or brought back is shown, and on a phone the last one when the bill opens. Removing one leaves the list
  // where it is.
  const seen = useRef(cart.lines.map((l) => l.key));
  const wasOpen = useRef(open);
  useEffect(() => {
    const opened = !!open && !wasOpen.current;
    wasOpen.current = open;
    const at = opened ? cart.lines.length - 1 : cart.lines.findLastIndex((l) => !seen.current.includes(l.key));
    seen.current = cart.lines.map((l) => l.key);
    if (at >= 0) sectionRef.current!.querySelectorAll("li[data-line]")[at]?.scrollIntoView?.({ block: "nearest" });
  }, [cart.lines, open]);
  const rows: [string, string][] = [];
  if (totals.discount > 0n || totals.roundOff !== 0n || (kind === "gst" && !settings.pricesIncludeGst)) rows.push(["Subtotal", money(totals.subtotal)]);
  // The offer and the points are part of the discount, each with its own line and reason.
  const other = totals.discount - totals.offer - totals.points;
  if (other > 0n) rows.push(["Discount", money(-other)]);
  if (rewards?.offer) rows.push([OFFER_NAME[rewards.offer], money(-totals.offer)]);
  if (rewards && totals.points > 0n) rows.push([`Points used (${rewards.used})`, money(-totals.points)]);
  // GST that is in the prices comes last, on the line it shares with "Add discount".
  if (kind === "gst" && !settings.pricesIncludeGst) rows.push(["GST", money(tax)]);
  if (totals.roundOff !== 0n) rows.push(["Round off", money(totals.roundOff)]);
  if (kind === "gst" && settings.pricesIncludeGst) rows.push(["GST included", money(tax)]);
  const empty = cart.lines.length === 0;
  // A normal bill that is not sent yet: its ways of payment are its buttons.
  const quick = !exchange && !locked;
  const offersDiscount = canDiscount && !empty;
  const notes: string[] = [];
  if (exchange) {
    // Short of what came back, "Still to add" says it all: fewer rows, so that the bill's lines stay in view on a phone.
    if (short === null) rows.push([rows.length > 0 ? "New items, total" : "New items", money(exchange.total)]);
    if (short === null && exchange.used > 0n) rows.push(["From what came back", money(-exchange.used)]);
    if (exchange.short > 0n) rows.push(["Let go, as on the old bill", money(-exchange.short)]);
    if (exchange.onUdhaar > 0n) rows.push(["Back on udhaar", money(-exchange.onUdhaar)]);
    if (exchange.lowered > 0n) notes.push(`Udhaar on the old bill is lowered by ${money(exchange.lowered)}.`);
    if (exchange.covered > 0n) notes.push(`${money(exchange.covered)} pays off what the customer owes on other bills.`);
    if (exchange.lost > 0n) notes.push(`${money(exchange.lost)} was written off, so it is not given back.`);
  }
  const [label, figure]: [string, bigint | null] = !exchange
    ? ["Total", totals.total]
    : empty
      ? ["Add what goes out", null]
      : short !== null
        ? ["Still to add", short]
        : exchange.toPay > 0n
          ? ["To pay", exchange.toPay]
          : exchange.give > 0n
            ? ["To give", exchange.give]
            : ["Nothing to pay or give", null];
  const counted = useCounted(figure ?? 0n, reading);
  const amount = figure === null ? "" : money(counted);

  return (
    <section ref={sectionRef} aria-labelledby="bill-title" className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="flex flex-wrap items-center justify-between gap-x-4 px-4 pb-1 pt-3 lg:px-5 lg:pt-4">
        <div className="flex items-center gap-x-3">
          <h2 id="bill-title" className="text-[23px] leading-tight font-bold text-ink lg:text-[22px]">
            Bill
          </h2>
          {/* An exchange has its own way out, "Leave". */}
          {!exchange && !empty && !locked && (
            <button type="button" aria-label="Clear the bill" onClick={onClear} className="min-h-11 min-w-11 font-semibold text-ink-muted">
              Clear
            </button>
          )}
        </div>
        <div className="flex min-w-0 flex-wrap items-center justify-end gap-x-4">
          {!exchange && (
            <button type="button" aria-disabled={empty} onClick={() => onPay("customer")} className={`${link} max-w-full [overflow-wrap:anywhere] aria-disabled:opacity-45`}>
              {cart.customer?.name || "Add customer"}
            </button>
          )}
          {heldCount > 0 && !exchange && (
            <button type="button" aria-label={`${heldCount} held ${heldCount === 1 ? "bill" : "bills"}`} onClick={onHeld} className={link}>
              {`${heldCount} held`}
            </button>
          )}
          <button type="button" aria-label="Close the bill" onClick={onBack} className="press flex h-11 w-11 shrink-0 items-center justify-center rounded-control bg-ink/5 text-ink-muted lg:hidden">
            <X size={18} aria-hidden />
          </button>
        </div>
        {settings.kinds.length > 1 ? (
          <fieldset disabled={locked} className="flex w-full min-w-0 flex-wrap gap-2 py-1 lg:py-0">
            <legend className="sr-only">Kind of bill</legend>
            {settings.kinds.map((k) => (
              <label key={k} className="flex min-h-11 items-center gap-2 rounded-chip bg-ink/5 px-3.5 text-[15px] font-medium text-ink has-[:checked]:ring-2 has-[:checked]:ring-inset has-[:checked]:ring-primary-ink">
                <input type="radio" name="bill-kind" checked={kind === k} onChange={() => onChange((c) => ({ ...c, kind: k }))} className="h-4 w-4 shrink-0 accent-primary-ink" style={{ width: 16 }} />
                {KIND[k]}
              </label>
            ))}
          </fieldset>
        ) : (
          kind === "supply" && <p className="w-full text-[13px] font-medium text-ink-muted">{KIND.supply}</p>
        )}
      </div>

      {/* The lines scroll; the total and the buttons stay in view. */}
      <div className="relative min-h-24 flex-1 overflow-y-auto overscroll-contain">
        <fieldset disabled={locked} className="min-w-0 px-4 lg:px-5">
          {empty ? (
            <div className="py-10 text-center text-[15px] text-ink-muted">
              <p className="font-semibold text-ink">Nothing on the bill</p>
              <p>Scan or tap a product to start the bill.</p>
            </div>
          ) : (
            <ul className="divide-y divide-line-soft">
              {cart.lines.map((line, i) => (
                <CartLine
                  key={line.key}
                  line={line}
                  amount={linePrice(line) === null || qtyOf(line) === null ? null : lineShown(totals.lines[i]!)}
                  warning={lineWarning(line, cart.lines, settings, cart.exchange)}
                  swapped={swapped.reduce((n, p) => (p.line.key === line.key ? n + p.qty : n), 0n)}
                  units={units}
                  tone={toneOf(line.row.categoryId, categories)}
                  currency={currency}
                  canDiscount={canDiscount}
                  onChange={(patch) => onChange((c) => setLine(c, line.key, patch))}
                  onRemove={() => onRemove(line)}
                  onScan={onScan}
                  onTrouble={(problem) => onTrouble(`line:${line.key}`, problem)}
                />
              ))}
            </ul>
          )}
          {/* The header shows the customer, except in an exchange, where it does not. */}
          {exchange && cart.customer?.name ? <p className="py-2 text-[15px] text-ink [overflow-wrap:anywhere]">{`Customer: ${cart.customer.name}`}</p> : null}
        </fieldset>
      </div>

      <div className="space-y-1 bg-panel px-3.5 pb-[max(12px,env(safe-area-inset-bottom))] pt-2 lg:px-3">
        {messages}
        {exchange?.stale && (
          <p role="alert" className={alert}>
            Less can come back from the old bill now than was chosen. Leave the exchange and start it again.
          </p>
        )}
        {short !== null && !empty && (
          <p role="alert" className={alert}>{`The new items are worth ${money(short)} less than what came back. Add more items: no money or credit is given here.`}</p>
        )}
        <dl className="space-y-0.5 px-1.5">
          {rows.map(([label, value]) => (
            <div key={label} className="flex flex-wrap justify-between gap-x-3 text-base">
              <dt className="text-ink-muted">{label}</dt>
              <dd className="num min-w-0 text-ink [overflow-wrap:anywhere]">{value}</dd>
            </div>
          ))}
        </dl>
        {/* What it comes to and how it is paid, on the dark. */}
        <div className="dark-panel on-dark mt-2 rounded-[18px] p-4">
        <div className="flex flex-wrap items-end justify-between gap-x-3 gap-y-1">
          <div className="min-w-0">
            <p className={exchange ? "text-[17px] font-medium" : "text-ink-muted"}>{exchange ? label : itemsText(cart.lines)}</p>
            {offersDiscount && (
              <fieldset disabled={locked} className="-mb-2 min-w-0">
                <DiscountField
                  label="Discount on the bill"
                  text="Add discount"
                  currency={currency}
                  value={cart.discount}
                  onChange={(discount) => onChange((c) => ({ ...c, discount }))}
                  onScan={onScan}
                  onTrouble={(problem) => onTrouble("bill", problem)}
                />
              </fieldset>
            )}
          </div>
          <dl className="ml-auto min-w-0">
            <dt className="sr-only">{label}</dt>
            {/* A long amount is written smaller, so that it stays on one line. */}
            <dd data-testid="total" className={`num text-right leading-none font-bold [overflow-wrap:anywhere] ${amount.length > 10 ? "text-[30px]" : "text-[42px]"}`}>
              {amount}
            </dd>
          </dl>
        </div>
        {notes.map((text) => (
          <p key={text} className="text-[13px] text-ink-muted [overflow-wrap:anywhere]">
            {text}
          </p>
        ))}
        {quick && (
          <div className={`mt-3.5 grid gap-2 ${canUdhaar ? "grid-cols-4" : "grid-cols-3"}`}>
            {WAYS.map(({ method, label, Icon }) => (
              <button key={method} type="button" aria-disabled={empty || blocked} aria-label={`${label}, take ${money(totals.total)}`} onClick={() => onPay(method)} className={`${quickWay} bg-primary text-on-primary ring-1 ring-inset ring-white/20`}>
                <Icon size={22} aria-hidden />
                {label}
              </button>
            ))}
            {canUdhaar && (
              <button type="button" aria-disabled={empty || blocked} aria-label="Udhaar" onClick={() => onPay("udhaar")} className={`${quickWay} bg-warn-bg text-warn dark:bg-warn dark:text-warn-bg`}>
                <NotebookPen size={22} aria-hidden />
                Udhaar
              </button>
            )}
          </div>
        )}
        <div className="mt-2 flex gap-2">
          {!exchange && (
            <button type="button" aria-disabled={empty || locked} onClick={onHold} className={`${quiet} flex-1`}>
              Hold
            </button>
          )}
          {/* An exchange with nothing going out has nothing to save. */}
          {!(exchange && empty) && (
            <button
              type="button"
              aria-disabled={empty || blocked || short !== null || exchange?.stale}
              onClick={() => onPay()}
              className={quick ? `${quiet} flex-2` : `${primaryButton} flex-1 text-[17px] aria-disabled:opacity-45`}
            >
              {locked ? (exchange ? "Open exchange" : "Open payment") : exchange && exchange.toPay === 0n ? "Save exchange" : quick ? "Split or give change" : "Take payment"}
            </button>
          )}
        </div>
        </div>
      </div>
    </section>
  );
}
