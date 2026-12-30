"use client";

import { useEffect, useEffectEvent, useRef, useState, useSyncExternalStore } from "react";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { TextField, primaryButton, secondaryButton } from "@/components/feature/settings/Field.tsx";
import { FrozenLine } from "@/components/feature/stock/FrozenLine.tsx";
import { useScanKeys } from "@/components/feature/stock/scanKeys.ts";
import { Modal } from "@/components/ui/Modal.tsx";
import { ApiError, api, messageOf } from "@/lib/api.ts";
import { OFFER_NAME, pointsText, pointsWorth } from "@/lib/loyalty.ts";
import { EMPTY_CART, billKindOf, billParts, cartTotals, exchangeFigures, lineName, loyaltyFigures, priceProblem, qtyProblem, type BillSettings, type Cart, type Unit } from "@/lib/cart.ts";
import { changeBill, syncBill, useBills, type Where } from "@/lib/held-bills.ts";
import {
  LOST_BILL,
  LOST_EXCHANGE,
  METHOD_NAME,
  addMethod,
  amountText,
  amountsOf,
  billBodyOf,
  billKey,
  billPart,
  exchangeBodyOf,
  isExchange,
  shortfall,
  chooseMethod,
  clearAmounts,
  lastMethod,
  money,
  phoneOf,
  quickAmounts,
  readAmount,
  removeMethod,
  sendBill,
  ELSEWHERE,
  setSend,
  startPay,
  tooSoon,
  typeAmount,
  useSend,
  type Method,
  type Pay,
} from "@/lib/payment.ts";
import { billBody } from "@/shared/billing-schemas.ts";
import { ERROR_MESSAGES } from "@/shared/errors.ts";
import type { Occasion } from "@/shared/loyalty.ts";
import { formatMoney, parseMoney } from "@/shared/decimal.ts";
import { exchangeBody } from "@/shared/return-schemas.ts";
import { hasPermission } from "@/shared/permissions.ts";
import { hsnBody } from "@/shared/product-schemas.ts";
import { gstin } from "@/shared/schemas.ts";
import { CustomerField, type Account, type Customer } from "./CustomerField.tsx";

export type PayProps = {
  // The way the step starts with, as the bill's buttons chose it; "customer" opens the customer's phone field instead.
  start?: Method | "customer";
  cart: Cart;
  settings: BillSettings;
  units: Unit[];
  where: Where;
  // Says that the discounts came off, when they did.
  takenOff: string | null;
  // The points came off because they can no longer be used, and why.
  pointsOff: string | null;
  // Reads the settings and the bill's lines again, and says what changed.
  refresh: () => Promise<string[]>;
  // An item scanned while the bill was on its way: this step may be gone before it could say so.
  onMissed: (code: string) => void;
  onClose: () => void;
};

type Missing = { id: string; name: string };
type Refusal = { message: string; points: string[]; gone: string[]; hsn: Missing[]; required: string[] };
const NOTHING: Refusal = { message: "", points: [], gone: [], hsn: [], required: [] };
// The server forgets a request key after 7 days; after that a repeat would make a second bill.
const TOO_OLD_MS = 6 * 24 * 60 * 60 * 1000;
const CLOSE_WARNING = "The bill may have been saved. Check Bills before you take this money again. It stays here, to try again.";
const WAYS = [
  ["cash", "Cash"],
  ["upi", "UPI"],
  ["card", "Card"],
] as const;
const radioRow = "flex min-h-11 cursor-pointer items-center gap-3 rounded-xl border border-line bg-panel px-3.5 py-2 text-[15px] font-medium text-ink [overflow-wrap:anywhere]";
const radio = "!h-5 !w-5 shrink-0 accent-primary-ink";
const CLOSE_WARNING_EXCHANGE = "The exchange may have been saved. Check Bills before you hand anything over again. It stays here, to try again.";
const box = "rounded-xl border border-danger bg-danger-bg px-3 py-2 text-[14px] font-medium text-ink [overflow-wrap:anywhere]";

// How much of the window a phone's keyboard covers, so that the save button can stand above it. Zooming by hand is not one.
const onViewport = (changed: () => void) => {
  const view = window.visualViewport;
  view?.addEventListener("resize", changed);
  view?.addEventListener("scroll", changed);
  return () => {
    view?.removeEventListener("resize", changed);
    view?.removeEventListener("scroll", changed);
  };
};
const covered = () => {
  const view = window.visualViewport;
  return !view || view.scale > 1.01 ? 0 : Math.max(0, Math.round(window.innerHeight - view.height - view.offsetTop));
};

// The customer is named once there is a phone number and a name: udhaar needs both.
const namedOf = (customer: Cart["customer"]) => !!customer && phoneOf(customer.phone) !== null && customer.name.trim() !== "";

export function PaymentDialog({ start, cart, settings, units, where, takenOff, pointsOff, refresh, onMissed, onClose }: PayProps) {
  const { me, refresh: refreshSession } = useSession();
  const currency = me.shop.currency;
  const key = billKey(where);
  const sending = useSend((s) => s.byKey[key]);
  const pending = cart.pending;
  const busy = sending?.sending === true;

  const mayStartUdhaar = start === "udhaar" && hasPermission(me.user, "credit.give");
  const startNamed = namedOf(cart.customer);
  const [pay, setPay] = useState<Pay>(() => {
    if (start === undefined || start === "customer" || (start === "udhaar" && !mayStartUdhaar)) return startPay(lastMethod());
    return startPay(start);
  });
  const [waitingUdhaar, setWaitingUdhaar] = useState(mayStartUdhaar && !startNamed);
  // With no customer named yet, the step opens on the phone field.
  const [focusPhone] = useState(() => (start === "customer" || start === "udhaar") && !startNamed);
  const [account, setAccount] = useState<Account | null>(null);
  const [again, setAgain] = useState(0);
  const [refusal, setRefusal] = useState<Refusal>(NOTHING);
  const [problem, setProblem] = useState<string | null>(null);
  const [changes, setChanges] = useState<string[]>([]);
  // The new prices are being read, or could not be.
  // `stopped`: the old bill of an exchange can't be read any more, so reading again would not help.
  const [reading, setReading] = useState<"busy" | "failed" | { stopped: string } | null>(null);
  const [codes, setCodes] = useState<Record<string, string>>({});
  const [savingCodes, setSavingCodes] = useState(false);
  const [lostAsk, setLostAsk] = useState(false);
  const [removeAsk, setRemoveAsk] = useState(false);
  const [openedAt] = useState(() => Date.now());
  // When the dialog opened, or the last refusal came (the total may have moved): a press on Save right after is too soon.
  const [settledAt, setSettledAt] = useState(() => Date.now());
  const outside = useBills((s) => s.outside[key] ?? 0);
  const [openedOutside] = useState(outside);
  const moved = outside > openedOutside;
  const saveRef = useRef<HTMLButtonElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const keyboard = useSyncExternalStore(onViewport, covered, () => 0);

  const exchange = exchangeFigures(cart, settings);
  // What the ways of payment make up: of an exchange, only what the returned goods don't pay.
  const total = exchange ? exchange.toPay : cartTotals(cart, settings).total;
  const give = exchange?.give ?? 0n;
  const ways = cart.exchange?.state.ways;
  const allowed = [...(ways?.money ? (["money"] as const) : []), ...(ways?.credit ? (["credit"] as const) : [])];
  const [wanted, setWanted] = useState<"money" | "credit" | null>(null);
  const [way, setWay] = useState<"cash" | "upi" | "card" | null>(null);
  // With one possibility there is nothing to choose; with two, nothing is chosen beforehand.
  const back = give === 0n ? null : allowed.length === 1 ? allowed[0]! : wanted !== null && allowed.includes(wanted) ? wanted : null;
  const accountKind = cart.exchange?.state.account;
  const rewards = loyaltyFigures(cart, settings);
  // Whose points these are, and how many were typed: the person's own doing.
  const mine = rewards ? `${rewards.phone}|${rewards.use}` : "";
  const [seen, setSeen] = useState<{ total: bigint; was: bigint | null; mine: string }>({ total, was: null, mine });
  // A total other than the one the amounts were chosen for: they are chosen again, and it is said. Not where it moved
  // because a number or points were typed here: the offer and the points have their own lines.
  // "server": a refusal brought what this bill did not know of, so the total it moves to is said.
  if (!pending && (seen.total !== total || (seen.mine !== mine && seen.mine !== "server"))) {
    const moved = seen.total !== total && (seen.mine === mine || seen.mine === "server");
    setSeen({ total, was: moved ? seen.total : seen.total === total ? seen.was : null, mine });
    // The way the bill's button chose stays chosen, its amount the new total; a way picked here is chosen again.
    const fromButton = start !== undefined && start !== "customer" && !pay.split && pay.methods.length === 1 && pay.methods[0] === start ? pay.methods[0] : null;
    if (moved) setPay((p) => ({ ...clearAmounts(p), auto: fromButton }));
  }

  const customer = cart.customer;
  const kind = billKindOf(cart, settings);
  const phone = customer ? phoneOf(customer.phone) : null;
  const named = namedOf(customer);
  // Udhaar waits for the customer: once named, it is chosen, unless another way was chosen meanwhile.
  if (waitingUdhaar && named) {
    setWaitingUdhaar(false);
    setPay(chooseMethod(pay, "udhaar"));
  }
  useEffect(() => {
    if (focusPhone) document.getElementById("pay-phone")?.focus();
  }, [focusPhone]);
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
  const canRedeem = hasPermission(me.user, "loyalty.redeem");
  const rates = settings.loyalty;
  const tooFew = (asked: number) => rates !== undefined && asked > 0 && asked < rates.minPoints;
  const pointsProblem = (): string | null => {
    if (!rewards || !canRedeem || rewards.use.trim() === "") return null;
    if (!/^\s*\d{1,9}\s*$/.test(rewards.use)) return "Points to use: enter a whole number.";
    if (rewards.asked > rewards.points) return `Only ${pointsText(Math.max(rewards.points, 0))} can be used.`;
    return tooFew(rewards.asked) ? `Use at least ${rates!.minPoints} points, or none.` : null;
  };
  const setUse = (use: string) => {
    setProblem(null);
    changeBill(where, (c) => (c.pending || !rewards ? c : { ...c, loyalty: { phone: rewards.phone, points: c.loyalty?.points ?? rewards.points, offer: c.loyalty?.offer ?? rewards.due, use } }));
  };
  // The account's answer: the bill keeps what it says of points and offer, so that every total here and behind has them.
  const onAccount = (next: Account | null) => {
    setAccount(next);
    if (!next) return;
    changeBill(where, (c) => {
      const phone = phoneOf(c.customer?.phone ?? "");
      if (c.pending || phone === null) return c;
      const had = c.loyalty?.phone === phone ? c.loyalty : undefined;
      if (!next.loyalty) return c.loyalty ? { ...c, loyalty: undefined } : c;
      if (had && !had.unread && had.points === next.loyalty.points && had.offer === next.loyalty.offer) return c;
      return { ...c, loyalty: { phone, ...next.loyalty, use: had?.use ?? "" } };
    });
  };
  const unchosen = pay.auto === null && pay.methods.every((m) => !(pay.typed[m] ?? "").trim());

  // What may still go on udhaar, the credit used counted; null when there is no limit.
  // What an exchange puts back on udhaar came off it just before, so it takes no room.
  const room = !account || account.limitLeft === null ? null : account.limitLeft > credit ? account.limitLeft - credit : 0n;
  const overLimit = udhaar > 0n && room !== null && udhaar > room ? `Only ${text(room)} more can go on this customer's udhaar.` : null;

  // Why the bill can't be saved as the form stands, or null.
  const why = (): string | null => {
    if (cart.lines.length === 0) return "Nothing is left on this bill. Close and add an item.";
    const bad = cart.lines.find((l) => qtyProblem(l, units) !== null || priceProblem(l) !== null);
    if (bad) return `Close, and check the quantity and price of ${lineName(bad)}.`;
    if (typeof reading === "object" && reading !== null) return reading.stopped;
    if (refusal.gone.length > 0 || reading !== null) return "Check the new prices first.";
    if (exchange?.stale) return "Less can come back now than was chosen. Close, leave the exchange and start it again.";
    const short = shortfall(cart, exchange);
    if (short !== null) return `The new items are worth ${text(short)} less than what came back. Close and add more items.`;
    const points = pointsProblem();
    if (points !== null) return points;
    if (customer && customer.phone.trim() !== "" && phone === null) return "Enter a 10-digit phone number, or clear it.";
    if (kind !== "normal" && customer && !gstin.safeParse(customer.gstin).success) return "Enter a 15-character GSTIN, or clear it.";
    if (total > 0n) {
      if (unchosen) return `Choose how ${text(total)} is paid.`;
      const wrong = pay.methods.find((m) => now.problems[m]);
      if (wrong) return `${METHOD_NAME[wrong]}: ${now.problems[wrong]}`;
      if (over > 0n) return `The amounts are ${text(over)} more than the total.`;
      if (missing > 0n && letGo === null) return `${text(missing)} is still to be paid.`;
    }
    if (give > 0n) {
      if (back === null) return "Choose what happens to the money.";
      if (back === "money" && way === null) return "Choose how you give the money back: cash, UPI or card.";
      if (back === "credit" && accountKind !== "live" && phone === null) return "Add the phone number of the customer who keeps the credit.";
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
    // Another way chosen meanwhile: udhaar is not chosen by itself any more.
    setWaitingUdhaar(false);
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
    const paid = { amounts, received: pay.received, letGo, note: pay.note, requestKey: crypto.randomUUID() };
    const body = exchange ? exchangeBody.safeParse(exchangeBodyOf(cart, settings, { ...paid, give: back, method: way })) : billBody.safeParse(billBodyOf(cart, settings, paid));
    if (!body.success) return setProblem(body.error.issues[0]!.message);
    setProblem(null);
    setRefusal(NOTHING);
    setChanges([]);
    setSeen({ total, was: null, mine });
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
        // The new prices show now: a press on Save is too soon for a moment after that too.
        setSettledAt(Date.now());
      },
      (failure: unknown) => {
        const final = exchange !== null && failure instanceof ApiError && ["ALREADY_CANCELLED", "FORBIDDEN", "NOT_FOUND"].includes(failure.code);
        setReading(final ? { stopped: `${messageOf(failure)} Close, then leave the exchange.` } : "failed");
      },
    );
  };

  const onRefused = useEffectEvent((failure: ApiError) => {
    setSettledAt(Date.now());
    const d = (failure.details ?? {}) as { gone?: number[]; lines?: { line: number; message?: string }[]; products?: Missing[]; required?: string[]; asksPrice?: boolean };
    // The server numbers the lines of the request, which an exchange may split.
    const parts = billParts(cart, settings);
    const name = (i: number) => (parts[i] ? lineName(parts[i].line) : `line ${i + 1}`);
    const next: Refusal = { ...NOTHING, message: failure.message };
    if (failure.code === "PRICE_CHANGED") {
      next.gone = (d.gone ?? []).map(name);
      // Lines that are gone come off only when the person agrees.
      if (next.gone.length === 0) read();
      const now = (d as { loyalty?: { offer: Occasion | null; points: number } }).loyalty;
      if (now && !rewards) {
        // Nothing is known here of the number (the look-up failed, or loyalty was just switched on): read it.
        setSeen((s) => ({ ...s, mine: "server" }));
        setAgain((n) => n + 1);
      }
      if (now && rewards) {
        if (now.offer !== rewards.due) next.points.push(now.offer ? `${OFFER_NAME[now.offer]} is due: it is taken off.` : `The ${rewards.due} offer isn't due now.`);
        if (now.points !== rewards.points) next.points.push(`The customer has ${pointsText(now.points)} now.`);
        changeBill(where, (c) => (c.pending || !c.loyalty ? c : { ...c, loyalty: { ...c.loyalty, ...now } }));
      }
    } else if (failure.code === "NOT_ENOUGH_STOCK") {
      next.message = "There isn't enough stock.";
      next.points = (d.lines ?? []).map((l) => `Line ${l.line + 1}, ${name(l.line)}: ${l.message}`);
      read();
    } else if (failure.code === "NOT_ENOUGH_POINTS") {
      const points = (d as { points?: number }).points;
      // "Use fewer" would not be true where none can be used now.
      if (points !== undefined && (points <= 0 || points < (rates?.minPoints ?? 0))) next.message = "The customer doesn't have that many points now.";
      if (points !== undefined) changeBill(where, (c) => (c.pending || !c.loyalty ? c : { ...c, loyalty: { ...c.loyalty, points } }));
      setAgain((n) => n + 1);
      read();
    } else if (failure.code === "HSN_MISSING") next.hsn = d.products ?? [];
    else if (failure.code === "CREDIT_LIMIT" || failure.code === "NOT_ENOUGH_CREDIT") setAgain((n) => n + 1);
    else if (failure.code === "VALIDATION") {
      next.required = d.required ?? [];
      if (d.asksPrice !== undefined) read();
    } else if (failure.code === "RETURN_CHANGED" || failure.code === "RETURN_NOT_ALLOWED") read();
    else if (failure.code === "FORBIDDEN") void refreshSession();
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
    onScan: (code) => (busy ? onMissed(code) : setProblem("A barcode was scanned and not added. Close the payment to add items.")),
    onBroken: setProblem,
    onFieldEnter: (field) => {
      const fields = [...formRef.current!.querySelectorAll<HTMLElement>("input, select")];
      (fields[fields.indexOf(field) + 1] ?? saveRef.current)?.focus();
    },
    ignoreFast: true,
    // Words, not numbers: a scan passing through them changes no total, so fast typing is not to be lost.
    judgeAtEnter: (field) => ["pay-name", "pay-gstin", "pay-address", "pay-note"].includes(field.id),
  });

  const close = () => {
    if (busy) return;
    if (pending) return setLostAsk(true);
    onClose();
  };

  // An even swap whose prices moved together is still even: there are no new figures to check.
  const stillEven = refusal.message === ERROR_MESSAGES.PRICE_CHANGED && exchange !== null && total === 0n && give === 0n && seen.was === null && reading === null && refusal.gone.length === 0 && refusal.points.length === 0;

  // What the customer has, and with the right, what is used of it.
  function points() {
    const { points: has, asked, need, due, use } = rewards!;
    const worth = pointsWorth(has, rates!);
    const enough = has > 0 && has >= rates!.minPoints;
    const problem = pointsProblem();
    return (
      <div className="space-y-2 text-[14px] font-medium text-ink [overflow-wrap:anywhere]">
        <p>{`Has ${pointsText(has)}${has > 0 && !enough ? `. ${rates!.minPoints} are needed before they can be used.` : worth > 0n ? `, worth ${text(worth)}.` : "."}${has < 0 ? " None can be used: points from returned or cancelled bills were already spent." : ""}`}</p>
        {due && <p>{`${OFFER_NAME[due]} today.`}</p>}
        {canRedeem && enough && (
          <>
            <div className="flex items-end gap-2">
              <div className="min-w-0 flex-1">
                <TextField id="pay-points" label="Points to use" inputMode="numeric" autoComplete="off" maxLength={9} value={use} onChange={setUse} error={problem} />
              </div>
              <button type="button" onClick={() => setUse(need === 0 ? "" : String(Math.min(has, Math.max(need, rates!.minPoints))))} className={secondaryButton}>
                Use all
              </button>
            </div>
            {problem === null && need < has && asked >= need && asked > 0 && <p>{`Only ${pointsText(need)} are needed for this bill. The rest stay with the customer.`}</p>}
          </>
        )}
      </div>
    );
  }

  const saveLabel = exchange ? "Save exchange" : "Save bill";

  if (pending) {
    const sent = pending.body;
    const body = billPart(sent);
    const swap = isExchange(sent) ? sent : null;
    const mine = pending.userId === me.user.id;
    const old = openedAt - pending.at > TOO_OLD_MS;
    const canRetry = mine && !pending.stripped && !old;
    const message = sending?.unknown ?? (swap ? LOST_EXCHANGE : LOST_BILL);
    const what = swap ? "exchange" : "bill";
    const cannot = !mine
      ? `${pending.userName} sent this ${what} and got no answer. ${pending.userName} must sign in and try again, or check Bills.`
      : `This ${what} got no answer and can't be sent again. Check Bills to see whether it was saved.`;
    return (
      <Modal title={swap ? "Exchange" : "Take payment"} onClose={close} busy={busy} place="bill">
        <div className="space-y-4">
          <dl className="space-y-1 text-[15px] font-medium text-ink [overflow-wrap:anywhere]">
            <div className="flex flex-wrap justify-between gap-x-3 text-2xl font-bold">
              <dt>{swap ? "New items" : "Total"}</dt>
              <dd className="num">{text(parseMoney(body.seenTotal))}</dd>
            </div>
            {swap && (
              <div className="flex flex-wrap justify-between gap-x-3">
                <dt>Came back</dt>
                <dd className="num">{text(parseMoney(swap.seen.value))}</dd>
              </div>
            )}
            {swap && swap.rest.give !== null && (
              <div className="flex flex-wrap justify-between gap-x-3">
                <dt>{swap.rest.give === "money" ? "To give back" : "To keep as credit"}</dt>
                <dd className="num">{text(parseMoney(swap.seen.give))}</dd>
              </div>
            )}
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
            <p role="status" className="text-[15px] font-medium text-ink">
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
              closeWarning={swap ? CLOSE_WARNING_EXCHANGE : CLOSE_WARNING}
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
                {swap ? "Look at the old bill in Bills first. If no return is there, the exchange was not saved and you must make it again." : "Look in Bills first. If the bill is not there, it was not saved and you must make it again."}
              </p>
              <div className="flex flex-wrap gap-2.5">
                <button type="button" autoFocus onClick={() => setRemoveAsk(false)} className={`${secondaryButton} flex-1`}>
                  Keep it
                </button>
                <button
                  type="button"
                  onClick={() => {
                    changeBill(where, (c) => (c.pending?.body.requestKey === sent.requestKey ? EMPTY_CART : c));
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
  const takeCredit = () =>
    change((p) => (held >= total ? chooseMethod(p, "credit") : { ...chooseMethod(p, "credit"), split: true }));
  const cashShort = !pay.split && cash > 0n && !received.problem && pay.received.trim() !== "" && received.value < cash;

  return (
    <Modal title={exchange && total === 0n ? "Exchange" : "Take payment"} onClose={close} place="bill">
      {/* Fills the panel under its title, so that the foot is at the bottom; with the keyboard open there is room to scroll past it. */}
      <form
        ref={formRef}
        noValidate
        onSubmit={(event) => event.preventDefault()}
        style={keyboard > 0 ? { paddingBottom: keyboard } : undefined}
        // The bottom margins keep the field being typed in clear of the foot.
        className="flex min-h-[calc(100%-3.75rem)] flex-col gap-4 [&_input]:scroll-mb-28 [&_select]:scroll-mb-28 transition-[opacity,translate] duration-200 starting:translate-x-6 starting:opacity-0 motion-reduce:transition-none"
      >
        <p className="flex flex-wrap items-baseline justify-between gap-x-3 text-ink">
          <span className="text-[19px] font-medium">{!exchange ? "Total" : total > 0n ? "To pay" : give > 0n ? "To give" : "Nothing to pay or give"}</span>
          {/* A long amount is written smaller, as on the bill. */}
          <span className={`num ml-auto min-w-0 text-right font-bold leading-tight [overflow-wrap:anywhere] ${text(total).length > 10 ? "text-[36px]" : "text-[48px] min-[1181px]:text-[54px]"}`}>{exchange && total === 0n ? (give > 0n ? text(give) : "") : text(total)}</span>
        </p>
        {rewards?.offer && (
          <p className="flex flex-wrap justify-between gap-x-3 text-[14px] font-medium text-ink">
            <span>{OFFER_NAME[rewards.offer]}</span>
            <span className="num min-w-0 [overflow-wrap:anywhere]">{`−${text(rewards.offerAmount)}`}</span>
          </p>
        )}
        {rewards && rewards.pointsAmount > 0n && (
          <p className="flex flex-wrap justify-between gap-x-3 text-[14px] font-medium text-ink">
            <span>{`Points used (${rewards.used})`}</span>
            <span className="num min-w-0 [overflow-wrap:anywhere]">{`−${text(rewards.pointsAmount)}`}</span>
          </p>
        )}
        {exchange && exchange.onUdhaar > 0n && <p className="text-[14px] font-medium text-ink [overflow-wrap:anywhere]">{`${text(exchange.onUdhaar)} goes back on udhaar.`}</p>}

        {(refusal.message !== "" || takenOff !== null || pointsOff !== null || seen.was !== null || changes.length > 0) && (
          <div role="alert" className="space-y-1 rounded-xl bg-warn-bg px-3 py-2 text-[14px] font-medium text-warn [overflow-wrap:anywhere]">
            {/* The server asks for a discount to be removed: not once it has been. */}
            {refusal.message !== "" && !(takenOff !== null && refusal.message.includes("give discounts")) && <p>{stillEven ? "Prices have changed. Nothing is to be paid or given: you can save it." : refusal.message}</p>}
            {takenOff !== null && <p>{takenOff}</p>}
            {pointsOff !== null && <p>{pointsOff}</p>}
            {[...refusal.points, ...changes].map((line) => (
              <p key={line}>{line}</p>
            ))}
            {seen.was !== null && <p>{`${exchange ? "To pay" : "The total"} was ${text(seen.was)}, now ${text(total)}.`}</p>}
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
        {typeof reading === "object" && reading !== null && (
          <p role="alert" className={box}>
            {reading.stopped}
          </p>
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
              <p className="text-[14px] font-medium text-ink">{`Ask someone who can edit items to add the HSN code of ${refusal.hsn.map((p) => p.name).join(", ")}, or close and make a normal bill.`}</p>
            )}
          </div>
        )}

        {total > 0n && (
          <fieldset className="min-w-0 space-y-3">
            <legend className="mb-2 text-[15px] font-semibold text-ink">How is it paid?</legend>
            {!pay.split ? (
              <>
                <div className="grid auto-cols-fr grid-flow-col gap-1 rounded-control bg-ink/5 p-1">
                  {offered
                    .filter((m) => m !== "credit")
                    .map((m) => {
                      const on = pay.auto === m;
                      // Yellow is udhaar.
                      const look = !on ? "text-ink" : m === "udhaar" ? "bg-warn-bg text-warn" : "bg-primary text-on-primary";
                      return (
                        <button key={m} type="button" aria-pressed={on} onClick={() => change((p) => chooseMethod(p, m))} className={`min-h-12 min-w-0 rounded-segment px-1 text-[15.5px] font-medium [overflow-wrap:anywhere] ${look}`}>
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
                <TextField
                  id="pay-received"
                  label="Cash received"
                  inputMode="decimal"
                  autoComplete="off"
                  value={pay.received}
                  onChange={(v) => change((p) => ({ ...p, received: v }))}
                  error={received.problem}
                  placeholder={amountText(cash)}
                  className="num h-[72px] !rounded-[18px] !px-5 text-[32px] font-semibold aria-invalid:border-danger"
                />
                {/* They only fill the field. */}
                <div role="group" aria-label="Round amounts" className="flex flex-wrap gap-2">
                  {quickAmounts(cash).map((amount) => (
                    <button
                      key={String(amount)}
                      type="button"
                      aria-pressed={!received.problem && received.value === amount}
                      onClick={() => change((p) => ({ ...p, received: amountText(amount) }))}
                      className="press num min-h-[50px] flex-auto rounded-control bg-ink/5 px-3 text-[16.5px] font-semibold text-ink aria-pressed:bg-tint aria-pressed:ring-2 aria-pressed:ring-inset aria-pressed:ring-primary-ink"
                    >
                      {text(amount)}
                    </button>
                  ))}
                </div>
                {!received.problem && pay.received.trim() !== "" && received.value >= cash && (
                  <p role="status" className="flex flex-wrap items-center justify-between gap-x-3 dark-panel rounded-[18px] px-5 py-3">
                    <span className="text-base font-medium">Give back</span> <span className="num ml-auto min-w-0 text-[34px] font-bold [overflow-wrap:anywhere]">{text(received.value - cash)}</span>
                  </p>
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
                    <p className="text-[14px] font-medium text-ink">{`${text(letGo)} will be let go. It will not be collected.`}</p>
                    <TextField id="pay-note" label="Reason (optional)" maxLength={200} autoComplete="off" value={pay.note} onChange={(note) => setPay((p) => ({ ...p, note }))} />
                    <button type="button" onClick={() => change((p) => ({ ...p, letGo: null }))} className={secondaryButton}>
                      Undo
                    </button>
                  </>
                ) : (
                  <>
                    <p className="text-[14px] font-medium text-ink">{`${text(missing)} is not paid.`}</p>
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
              <button type="button" onClick={() => change((p) => ({ ...p, split: true }))} className="min-h-11 text-[14px] text-link">
                Split or pay part
              </button>
            )}
          </fieldset>
        )}

        {give > 0n && allowed.length > 0 && (
          <fieldset className="min-w-0 space-y-2">
            <legend className="mb-2 text-[15px] font-semibold text-ink">What happens to the money?</legend>
            {allowed.map((g) => (
              <label key={g} className={radioRow}>
                <input
                  type="radio"
                  name="give"
                  className={radio}
                  checked={back === g}
                  onChange={() => {
                    setWanted(g);
                    setProblem(null);
                  }}
                />
                {g === "money" ? `Give ${text(give)} back` : `Keep ${text(give)} as credit`}
              </label>
            ))}
          </fieldset>
        )}
        {give > 0n && back === "money" && (
          <fieldset className="min-w-0">
            <legend className="mb-2 text-[15px] font-semibold text-ink">Give it back by</legend>
            <div className="grid grid-cols-3 gap-2">
              {WAYS.map(([value, label]) => (
                <label key={value} className={`${radioRow} justify-center !gap-2 !px-2`}>
                  <input
                    type="radio"
                    name="way"
                    className={radio}
                    checked={way === value}
                    onChange={() => {
                      setWay(value);
                      setProblem(null);
                    }}
                  />
                  {label}
                </label>
              ))}
            </div>
          </fieldset>
        )}

        {udhaar > 0n && account !== null && <p className="num text-[15px] font-medium text-ink [overflow-wrap:anywhere]">{`Will owe ${text(account.balance + credit + udhaar > 0n ? account.balance + credit + udhaar : 0n)}`}</p>}

        {overLimit !== null && problem !== overLimit && <p className={box}>{overLimit}</p>}

        {waitingUdhaar && total !== 0n && <p role="status" className="text-[14px] font-medium text-ink">{"Udhaar needs the customer's phone number and name."}</p>}
        <CustomerField
          value={customer}
          onChange={setCustomer}
          onAccount={onAccount}
          startOpen={focusPhone}
          rewards={rewards && rates && points()}
          account={account}
          kind={kind}
          stateCode={settings.stateCode}
          currency={currency}
          offersUdhaar={mayUdhaar}
          required={refusal.required}
          again={again}
          fixed={accountKind === "live"}
        />

        <div style={keyboard > 0 ? { bottom: keyboard - 20 } : undefined} className="sticky -bottom-5 -mx-5 -mb-5 mt-auto space-y-2 border-t border-line-soft bg-panel px-5 py-3 lg:bg-surface">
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
          <button ref={saveRef} type="button" aria-disabled={why() !== null} aria-label={saveLabel} onClick={(event) => !tooSoon(event, settledAt) && save()} className={`${primaryButton} min-h-14 w-full flex-wrap text-[18.5px] aria-disabled:opacity-60`}>
            <span>{saveLabel}</span>
            <span aria-hidden className="num min-w-0 [overflow-wrap:anywhere]">
              {formatMoney(total) === "0.00" ? "" : `· ${text(total)}`}
            </span>
          </button>
        </div>
      </form>
    </Modal>
  );
}
