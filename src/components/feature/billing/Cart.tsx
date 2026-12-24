"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { primaryButton, secondaryButton } from "@/components/feature/settings/Field.tsx";
import { billKindOf, billParts, cartTotals, exchangeFigures, lineShown, loyaltyFigures, lineWarning, linePrice, qtyOf, setLine, signedMoneyText, taxOf, type BillSettings, type Cart as Bill, type CartLine as Line, type Unit } from "@/lib/cart.ts";
import { OFFER_NAME } from "@/lib/loyalty.ts";
import { shortfall } from "@/lib/payment.ts";
import { CartLine, DiscountField } from "./CartLine.tsx";

const alert = "rounded-xl border border-danger bg-danger-bg px-3 py-2 text-[14px] font-semibold text-ink [overflow-wrap:anywhere]";

const KIND = { gst: "GST invoice", normal: "Normal bill", supply: "Bill of supply" } as const;

// The bill: its lines, the total and the two buttons. `messages` says what just happened, next to the buttons.
export function Cart({
  cart,
  settings,
  units,
  currency,
  canDiscount,
  heldCount,
  blocked,
  locked,
  messages,
  open,
  onChange,
  onRemove,
  onScan,
  onHeld,
  onHold,
  onPay,
  onBack,
}: {
  cart: Bill;
  settings: BillSettings;
  units: Unit[];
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
  onChange: (change: (cart: Bill) => Bill) => void;
  onRemove: (line: Line) => void;
  onScan: (code: string) => void;
  onHeld: () => void;
  onHold: () => void;
  onPay: () => void;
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
  // Short of what came back, the messages make the totals tall: on a phone they would cover the line just added.
  const sectionRef = useRef<HTMLElement>(null);
  const added = short === null ? null : `${open} ${cart.lines.length}`;
  useEffect(() => {
    if (added === null || !window.matchMedia?.("(max-width: 1023px)").matches) return;
    [...sectionRef.current!.querySelectorAll("li[data-line]")].at(-1)?.scrollIntoView?.({ block: "center" });
  }, [added]);
  const rows: [string, string][] = [];
  if (totals.discount > 0n || totals.roundOff !== 0n || (kind === "gst" && !settings.pricesIncludeGst)) rows.push(["Subtotal", money(totals.subtotal)]);
  // The offer and the points are part of the discount, each with its own line and reason.
  const other = totals.discount - totals.offer - totals.points;
  if (other > 0n) rows.push(["Discount", money(-other)]);
  if (rewards?.offer) rows.push([OFFER_NAME[rewards.offer], money(-totals.offer)]);
  if (rewards && totals.points > 0n) rows.push([`Points used (${rewards.used})`, money(-totals.points)]);
  if (kind === "gst") rows.push([settings.pricesIncludeGst ? "GST included" : "GST", money(tax)]);
  if (totals.roundOff !== 0n) rows.push(["Round off", money(totals.roundOff)]);
  const empty = cart.lines.length === 0;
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
  const [label, amount] = !exchange
    ? ["Total", money(totals.total)]
    : empty
      ? ["Add what goes out", ""]
      : short !== null
      ? ["Still to add", money(short)]
      : exchange.toPay > 0n
      ? ["To pay", money(exchange.toPay)]
      : exchange.give > 0n
        ? ["To give", money(exchange.give)]
        : ["Nothing to pay or give", ""];

  return (
    <section ref={sectionRef} aria-labelledby="bill-title" className="flex min-w-0 flex-col rounded-[20px] border border-line bg-panel shadow-card lg:max-h-[calc(100dvh-101px)]">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line-soft px-4 py-2.5">
        <h2 id="bill-title" className="text-lg font-extrabold text-ink">
          Bill
        </h2>
        <div className="flex gap-2">
          {heldCount > 0 && !exchange && (
            <button type="button" aria-label={`Held bills (${heldCount})`} onClick={onHeld} className={secondaryButton}>
              Held {heldCount}
            </button>
          )}
          <button type="button" onClick={onBack} className={`${secondaryButton} lg:hidden`}>
            Products
          </button>
        </div>
        {settings.kinds.length > 1 ? (
          <fieldset disabled={locked} className="flex w-full flex-wrap gap-x-5">
            <legend className="sr-only">Kind of bill</legend>
            {settings.kinds.map((k) => (
              <label key={k} className="flex min-h-11 items-center gap-2 text-[14px] font-semibold text-ink">
                <input type="radio" name="bill-kind" checked={kind === k} onChange={() => onChange((c) => ({ ...c, kind: k }))} className="h-5 w-5 shrink-0 accent-primary" style={{ width: 20 }} />
                {KIND[k]}
              </label>
            ))}
          </fieldset>
        ) : (
          kind === "supply" && <p className="w-full text-[13px] font-semibold text-ink-muted">{KIND.supply}</p>
        )}
      </div>

      <fieldset disabled={locked} className="min-h-0 min-w-0 flex-1 px-4 lg:overflow-y-auto">
        {empty ? (
          <p className="py-6 text-[14px] text-ink-muted">Scan or tap a product to start the bill.</p>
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
                currency={currency}
                canDiscount={canDiscount}
                onChange={(patch) => onChange((c) => setLine(c, line.key, patch))}
                onRemove={() => onRemove(line)}
                onScan={onScan}
              />
            ))}
          </ul>
        )}
        {cart.customer?.name ? <p className="border-t border-line-soft py-2 text-[14px] text-ink [overflow-wrap:anywhere]">{`Customer: ${cart.customer.name}`}</p> : null}
        {canDiscount && !empty && (
          <div className="border-t border-line-soft py-2">
            <DiscountField
              // A held bill taken back brings its own discount.
              key={cart.lines[0]!.key}
              label="Discount on the bill"
              currency={currency}
              value={cart.discount}
              onChange={(discount) => onChange((c) => ({ ...c, discount }))}
              onScan={onScan}
            />
          </div>
        )}
      </fieldset>

      <div className="sticky bottom-[75px] z-10 space-y-2 rounded-b-[20px] border-t border-line bg-panel px-4 py-3 lg:static">
        {messages}
        {exchange?.stale && (
          <p role="alert" className={alert}>
            Less can come back from the old bill now than was chosen. Leave the exchange and start it again.
          </p>
        )}
        {short !== null && !empty && (
          <p role="alert" className={alert}>{`The new items are worth ${money(short)} less than what came back. Add more items: no money or credit is given here.`}</p>
        )}
        <dl className="space-y-0.5">
          {rows.map(([label, value]) => (
            <div key={label} className="flex flex-wrap justify-between gap-x-3 text-[14px] text-ink-muted">
              <dt>{label}</dt>
              <dd className="num min-w-0 [overflow-wrap:anywhere]">{value}</dd>
            </div>
          ))}
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 font-extrabold text-ink">
            <dt className="text-[16px]">{label}</dt>
            <dd data-testid="total" className="num min-w-0 text-2xl [overflow-wrap:anywhere]">
              {amount}
            </dd>
          </div>
        </dl>
        {notes.map((text) => (
          <p key={text} className="text-[13px] text-ink-muted [overflow-wrap:anywhere]">
            {text}
          </p>
        ))}
        <div className="flex gap-2.5">
          {!exchange && (
            <button type="button" aria-disabled={empty || locked} onClick={onHold} className={`${secondaryButton} aria-disabled:opacity-60`}>
              Hold
            </button>
          )}
          {/* An exchange with nothing going out has nothing to save. */}
          {!(exchange && empty) && <button type="button" aria-disabled={empty || blocked || short !== null || exchange?.stale} onClick={onPay} className={`${primaryButton} flex-1 aria-disabled:opacity-60`}>
            {locked ? (exchange ? "Open exchange" : "Open payment") : exchange && exchange.toPay === 0n ? "Save exchange" : "Take payment"}
          </button>}
        </div>
      </div>
    </section>
  );
}
