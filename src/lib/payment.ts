// Paying a bill: how the total is split over the ways of payment, the request that says so, and sending it. All sums
// are bigint paise.
import { create } from "zustand";
import { ApiError, api } from "@/lib/api.ts";
import { useBranch } from "@/lib/branch-store.ts";
import { barcodeProblem, normalizedQty } from "@/lib/stock-form.ts";
import { moneyText } from "@/lib/money.ts";
import { toast } from "@/lib/ui-store.ts";
import { phoneInput } from "@/shared/customer-schemas.ts";
import type { BillBody, BillDetail } from "@/shared/billing-schemas.ts";
import { formatMoney, formatQty, parseMoney } from "@/shared/decimal.ts";
import type { ErrorCode } from "@/shared/errors.ts";
import type { ExchangeAnswer, ExchangeBody, ReturnDetail } from "@/shared/return-schemas.ts";
import { EMPTY_CART, billKindOf, billParts, cartTotals, exchangeFigures, linePrice, loyaltyFigures, type BillSettings, type Cart, type CartDiscount } from "./cart.ts";
import { billKey, changeBill, dropStored, syncBill, useBills, type Where } from "./held-bills.ts";

export { billKey };

export const METHODS = ["cash", "upi", "card", "udhaar", "credit"] as const;
export type Method = (typeof METHODS)[number];
export const METHOD_NAME: Record<Method, string> = { cash: "Cash", upi: "UPI", card: "Card", udhaar: "Udhaar", credit: "Credit" };

// `auto` is the method that takes whatever the typed ones leave. `letGo` is the shortfall the person agreed to lose.
export type Pay = { split: boolean; methods: Method[]; typed: Partial<Record<Method, string>>; auto: Method | null; received: string; letGo: bigint | null; note: string };
export const startPay = (method: Method): Pay => ({ split: false, methods: [method], typed: {}, auto: method, received: "", letGo: null, note: "" });

/** What a typed amount is in paise, or what is wrong with it. An empty field is nothing. */
export function readAmount(text: string): { value: bigint; problem: string | null } {
  const t = text.trim();
  if (t === "") return { value: 0n, problem: null };
  if (barcodeProblem(t) !== null) return { value: 0n, problem: "That looks like a barcode. Enter the amount again." };
  try {
    return { value: parseMoney(t), problem: null };
  } catch {
    return { value: 0n, problem: "Enter an amount such as 500 or 499.50." };
  }
}

export type Amounts = {
  amounts: Partial<Record<Method, bigint>>;
  problems: Partial<Record<Method, string>>;
  missing: bigint;
  over: bigint;
};

export function amountsOf(pay: Pay, total: bigint, caps: { credit: bigint }): Amounts {
  const amounts: Amounts["amounts"] = {};
  const problems: Amounts["problems"] = {};
  let others = 0n;
  for (const m of pay.methods) {
    if (m === pay.auto) continue;
    const read = readAmount(pay.typed[m] ?? "");
    if (read.problem) problems[m] = read.problem;
    amounts[m] = read.value;
    others += read.value;
  }
  if (pay.auto !== null && pay.methods.includes(pay.auto)) {
    let rest = total > others ? total - others : 0n;
    if (pay.auto === "credit" && rest > caps.credit) rest = caps.credit;
    amounts[pay.auto] = rest;
    others += rest;
  }
  return { amounts, problems, missing: total > others ? total - others : 0n, over: others > total ? others - total : 0n };
}

export const amountText = (paise: bigint) => formatMoney(paise).replace(/\.00$/, "");

// The round amounts a customer is likely to hand over: the next ₹100, ₹500 and ₹2,000 above what is to be paid.
export const quickAmounts = (toPay: bigint): bigint[] => (toPay > 0n ? [...new Set([10000n, 50000n, 200000n].map((note) => (toPay / note + 1n) * note))] : []);

// "Save bill" lies where "Take payment" was, and "New bill" where "Save bill" was: the second click of a double click or
// tap is not meant for them. A keyboard's click (detail 0) counts at once.
export const tooSoon = (event: { detail: number }, openedAt: number) => event.detail > 0 && Date.now() - openedAt < 600;

export const chooseMethod = (pay: Pay, method: Method): Pay => ({ ...startPay(method), received: method === "cash" ? pay.received : "" });

// The new method takes what is left; the one that held it keeps its amount until it is changed.
export function addMethod(pay: Pay, method: Method, now: Amounts): Pay {
  const typed = { ...pay.typed };
  delete typed[method];
  if (pay.auto !== null) typed[pay.auto] = amountText(now.amounts[pay.auto] ?? 0n);
  return { ...pay, split: true, methods: [...pay.methods.filter((m) => m !== method), method], typed, auto: method, letGo: null };
}

export function removeMethod(pay: Pay, method: Method): Pay {
  const typed = { ...pay.typed };
  delete typed[method];
  return { ...pay, methods: pay.methods.filter((m) => m !== method), typed, auto: pay.auto === method ? null : pay.auto, letGo: null };
}

export const typeAmount = (pay: Pay, method: Method, text: string): Pay => ({
  ...pay,
  typed: { ...pay.typed, [method]: text },
  auto: pay.auto === method ? null : pay.auto,
  letGo: null,
});

// The total is another one: the ways of payment stay, the amounts are chosen again.
export const clearAmounts = (pay: Pay): Pay => ({ ...pay, typed: {}, auto: null, received: "", letGo: null });

const discountBody = (d: CartDiscount) => (d && d.value > 0n ? { kind: d.kind, value: formatMoney(d.value) } : null);

export function billBodyOf(
  cart: Cart,
  settings: BillSettings,
  pay: { amounts: Amounts["amounts"]; received: string; letGo: bigint | null; note: string; requestKey: string },
): BillBody {
  const kind = billKindOf(cart, settings);
  const c = cart.customer;
  const gst = kind === "gst";
  const customer = c && {
    ...(c.phone.trim() !== "" && { phone: c.phone.trim() }),
    name: c.name.trim(),
    gstin: kind === "normal" ? "" : c.gstin.trim().toUpperCase(),
    placeOfSupply: gst ? c.placeOfSupply : "",
    address: kind === "normal" ? "" : c.address.trim(),
  };
  const payments: BillBody["payments"] = {};
  for (const m of METHODS) if ((pay.amounts[m] ?? 0n) > 0n) payments[m] = formatMoney(pay.amounts[m]!);
  const received = readAmount(pay.received);
  const rewards = loyaltyFigures(cart, settings);
  return {
    requestKey: pay.requestKey,
    kind,
    // One line of the screen is two of the bill where only part of it is a swap.
    lines: billParts(cart, settings).map(({ line: l, qty, swapOf }) => ({
      variantId: l.variantId,
      inPieces: l.inPieces,
      qty: cart.exchange ? formatQty(qty) : normalizedQty(l.qty),
      discount: swapOf === undefined ? discountBody(l.discount) : null,
      ...(l.row.asksPrice && { typedPrice: formatMoney(linePrice(l) ?? 0n) }),
      seen: { price: formatMoney(l.row.asksPrice ? 0n : (linePrice(l) ?? 0n)), gstRate: l.row.gstRate },
      ...(swapOf !== undefined && { swapOf }),
    })),
    discount: discountBody(cart.discount),
    customer: customer && (customer.phone || customer.name || customer.gstin || customer.address) ? customer : null,
    payments,
    ...(payments.cash !== undefined && pay.received.trim() !== "" && { cashReceived: formatMoney(received.value) }),
    ...(pay.letGo !== null && { letGo: { note: pay.note.trim() } }),
    ...(rewards && rewards.asked > 0 && { points: rewards.asked }),
    seenTotal: formatMoney(cartTotals(cart, settings).total),
    seen: { pricesIncludeGst: settings.pricesIncludeGst, roundBills: settings.roundBills, ...(settings.loyalty && { offer: rewards?.offer ?? null }) },
  };
}

// An exchange: what comes back, the new bill with what came off udhaar put back on it, and what happens to money left.
export function exchangeBodyOf(
  cart: Cart,
  settings: BillSettings,
  pay: Parameters<typeof billBodyOf>[2] & { give: "money" | "credit" | null; method: "cash" | "upi" | "card" | null },
): ExchangeBody {
  const f = exchangeFigures(cart, settings)!;
  const { back, reason, outsideRules } = cart.exchange!;
  const udhaar = (pay.amounts.udhaar ?? 0n) + f.onUdhaar;
  const { requestKey, ...bill } = billBodyOf(cart, settings, { ...pay, amounts: { ...pay.amounts, udhaar } });
  const give = f.give > 0n ? pay.give : null;
  return {
    requestKey,
    back: { lines: back, reason, outsideRules },
    bill,
    rest: { give, ...(give === "money" && { method: pay.method! }) },
    seen: { value: formatMoney(f.value), lowered: formatMoney(f.lowered), used: formatMoney(f.used), give: formatMoney(f.give), returns: cart.exchange!.state.returns.length },
  };
}

// How much more the new items must be worth, where nothing can be handed back or kept; null when that is no matter.
export function shortfall(cart: Cart, figures: { give: bigint } | null): bigint | null {
  const ways = cart.exchange?.state.ways;
  return figures && figures.give > 0n && ways && !ways.money && !ways.credit ? figures.give : null;
}

export const isExchange = (body: BillBody | ExchangeBody): body is ExchangeBody => "back" in body;
export const billPart = (body: BillBody | ExchangeBody) => (isExchange(body) ? body.bill : body);

export const phoneOf = (text: string): string | null => phoneInput.safeParse(text).data ?? null;

export const money = (paise: bigint, currency: string) => moneyText(formatMoney(paise), currency);

// ─── The method used last on this device ────────────────────────────────────

export const METHOD_KEY = "vyom-pay-method";
export function lastMethod(): Method {
  try {
    const stored = localStorage.getItem(METHOD_KEY);
    return stored === "upi" || stored === "card" ? stored : "cash";
  } catch {
    return "cash";
  }
}
function rememberMethod(body: BillBody | ExchangeBody): void {
  const used = Object.keys(billPart(body).payments);
  if (used.length !== 1) return;
  try {
    localStorage.setItem(METHOD_KEY, used[0]!);
  } catch {
    // Not remembered; cash next time.
  }
}

// ─── Sending ────────────────────────────────────────────────────────────────

export const ELSEWHERE = "This bill was changed or paid in another tab. This is how it stands now. Check it before you take money.";

// What is happening to the bill of a branch. It lives outside the screen, so an answer that arrives after the screen
// was left still finds its place.
// `stays`: the sold bill is still in this device's storage.
// `stuck`: a repeat was refused in a way that does not show whether the first try was saved.
// `returned`: the return of an exchange, saved with `done`. `held`: a bill was set aside for it, and is under Held.
export type Sending = { sending?: boolean; done?: BillDetail; returned?: ReturnDetail; held?: boolean; stays?: boolean; refused?: ApiError; unknown?: string; stuck?: boolean };
export const useSend = create<{ byKey: Record<string, Sending> }>(() => ({ byKey: {} }));
export const setSend = (key: string, state: Sending | null) =>
  useSend.setState((s) => {
    const byKey = { ...s.byKey };
    if (state === null) delete byKey[key];
    else byKey[key] = state;
    return { byKey };
  });

export const LOST_BILL = "This bill got no answer, so it may or may not have been saved. Press Try again. It won't be made twice.";
export const LOST_EXCHANGE = "This exchange got no answer, so it may or may not have been saved. Press Try again. It won't be made twice.";
// Refusals the server gives only after it has looked for the request's key, so they show that no earlier try was saved.
const AFTER_KEY_CHECK: ErrorCode[] = ["PRICE_CHANGED", "HSN_MISSING", "NOT_ENOUGH_STOCK", "CREDIT_LIMIT", "NOT_ENOUGH_CREDIT", "VALIDATION", "NOT_ENOUGH_POINTS", "NOT_FOUND", "RETURN_CHANGED", "RETURN_NOT_ALLOWED"];

// Sends the pending bill of `where`, which must already be kept with it. On success the bill is emptied, once. A refusal
// that shows nothing was saved frees the bill; anything else keeps the request, to be sent again as it is.
export async function sendBill(where: Where, retry: boolean): Promise<void> {
  const key = billKey(where);
  // Another tab may have settled it, or sent another: then nothing goes from here.
  if (syncBill(where)) return;
  const pending = useBills.getState().bills[key]?.pending;
  if (!pending || useSend.getState().byKey[key]?.sending) return;
  if (useBranch.getState().activeBranchId !== where.branchId) return;
  const same = (cart: Cart) => cart.pending?.body.requestKey === pending.body.requestKey;
  const exchange = isExchange(pending.body) ? useBills.getState().bills[key]!.exchange : undefined;
  // Without the bill it takes back from there is nowhere to send it.
  if (isExchange(pending.body) && !exchange) return;
  setSend(key, { sending: true });
  // Before the answer: a refusal may come after a reload, and the payment step then starts with the way that was sent.
  rememberMethod(pending.body);
  try {
    let done: { bill?: BillDetail | null; returned?: ReturnDetail };
    if (exchange) {
      const made = await api<ExchangeAnswer | null>("POST", `/bills/${exchange.state.billId}/exchange`, pending.body);
      done = made?.return?.number ? { bill: made.bill, returned: made.return } : {};
    } else done = { bill: await api<BillDetail | null>("POST", "/bills", pending.body) };
    // An answer that can't be read is a lost one.
    if (!done.bill?.number) throw new Error("no bill");
    const stays = !changeBill(where, (c) => (same(c) ? EMPTY_CART : c)) && !dropStored(where);
    setSend(key, { done: done.bill, returned: done.returned, held: exchange?.heldFirst, stays });
  } catch (failure) {
    const unknown = !(failure instanceof ApiError) || failure.code === "INTERNAL" || failure.code === "BUSY";
    if (!unknown && (!retry || (AFTER_KEY_CHECK.includes(failure.code) && failure.status !== 408))) {
      changeBill(where, (c) => (same(c) ? { ...c, pending: null } : c));
      setSend(key, { refused: failure });
    } else {
      const lost = exchange ? LOST_EXCHANGE : LOST_BILL;
      setSend(key, { unknown: failure instanceof ApiError && failure.code !== "INTERNAL" ? failure.message : lost, stuck: !unknown });
    }
    // Nobody may be looking at this bill's screen any more.
    if (useBranch.getState().activeBranchId !== where.branchId) toast("A bill of another branch needs attention. Switch back to that branch and check it.", "error");
  }
}
