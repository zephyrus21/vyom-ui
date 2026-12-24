// Bills kept in this browser, per shop and branch: the one being made, and those set aside. Anything stored that can't be
// read (broken, another shop's, another version) is passed over without a word.
import { create } from "zustand";
import { z } from "zod";
import { billKind, discountKind } from "@/shared/bill-schemas.ts";
import { billingProduct, MAX_BILL_LINES, type BillBody } from "@/shared/billing-schemas.ts";
import { formatMoney, parseMoney } from "@/shared/decimal.ts";
import { returnBody, returnState, type ExchangeBody } from "@/shared/return-schemas.ts";
import { occasion } from "@/shared/customer-schemas.ts";
import { EMPTY_CART, exchangeCart, type Cart, type Exchange } from "./cart.ts";

export const MAX_HELD = 20;
const PREFIX = "vyom-bill:";
const VERSION = 1;

export type Where = { shopId: string; branchId: string };
export type HeldBill = { id: string; at: number; cart: Cart };

const discount = z
  .object({ kind: discountKind, value: z.string().regex(/^[0-9]+\.[0-9]{2}$/) })
  .nullable()
  .transform((d) => (d ? { kind: d.kind, value: parseMoney(d.value) } : null));
const cartShape = z.object({
  lines: z
    .array(
      z.object({
        key: z.string(),
        row: billingProduct.refine((r) => r.variants.length > 0),
        variantId: z.string(),
        inPieces: z.boolean(),
        qty: z.string(),
        discount,
        typedPrice: z.string().nullable(),
      }),
    )
    .max(MAX_BILL_LINES),
  discount,
  customer: z.object({ phone: z.string(), name: z.string(), gstin: z.string(), placeOfSupply: z.string(), address: z.string(), known: z.boolean().optional() }).nullable(),
  kind: billKind.nullable(),
  loyalty: z.object({ phone: z.string(), points: z.int(), offer: occasion.nullable(), use: z.string(), unread: z.boolean().optional() }).optional(),
  exchange: z.object({ state: returnState, back: returnBody.shape.lines, reason: z.string(), outsideRules: z.boolean(), heldFirst: z.boolean() }).optional(),
  // Kept word for word: it must be sent again exactly as it was.
  pending: z
    .object({
      body: z.custom<BillBody | ExchangeBody>((b) => typeof (b as { requestKey?: unknown } | null)?.requestKey === "string"),
      at: z.number(),
      userId: z.string(),
      userName: z.string(),
      stripped: z.boolean().optional(),
    })
    .nullable()
    .optional(),
});
const heldShape = z.object({ id: z.string(), at: z.number(), cart: cartShape });

const keyOf = (w: Where) => `${PREFIX}v${VERSION}:${w.shopId}:${w.branchId}`;
// bigint is only ever a discount's value here.
const toText = (data: unknown) => JSON.stringify(data, (_, v: unknown) => (typeof v === "bigint" ? formatMoney(v) : v));

type Stored = { current: Cart | null; held: HeldBill[] };
function read(w: Where): Stored {
  const empty: Stored = { current: null, held: [] };
  try {
    const data = JSON.parse(localStorage.getItem(keyOf(w)) ?? "null") as { v?: unknown; shopId?: unknown; branchId?: unknown; current?: unknown; held?: unknown } | null;
    if (data?.v !== VERSION || data.shopId !== w.shopId || data.branchId !== w.branchId) return empty;
    const current = cartShape.safeParse(data.current);
    const held = (Array.isArray(data.held) ? data.held : []).flatMap((h) => heldShape.safeParse(h).data ?? []);
    return { current: current.success ? current.data : null, held };
  } catch {
    return empty;
  }
}

// False when the storage is full or blocked; what was stored before then stays.
function write(w: Where, data: Stored): boolean {
  try {
    localStorage.setItem(keyOf(w), toText({ v: VERSION, shopId: w.shopId, branchId: w.branchId, ...data }));
    return true;
  } catch {
    return false;
  }
}

export const heldBills = {
  list: (w: Where): HeldBill[] => read(w).held,
  hold(w: Where, cart: Cart): "ok" | "full" | "failed" {
    const data = read(w);
    if (data.held.length >= MAX_HELD) return "full";
    const bill = { id: crypto.randomUUID(), at: Date.now(), cart };
    return write(w, { ...data, held: [bill, ...data.held] }) ? "ok" : "failed";
  },
  take(w: Where, id: string): Cart | null {
    const data = read(w);
    const found = data.held.find((h) => h.id === id);
    if (!found) return null;
    return write(w, { ...data, held: data.held.filter((h) => h !== found) }) ? found.cart : null;
  },
  remove(w: Where, id: string): boolean {
    const data = read(w);
    return write(w, { ...data, held: data.held.filter((h) => h.id !== id) });
  },
  saveCurrent: (w: Where, cart: Cart): boolean => write(w, { ...read(w), current: cart }),
};

// The bills being made, as the screen holds them. Storage is the truth, for every tab: memory only goes ahead of it
// while a write fails, and gives way as soon as what is stored is something else. `outside` counts, per bill, the times
// that happened. A change still arrives when the screen has been left.
type Bills = { bills: Record<string, Cart>; unsaved: boolean; outside: Record<string, number> };
export const useBills = create<Bills>(() => ({ bills: {}, unsaved: false, outside: {} }));

export const billKey = keyOf;

// What was stored when memory last matched it.
const seen = new Map<string, string>();
const storedText = (w: Where) => toText(read(w).current);

/** Takes in what is stored, if it is not what memory was built on. True when that replaced a bill held in memory. */
export function syncBill(w: Where): boolean {
  const key = keyOf(w);
  const now = storedText(w);
  const known = useBills.getState().bills[key];
  if (known !== undefined && seen.get(key) === now) return false;
  seen.set(key, now);
  useBills.setState((s) => ({
    bills: { ...s.bills, [key]: read(w).current ?? EMPTY_CART },
    ...(known !== undefined && { unsaved: false, outside: { ...s.outside, [key]: (s.outside[key] ?? 0) + 1 } }),
  }));
  return known !== undefined;
}

// Here, not in a screen: it must also hear about bills whose screen has been left.
if (typeof window !== "undefined") {
  window.addEventListener("storage", (event) => {
    for (const key of Object.keys(useBills.getState().bills)) {
      const [shopId, branchId] = key.split(":").slice(2) as [string, string];
      if (event.key === null || event.key === key) syncBill({ shopId, branchId });
    }
  });
}

/** False when the changed bill could not be stored. */
export function changeBill(w: Where, change: (cart: Cart) => Cart): boolean {
  syncBill(w);
  const key = keyOf(w);
  const before = useBills.getState().bills[key]!;
  const next = change(before);
  if (next === before) return true;
  const saved = heldBills.saveCurrent(w, next);
  seen.set(key, storedText(w));
  useBills.setState((s) => ({ bills: { ...s.bills, [key]: next }, unsaved: !saved }));
  return saved;
}

/**
 * Puts an exchange on the screen of `where`, holding the bill in progress first. Nothing changes unless it says "ok".
 * "open": an exchange is there already. "pending": a payment got no answer. "full": no more bills can be held.
 */
export function startExchange(w: Where, exchange: Omit<Exchange, "heldFirst">): "ok" | "open" | "pending" | "full" | "failed" {
  syncBill(w);
  const before = useBills.getState().bills[keyOf(w)]!;
  if (before.pending) return "pending";
  if (before.exchange) return "open";
  const busy = before.lines.length > 0 || before.customer !== null;
  if (busy) {
    const held = heldBills.hold(w, before);
    if (held !== "ok") return held;
  }
  // Unstored, it stays in memory and the screen says so.
  changeBill(w, () => exchangeCart({ ...exchange, heldFirst: busy }));
  return "ok";
}

/**
 * For a sold bill that could not be written over: the whole entry goes, so that it does not come back at a reload.
 * The held bills are written again if the storage lets them. False when it stays.
 */
export function dropStored(w: Where): boolean {
  const { held } = read(w);
  try {
    localStorage.removeItem(keyOf(w));
  } catch {
    return false;
  }
  if (held.length > 0) write(w, { current: null, held });
  seen.set(keyOf(w), storedText(w));
  useBills.setState({ unsaved: false });
  return true;
}

// At sign-out: the bills stay, their customers do not, so the next person at this device reads no names.
export function forgetCustomers(): void {
  useBills.setState({ bills: {}, unsaved: false });
  try {
    for (const key of Object.keys(localStorage).filter((k) => k.startsWith(PREFIX))) {
      const [shopId, branchId] = key.split(":").slice(2) as [string, string];
      const data = read({ shopId, branchId });
      // An exchange is its starter's own: the next person does not get it. One that was sent and has no answer stays,
      // without names, so that it is not lost sight of.
      const forget = ({ pending, exchange, loyalty: _, ...cart }: Cart): Cart => {
        if (exchange && !pending) return EMPTY_CART;
        const body = pending && ("back" in pending.body ? pending.body.bill : pending.body);
        const blank = pending && ("back" in pending.body ? { ...pending.body, back: { ...pending.body.back, reason: "" }, bill: { ...pending.body.bill, customer: null } } : { ...pending.body, customer: null });
        return {
          ...cart,
          customer: null,
          ...(exchange && { exchange: { ...exchange, reason: "", state: { ...exchange.state, customerName: "", customerPhone: "", customerGstin: "", customerAddress: "" } } }),
          ...(pending && { pending: body!.customer ? { ...pending, stripped: true, body: blank! } : pending }),
        };
      };
      // What can't be read can't be cleaned, so it goes.
      if (key !== keyOf({ shopId, branchId }) || !write({ shopId, branchId }, { current: data.current && forget(data.current), held: data.held.map((h) => ({ ...h, cart: forget(h.cart) })) })) {
        localStorage.removeItem(key);
      }
    }
  } catch {
    // A blocked storage has nothing that can be read.
  }
}
