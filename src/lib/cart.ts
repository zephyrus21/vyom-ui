// The bill being made: its lines and what can be said about them before the server sees it. Pure functions; every sum
// comes from shared/bill-math.ts. Money and quantities are bigint here and decimal text where they are stored.
import { amountProblem, variantLabel } from "@/lib/stock-form.ts";
import { moneyText } from "@/lib/money.ts";
import { billTotals, type BillKind, type Discount } from "@/shared/bill-math.ts";
import { kindsFor } from "@/shared/bill-schemas.ts";
import { MAX_BILL_LINES, type BillBody, type BillingProduct } from "@/shared/billing-schemas.ts";
import { formatMoney, formatQty, parseMoney, parseQty } from "@/shared/decimal.ts";
import { stockText } from "@/shared/stock-rules.ts";

export type CartDiscount = Discount;
// `known`: the name came from the shop's record of this phone number.
export type CartCustomer = { phone: string; name: string; gstin: string; placeOfSupply: string; address: string; known?: boolean } | null;
// A bill that was sent and has no answer yet. It is kept with the bill, so that it can only be sent again as it is.
// `stripped`: its customer was forgotten at sign-out, so it can't be sent again.
export type Pending = { body: BillBody; at: number; userId: string; userName: string; stripped?: boolean };
// `row` is the product as last seen, holding only this line's variant.
export type CartLine = { key: string; row: BillingProduct; variantId: string; inPieces: boolean; qty: string; discount: Discount; typedPrice: string | null };
export type Cart = { lines: CartLine[]; discount: Discount; customer: CartCustomer; kind: BillKind | null; pending?: Pending | null };
// The shop's and branch's settings a bill is worked out with.
export type BillSettings = { pricesIncludeGst: boolean; roundBills: boolean; sellWithoutStock: boolean; kinds: BillKind[]; stateCode: string };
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

// − and + on a line. It never goes to nothing: a line is taken off with its own button.
export function stepQty(qty: string, by: 1 | -1): string {
  const q = read(parseQty, qty);
  if (q === null || q <= 0n) return "1";
  const next = q + BigInt(by) * 1_000n;
  return next > 0n ? formatQty(next) : qty;
}

export const setLine = (c: Cart, key: string, patch: Partial<CartLine>): Cart => ({ ...c, lines: c.lines.map((l) => (l.key === key ? { ...l, ...patch } : l)) });
export const removeLine = (c: Cart, key: string): Cart => ({ ...c, lines: c.lines.filter((l) => l.key !== key) });
export const restoreLine = (c: Cart, line: CartLine, index: number): Cart =>
  c.lines.length >= MAX_BILL_LINES || c.lines.some((l) => l.key === line.key) ? c : { ...c, lines: [...c.lines.slice(0, index), line, ...c.lines.slice(index)] };

// The line a scan or a tap of this variant adds to: the same variant counted in packs or units.
export const lineFor = (c: Cart, variantId: string) => c.lines.find((l) => l.variantId === variantId && !l.inPieces);

const only = (row: BillingProduct, variantId: string): BillingProduct => ({ ...row, variants: row.variants.filter((v) => v.id === variantId) });

// One more of this variant. The product's lines take the figures just read; the caller says what changed (refresh).
export function addItem(c: Cart, row: BillingProduct, variantId: string): Cart {
  const lines = c.lines.map((l) => (l.row.id === row.id && row.variants.some((v) => v.id === l.variantId) ? { ...l, row: only(row, l.variantId) } : l));
  // A product whose price is typed at billing gets a line of its own each time: each repair has its own price.
  const same = row.asksPrice ? undefined : lineFor({ ...c, lines }, variantId);
  if (same) return setLine({ ...c, lines }, same.key, { qty: stepQty(same.qty, 1) });
  if (lines.length >= MAX_BILL_LINES) return c;
  const line: CartLine = { key: crypto.randomUUID(), row: only(row, variantId), variantId, inPieces: false, qty: "1", discount: null, typedPrice: null };
  return { ...c, lines: [...lines, line] };
}

export function cartTotals(c: Cart, s: BillSettings): ReturnType<typeof billTotals> {
  const kind = billKindOf(c, s);
  const place = c.customer?.placeOfSupply || c.customer?.gstin.slice(0, 2) || s.stateCode;
  return billTotals(
    c.lines.map((l) => {
      const price = linePrice(l);
      const qty = qtyOf(l);
      const counted = price !== null && qty !== null;
      return { price: counted ? price : 0n, qty: counted ? qty : 0n, gstRate: parseMoney(l.row.gstRate), discount: l.discount };
    }),
    { kind, pricesIncludeGst: s.pricesIncludeGst, interstate: kind === "gst" && place !== s.stateCode, discount: c.discount, roundOff: s.roundBills },
  );
}

// What to say on a line that asks for more than there is. The product's earlier lines are counted first, as the server
// counts them: pieces come from the loose ones, then from opened packs.
export function lineWarning(l: CartLine, all: CartLine[], s: BillSettings): string | null {
  if (!l.row.countsStock) return null;
  const v = variantOf(l);
  const size = l.row.packSize === null ? null : parseQty(l.row.packSize);
  let packs = parseQty(v.packs);
  let loose = parseQty(v.loose);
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
  const none = parseQty(v.packs) + parseQty(v.loose) === 0n;
  const refused = s.sellWithoutStock ? "" : " This bill will be refused.";
  if (none && v.expiredOnly) return `The stock in Vyom has expired. Check the date.${refused}`;
  const have = none ? "None in stock." : `Only ${stockText(v, l.row.unitName, l.row.pieceUnitName)} in stock.`;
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
  return { cart: { ...c, lines }, changes: [...changes] };
}

// What a line shows as its amount (after its own discount), and the whole tax of a bill.
export const lineShown = (line: ReturnType<typeof billTotals>["lines"][number]) => line.amount - line.lineDiscount;
export const taxOf = (t: ReturnType<typeof billTotals>) => t.cgst + t.sgst + t.igst;
export const signedMoneyText = (paise: bigint, currency: string) => `${paise < 0n ? "−" : ""}${moneyText(formatMoney(paise < 0n ? -paise : paise), currency)}`;
