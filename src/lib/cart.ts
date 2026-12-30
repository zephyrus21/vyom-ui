// The bill being made: its lines and what can be said about them before the server sees it. Pure functions; every sum
// comes from shared/bill-math.ts. Money and quantities are bigint here and decimal text where they are stored.
import { amountProblem, variantLabel } from "@/lib/stock-form.ts";
import { moneyText } from "@/lib/money.ts";
import { billPointsOf, figuresOf } from "@/lib/return-form.ts";
import { billTotals, type BillKind, type Discount, type LineOut } from "@/shared/bill-math.ts";
import { kindsFor } from "@/shared/bill-schemas.ts";
import { MAX_BILL_LINES, type BillBody, type BillingProduct } from "@/shared/billing-schemas.ts";
import { formatMoney, formatQty, parseMoney, parseQty } from "@/shared/decimal.ts";
import { pointsFor, pointsValue, returnPoints, type LoyaltySettings, type Occasion } from "@/shared/loyalty.ts";
import { phoneInput } from "@/shared/customer-schemas.ts";
import type { ExchangeBody, ReturnBody, ReturnState } from "@/shared/return-schemas.ts";
import { carriedShort, settle, swapFigures } from "@/shared/returns.ts";
import { stockText } from "@/shared/stock-rules.ts";

export type CartDiscount = Discount;
// `known`: the name came from the shop's record of this phone number.
export type CartCustomer = { phone: string; name: string; gstin: string; placeOfSupply: string; address: string; known?: boolean } | null;
// A bill that was sent and has no answer yet. It is kept with the bill, so that it can only be sent again as it is.
// `stripped`: its customer was forgotten at sign-out, so it can't be sent again.
export type Pending = { body: BillBody | ExchangeBody; at: number; userId: string; userName: string; stripped?: boolean };
// `row` is the product as last seen, holding only this line's variant.
export type CartLine = { key: string; row: BillingProduct; variantId: string; inPieces: boolean; qty: string; discount: Discount; typedPrice: string | null };
// Goods coming back, whose value pays towards this bill. `heldFirst`: a bill was held to make room for it.
export type Exchange = { state: ReturnState; back: ReturnBody["lines"]; reason: string; outsideRules: boolean; heldFirst: boolean };
// What the shop's record of `phone` said of points and offer, and the points typed to be used.
// `unread`: taken back from the held bills, and the number not read again yet. Nothing of it is shown or used till then.
export type CartLoyalty = { phone: string; points: number; offer: Occasion | null; use: string; unread?: boolean };
export type Cart = { lines: CartLine[]; discount: Discount; customer: CartCustomer; kind: BillKind | null; pending?: Pending | null; exchange?: Exchange; loyalty?: CartLoyalty };
// The shop's and branch's settings a bill is worked out with.
// `loyalty`: the shop's rates, only while it is on.
export type BillSettings = { pricesIncludeGst: boolean; roundBills: boolean; sellWithoutStock: boolean; kinds: BillKind[]; stateCode: string; loyalty?: LoyaltySettings };
export type Unit = { name: string; allowsDecimals: boolean };

export const EMPTY_CART: Cart = { lines: [], discount: null, customer: null, kind: null };

export { kindsFor };

export const billKindOf = (c: Cart, s: BillSettings): BillKind => (c.kind !== null && s.kinds.includes(c.kind) ? c.kind : s.kinds[0]!);

export const variantOf = (l: CartLine) => l.row.variants.find((v) => v.id === l.variantId) ?? l.row.variants[0]!;
export const lineName = (l: CartLine) => {
  const label = variantLabel(variantOf(l).optionValues);
  return label ? `${l.row.name} · ${label}` : l.row.name;
};
export const lineUnit = (l: CartLine) => (l.inPieces ? (l.row.pieceUnitName ?? l.row.unitName) : l.row.unitName);

const read = (parse: (text: string) => bigint, text: string): bigint | null => {
  try {
    return parse(text.trim());
  } catch {
    return null;
  }
};

// The quantity in thousandths, or null while what is typed is not one.
export function qtyOf(l: CartLine): bigint | null {
  const q = read(parseQty, l.qty);
  return q !== null && q > 0n && !/^\d{8,}/.test(l.qty.trim()) ? q : null;
}

// The price of one of what is sold, in paise; null while a price has to be typed.
export function linePrice(l: CartLine): bigint | null {
  if (l.row.asksPrice) {
    const typed = l.typedPrice === null ? null : read(parseMoney, l.typedPrice);
    return typed !== null && typed > 0n ? typed : null;
  }
  const v = variantOf(l);
  return parseMoney((l.inPieces ? v.piecePrice : null) ?? v.price);
}

export function qtyProblem(l: CartLine, units: Unit[]): string | null {
  const name = lineUnit(l);
  const unit = units.find((u) => u.name === name);
  return amountProblem(l.qty, { unit: name, wholeUnit: unit !== undefined && !unit.allowsDecimals, pieces: null });
}
export const priceProblem = (l: CartLine): string | null => (linePrice(l) === null ? "Enter the price, above zero." : null);

/** "7 items": how many there are, or, where something is weighed or measured, how many lines. */
export function itemsText(lines: CartLine[]): string {
  const all = lines.map(qtyOf);
  const n = all.every((q) => q !== null && q % 1_000n === 0n) ? Number(all.reduce<bigint>((sum, q) => sum + (q ?? 0n), 0n) / 1_000n) : lines.length;
  return n === 1 ? "1 item" : `${n} items`;
}

// − and + on a line. It never goes to nothing: − at the last one takes the line off instead.
export function stepQty(qty: string, by: 1 | -1): string {
  const q = read(parseQty, qty);
  if (q === null || q <= 0n) return "1";
  const next = q + BigInt(by) * 1_000n;
  return next > 0n ? formatQty(next) : qty;
}

export const setLine = (c: Cart, key: string, patch: Partial<CartLine>): Cart => ({ ...c, lines: c.lines.map((l) => (l.key === key ? { ...l, ...patch } : l)) });
// A bill with no line left has no discount: the next bill starts at full price.
export const removeLine = (c: Cart, key: string): Cart => {
  const lines = c.lines.filter((l) => l.key !== key);
  return { ...c, lines, discount: lines.length === 0 ? null : c.discount };
};
export const restoreLine = (c: Cart, line: CartLine, index: number): Cart =>
  c.lines.length >= MAX_BILL_LINES || c.lines.some((l) => l.key === line.key) ? c : { ...c, lines: [...c.lines.slice(0, index), line, ...c.lines.slice(index)] };

// The line a scan or a tap of this variant adds to: the same variant counted in packs or units.
export const lineFor = (c: Cart, variantId: string) => c.lines.find((l) => l.variantId === variantId && !l.inPieces);

const only = (row: BillingProduct, variantId: string): BillingProduct => ({ ...row, variants: row.variants.filter((v) => v.id === variantId) });

// One more of this variant. The product's lines take the figures just read; the caller says what changed (refresh).
export function addItem(c: Cart, row: BillingProduct, variantId: string, o: { qty?: string; inPieces?: boolean } = {}): Cart {
  const { qty = "1", inPieces = false } = o;
  const lines = c.lines.map((l) => (l.row.id === row.id && row.variants.some((v) => v.id === l.variantId) ? { ...l, row: only(row, l.variantId) } : l));
  // A product whose price is typed at billing gets a line of its own each time: each repair has its own price.
  const same = row.asksPrice ? undefined : lines.find((l) => l.variantId === variantId && l.inPieces === inPieces);
  if (same) {
    // A number of pieces asked for is added to what is there; a plain scan or tap adds one.
    const had = o.qty === undefined ? null : read(parseQty, same.qty);
    // To a quantity that is empty or no number, the pieces asked for are what there is.
    const next = o.qty === undefined ? stepQty(same.qty, 1) : had === null || had <= 0n ? qty : formatQty(had + parseQty(qty));
    return setLine({ ...c, lines }, same.key, { qty: next });
  }
  if (lines.length >= MAX_BILL_LINES) return c;
  const line: CartLine = { key: crypto.randomUUID(), row: only(row, variantId), variantId, inPieces, qty, discount: null, typedPrice: null };
  return { ...c, lines: [...lines, line] };
}

// The bill's customer account takes the new bill; a deleted one's name is not offered again. What the old bill says
// about tax is taken over, so that a swap keeps it.
export function exchangeCart(exchange: Exchange): Cart {
  const s = exchange.state;
  const named = s.account !== "deleted";
  const customer = {
    phone: named ? s.customerPhone : "",
    name: named ? s.customerName : "",
    gstin: s.customerGstin,
    placeOfSupply: s.placeOfSupply,
    address: s.customerAddress,
    ...(s.account === "live" && s.customerName && { known: true }),
  };
  const empty = !customer.phone && !customer.name && !customer.gstin && !customer.placeOfSupply && !customer.address;
  return { ...EMPTY_CART, kind: s.kind, customer: empty ? null : customer, exchange };
}

// As the server reads them: an exchange's new bill takes the old bill's where the form leaves them empty, but not for
// another phone number, which is another person.
const gstinOf = (c: Cart) => {
  const old = c.exchange?.state;
  const same = !old || old.account === "live" || !c.customer?.phone.trim() || c.customer.phone.trim() === old.customerPhone;
  return c.customer?.gstin.trim().toUpperCase() || (same ? (old?.customerGstin ?? "") : "");
};
const placeOf = (c: Cart, s: BillSettings) => c.customer?.placeOfSupply || c.customer?.gstin.slice(0, 2) || c.exchange?.state.placeOfSupply || s.stateCode;

// A line of the request: a line of the screen, or the part of it that is a swap for one line of the old bill.
export type Part = { line: CartLine; i: number; qty: bigint; swapOf?: number; fixed?: LineOut };

// Which parts of an exchange's bill are swaps: the same product, sold the same way at the price it has today, up to the
// quantity that came back. They cost what was paid for what came back; the rest goes at today's price.
export function billParts(c: Cart, s: BillSettings): Part[] {
  const ex = c.exchange;
  const kind = billKindOf(c, s);
  // A swap copies the old tax, so kind, place of supply and GSTIN must be the old bill's.
  const same = ex !== undefined && kind === ex.state.kind && (kind !== "gst" || (placeOf(c, s) === ex.state.placeOfSupply && gstinOf(c) === ex.state.customerGstin));
  const sold = same ? figuresOf(ex.state, []).bill.lines : [];
  const taken = new Map<number, bigint>();
  return c.lines.flatMap((line, i) => {
    const price = linePrice(line);
    let rest = price === null ? 0n : (qtyOf(line) ?? 0n);
    const parts: Part[] = [];
    if (same && !line.row.asksPrice) {
      for (const b of ex.back) {
        const n = ex.state.lines.findIndex((l) => l.lineNo === b.lineNo);
        const old = ex.state.lines[n];
        if (!old || rest === 0n) continue;
        // swapPrice is null where the unit, the packs or the GST settings changed since.
        if (old.productId !== line.row.id || old.inPieces !== line.inPieces) continue;
        if (old.swapPrice === null || parseMoney(old.swapPrice) !== price) continue;
        const used = taken.get(b.lineNo) ?? 0n;
        const free = parseQty(b.qty) - used;
        const qty = rest < free ? rest : free;
        if (qty <= 0n) continue;
        const from = sold[n]!;
        const fixed = swapFigures({ ...from, back: from.back + used }, { index: n, qty: free }, qty);
        parts.push({ line, i, qty, swapOf: b.lineNo, fixed });
        taken.set(b.lineNo, used + qty);
        rest -= qty;
      }
    }
    if (rest > 0n || parts.length === 0) parts.push({ line, i, qty: rest });
    return parts;
  });
}

const FIGURES = ["amount", "lineDiscount", "billDiscount", "taxable", "cgst", "sgst", "igst", "total"] as const;

// The points that can be used and the offer due on this bill, as the server works them out; null while loyalty is off and
// for a number without an account. An exchange of an account's bill takes both from the old bill: the points as they will
// be once the goods are back and the swapped ones have taken their share with them, and the offer that a whole return frees.
function rewardsOf(c: Cart, s: BillSettings, parts: Part[]) {
  if (!s.loyalty) return null;
  const ex = c.exchange;
  if (ex?.state.account === "live") {
    const had = ex.state.loyalty;
    if (!had) return null;
    const { bill } = figuresOf(ex.state, ex.back.map((b) => ({ lineNo: b.lineNo, qty: parseQty(b.qty) })));
    const taken = new Map<number, bigint>();
    for (const p of parts) if (p.swapOf !== undefined) taken.set(p.swapOf, (taken.get(p.swapOf) ?? 0n) + p.qty);
    const rates = billPointsOf(had);
    const rest = returnPoints(
      bill,
      rates,
      ex.back
        .map((b) => ({ index: ex.state.lines.findIndex((l) => l.lineNo === b.lineNo), qty: parseQty(b.qty) - (taken.get(b.lineNo) ?? 0n) }))
        .filter((l) => l.qty > 0n),
    );
    const points = had.points + rest.back - rest.taken;
    // Freed when all that holds the offer comes back, and none of it goes out again.
    const freed = had.offerLines.every((lineNo) => !taken.has(lineNo) && ex.back.some((b) => b.lineNo === lineNo && parseQty(b.qty) === parseQty(ex.state.lines.find((l) => l.lineNo === lineNo)!.left)));
    const offer = freed ? had.offerIfAllBack : had.offer;
    return { phone: ex.state.customerPhone, points, offer, use: c.loyalty?.use ?? "" };
  }
  const own = c.loyalty;
  return own && !own.unread && phoneInput.safeParse(c.customer?.phone ?? "").data === own.phone ? own : null;
}

const askedOf = (use: string) => (/^\s*\d{1,9}\s*$/.test(use) ? Number(use) : 0);

function work(c: Cart, s: BillSettings) {
  const kind = billKindOf(c, s);
  const parts = billParts(c, s);
  const lines = parts.map((p) => ({ price: linePrice(p.line) ?? 0n, qty: p.qty, gstRate: parseMoney(p.line.row.gstRate), discount: p.fixed ? null : p.line.discount, fixed: p.fixed }));
  const options = { kind, pricesIncludeGst: s.pricesIncludeGst, interstate: kind === "gst" && placeOf(c, s) !== s.stateCode, discount: c.discount, roundOff: s.roundBills };
  const back = c.exchange && figuresOf(c.exchange.state, c.exchange.back.map((b) => ({ lineNo: b.lineNo, qty: parseQty(b.qty) })));
  const swaps = lines.filter((l) => l.fixed);
  const against = back && swaps.length > 0 ? { lines: back.figures.lines.reduce((n, l) => n + l.total, 0n), goods: back.figures.goods } : undefined;
  const who = rewardsOf(c, s, parts);
  const rates = s.loyalty;
  // Where none can be used (below the fewest, or below zero) no typed points are on the bill, and none are sent.
  const usable = !!who && !!rates && who.points > 0 && who.points >= rates.minPoints;
  const asked = usable ? askedOf(who.use) : 0;
  const offer = who?.offer && rates && rates.offerPercent > 0n && rates.offerCap > 0n ? { percent: rates.offerPercent, cap: rates.offerCap } : undefined;
  // More than there are take nothing off: the form says so instead.
  const points = who && rates && asked <= who.points ? pointsValue(asked, rates) : 0n;
  const rewarded = { ...options, against, offer };
  return { parts, back, swaps, options, against, who, usable, asked, lines, rewarded, totals: billTotals(lines, { ...rewarded, points }) };
}

// The bill's figures, with one entry in `lines` for each line of the screen.
export function cartTotals(c: Cart, s: BillSettings): ReturnType<typeof billTotals> {
  const { parts, totals } = work(c, s);
  if (parts.length === c.lines.length) return totals;
  const lines = c.lines.map((_, i) => {
    const out = { amount: 0n, lineDiscount: 0n, billDiscount: 0n, taxable: 0n, cgst: 0n, sgst: 0n, igst: 0n, total: 0n };
    parts.forEach((p, n) => p.i === i && FIGURES.forEach((f) => (out[f] += totals.lines[n]![f])));
    return out;
  });
  return { ...totals, lines };
}

/**
 * What the bill says of points and offer, or null. `offer` and `offerAmount`: the one taken off. `used` and `pointsAmount`:
 * the points taken off. `need`: the most points this bill can take, whatever the customer has.
 */
export function loyaltyFigures(c: Cart, s: BillSettings) {
  const { who, usable, asked, lines, rewarded, totals } = work(c, s);
  if (!who || !s.loyalty) return null;
  const all = billTotals(lines, { ...rewarded, points: 10n ** 15n }).points;
  return {
    ...who,
    usable,
    asked,
    offer: totals.offer > 0n ? who.offer : null,
    due: who.offer,
    offerAmount: totals.offer,
    used: pointsFor(totals.points, s.loyalty),
    pointsAmount: totals.points,
    need: pointsFor(all, s.loyalty),
  };
}

/**
 * Where an exchange stands. `value` came back. Of it, `lowered` comes off the old bill's udhaar and `used` pays towards
 * the new bill; `onUdhaar` of what came off goes back on the new bill's udhaar where nothing paid covers it, so nobody
 * owes more than before. `toPay` is what is still to be paid, `give` what is left to hand back or keep.
 * `short` was let go or written off on what was swapped. `stale`: less can come back now than was chosen.
 */
export function exchangeFigures(c: Cart, s: BillSettings) {
  const { back, swaps, options, against, totals } = work(c, s);
  if (!c.exchange || !back) return null;
  const { value } = back.figures;
  const swapWorth = swaps.length > 0 ? billTotals(swaps, { ...options, discount: null, against }).total : 0n;
  const short = carriedShort(swapWorth, value, settle(value, back.standing, 0n));
  const due = totals.total - short;
  const m = settle(value, back.standing, due);
  const free = c.exchange.state.account === "live" ? m.lowered : 0n;
  const onUdhaar = due - m.used < free ? due - m.used : free;
  const stale = c.exchange.back.some((b) => {
    const line = c.exchange!.state.lines.find((l) => l.lineNo === b.lineNo);
    return !line || parseQty(b.qty) > parseQty(line.left);
  });
  return { ...m, value, total: totals.total, short, onUdhaar, toPay: due - m.used - onUdhaar, stale };
}

// What to say on a line that asks for more than there is. The product's earlier lines are counted first, as the server
// counts them: pieces come from the loose ones, then from opened packs.
export function lineWarning(l: CartLine, all: CartLine[], s: BillSettings, exchange?: Exchange): string | null {
  if (!l.row.countsStock) return null;
  const v = variantOf(l);
  const size = l.row.packSize === null ? null : parseQty(l.row.packSize);
  let packs = parseQty(v.packs);
  let loose = parseQty(v.loose);
  // What comes back in an exchange is in stock again before the new bill takes it.
  for (const b of exchange?.back ?? []) {
    const old = exchange!.state.lines.find((x) => x.lineNo === b.lineNo);
    if (!b.sellable || !old?.counted || old.problem !== null || old.variantId !== l.variantId) continue;
    if (old.inPieces) loose += parseQty(b.qty);
    else packs += parseQty(b.qty);
  }
  const stock = { ...v, packs: formatQty(packs), loose: formatQty(loose) };
  let short = 0n;
  for (const line of all.filter((x) => x.variantId === l.variantId)) {
    const want = qtyOf(line) ?? 0n;
    short = 0n;
    if (line.inPieces && size !== null) {
      if (loose < want) {
        const needed = (want - loose + size - 1n) / size;
        const opened = needed < packs / 1_000n ? needed : packs / 1_000n;
        packs -= opened * 1_000n;
        loose += opened * size;
      }
      if (loose < want) short = want - loose;
      loose -= want - short;
    } else {
      if (packs < want) short = want - packs;
      packs -= want - short;
    }
    if (line.key === l.key) break;
  }
  if (short === 0n) return null;
  const none = parseQty(stock.packs) + parseQty(stock.loose) === 0n;
  const refused = s.sellWithoutStock ? "" : " This bill will be refused.";
  if (none && v.expiredOnly) return `The stock in Vyom has expired. Check the date.${refused}`;
  const have = none ? "None in stock." : `Only ${stockText(stock, l.row.unitName, l.row.pieceUnitName)} in stock.`;
  return refused ? `${have}${refused}` : `${have} ${formatQty(short)} ${lineUnit(l)} will be sold without stock.`;
}

const rate = (text: string) => formatMoney(parseMoney(text)).replace(/\.?0+$/, "");

// Puts the products as they are now onto the lines, and says in words what changed. A line whose variant is missing from
// `rows` is taken off, unless `asked` is given and the variant was not among those asked for.
export function refresh(c: Cart, rows: BillingProduct[], o: { currency: string; tax: boolean; asked?: string[] }): { cart: Cart; changes: string[] } {
  const changes = new Set<string>();
  const lines = c.lines.flatMap((line) => {
    if (o.asked && !o.asked.includes(line.variantId)) return [line];
    const row = rows.find((r) => r.variants.some((v) => v.id === line.variantId));
    const gone = !row ? "is no longer sold" : line.inPieces && row.packSize === null ? "is no longer sold by the piece" : null;
    if (!row || gone) {
      changes.add(`${lineName(line)} ${gone}. It was taken off the bill.`);
      return [];
    }
    const next: CartLine = { ...line, row: only(row, line.variantId), typedPrice: row.asksPrice ? line.typedPrice : null };
    if (row.name !== line.row.name) changes.add(`${line.row.name} is now called ${row.name}.`);
    const money = (paise: bigint) => moneyText(formatMoney(paise), o.currency);
    if (!row.asksPrice) {
      const now = linePrice(next)!;
      const before = line.row.asksPrice ? null : linePrice(line)!;
      if (before === null) changes.add(`${lineName(next)} now has a set price of ${money(now)}.`);
      else if (before !== now) changes.add(`${lineName(next)}: the price was ${money(before)}, now ${money(now)}.`);
    } else if (!line.row.asksPrice) changes.add(`${lineName(next)} now asks for its price. Enter it.`);
    if (o.tax && parseMoney(row.gstRate) !== parseMoney(line.row.gstRate)) {
      changes.add(`${lineName(next)}: the GST rate was ${rate(line.row.gstRate)}%, now ${rate(row.gstRate)}%.`);
    }
    return [next];
  });
  // As removeLine: a bill with no line left has no discount.
  return { cart: { ...c, lines, discount: lines.length === 0 ? null : c.discount }, changes: [...changes] };
}

// What a line shows as its amount (after its own discount), and the whole tax of a bill.
export const lineShown = (line: ReturnType<typeof billTotals>["lines"][number]) => line.amount - line.lineDiscount;
export const taxOf = (t: ReturnType<typeof billTotals>) => t.cgst + t.sgst + t.igst;
export const signedMoneyText = (paise: bigint, currency: string) => `${paise < 0n ? "−" : ""}${moneyText(formatMoney(paise < 0n ? -paise : paise), currency)}`;
