// The purchase form's values, what is sent for them, and the figures shown under it. The arithmetic is purchaseTotals'.
import type { z } from "zod";
import { normalizedQty } from "@/lib/stock-form.ts";
import { dayText } from "@/lib/receipt-text.ts";
import { divideRound, formatMoney, formatQty, parseMoney, parseQty } from "@/shared/decimal.ts";
import { gstRate, money, positiveQuantity, type productDetail } from "@/shared/product-schemas.ts";
import type { purchaseChanged, purchaseDetail } from "@/shared/purchase-schemas.ts";
import type { supplierBill } from "@/shared/supplier-schemas.ts";
import { payBills, purchaseTotals } from "@/shared/purchases.ts";
import { hasPermission } from "@/shared/permissions.ts";
import { stockText, wholeUnits } from "@/shared/stock-rules.ts";

export type PurchaseDetail = z.infer<typeof purchaseDetail>;
type ProductDetail = z.infer<typeof productDetail>;
export type Kind = PurchaseDetail["kind"];
export type Changed = z.infer<typeof purchaseChanged>;

/** The purchase form reads the suppliers: recording needs the right to view them as well. */
export const mayRecordPurchases = (user: Parameters<typeof hasPermission>[0]): boolean => hasPermission(user, "purchases.create") && hasPermission(user, "suppliers.view");

// What a line needs to know of its product.
export type ProductOnLine = {
  productId: string;
  variantId: string;
  name: string;
  unitName: string;
  pieceName: string | null;
  packSize: string | null;
  whole: boolean; // counted in whole units only
  pieceWhole: boolean;
  tracksExpiry: boolean;
  gstRate: string;
  sell: string; // selling price of one pack or unit
  cost?: string | null; // cost price of the same; left out without items.cost
};

export type Line = {
  key: string;
  lineNo?: number; // of a saved line
  product: ProductOnLine;
  qty: string;
  inPieces: boolean;
  price: string;
  gstRate: string;
  expiryDate: string;
  wasExpiry?: string;
};

export type Draft = {
  kind: Kind;
  supplierId: string;
  billNo: string;
  later: boolean;
  noBill: boolean;
  billDate: string;
  dueDate: string;
  pricesWithGst: boolean;
  discount: string;
  charges: string;
  typedTotal: string;
  note: string;
  lines: Line[];
};

export const blankDraft = (kind: Kind, today: string, supplierId = ""): Draft => ({
  kind, supplierId, billNo: "", later: false, noBill: false, billDate: today, dueDate: "", pricesWithGst: false, discount: "", charges: "", typedTotal: "", note: "", lines: [],
});

export function productOnLine(d: ProductDetail, variantId: string, wholeUnit: (unitId: string) => boolean): ProductOnLine {
  const v = d.variants.find((x) => x.id === variantId) ?? d.variants[0]!;
  return {
    productId: d.id,
    variantId: v.id,
    name: v.optionValues.length > 0 ? `${d.name} (${v.optionValues.join(", ")})` : d.name, // as the API names it
    unitName: d.unitName,
    pieceName: d.pieceUnitName,
    packSize: d.packSize,
    whole: d.packSize !== null || wholeUnit(d.unitId),
    pieceWhole: d.pieceUnitId !== null && wholeUnit(d.pieceUnitId),
    tracksExpiry: d.tracksExpiry,
    gstRate: d.gstRate,
    sell: v.price,
    ...(v.costPrice !== undefined && { cost: v.costPrice }),
  };
}

let added = 0;
/** A new line, or with `more` (a scan) one more on the product's last line. `key` is the line's. */
export function addLine(lines: Line[], product: ProductOnLine, more = false): { lines: Line[]; key: string } {
  const at = more ? lines.findLastIndex((l) => l.product.variantId === product.variantId) : -1;
  const found = lines[at];
  const count = found && positiveQuantity.safeParse(normalizedQty(found.qty));
  // ponytail: whole numbers only are counted up; a line with 1.5 kg gets a line of its own.
  if (found && count?.success && /^\d+$/.test(found.qty)) {
    return { lines: lines.map((l, i) => (i === at ? { ...l, qty: String(Number(l.qty) + 1) } : l)), key: found.key };
  }
  const key = `l${++added}`;
  return { lines: [...lines, { key, product, qty: "1", inPieces: false, price: "", gstRate: product.gstRate, expiryDate: "" }], key };
}

const paiseIn = (text: string): bigint | null => {
  const parsed = money.safeParse(text.trim());
  return parsed.success ? parseMoney(parsed.data) : null;
};
const qtyIn = (text: string): bigint => {
  const parsed = positiveQuantity.safeParse(normalizedQty(text));
  return parsed.success ? parseQty(parsed.data) : 0n;
};

export type Errors = Partial<Record<string, string>>; // by field; a line's under `line:<key>`
// The field of a line that its error is about.
export type LineField = "qty" | "price" | "gst" | "expiry";

export function draftBody(draft: Draft, o: { cost: boolean; today: string }) {
  const errors: Errors = {};
  const bad: Partial<Record<string, LineField>> = {}; // by line key
  const made = draft.kind === "made";
  const billState = draft.later ? "later" : draft.noBill ? "none" : "has";
  if (!made && draft.supplierId === "") errors.supplierId = "Choose the supplier.";
  if (!made && billState === "has" && draft.billNo.trim() === "") errors.billNo = "Enter the bill number, or tick that it comes later.";
  if (draft.billDate === "" || draft.billDate > o.today) errors.billDate = "Choose today or an earlier day.";
  if (draft.lines.length === 0) errors.lines = "Add at least one product.";

  const amount = (key: "discount" | "charges" | "typedTotal") => {
    const text = draft[key].trim();
    if (text === "") return null;
    const parsed = money.safeParse(text);
    if (parsed.success) return parsed.data;
    errors[key] = parsed.error.issues[0]!.message;
    return null;
  };

  const lines = draft.lines.map((l) => {
    const p = l.product;
    const problem = (field: LineField, text: string) => {
      bad[l.key] ??= field;
      errors[`line:${l.key}`] ??= text;
    };
    const qty = positiveQuantity.safeParse(normalizedQty(l.qty));
    if (!qty.success) problem("qty", `Enter a quantity for ${p.name}.`);
    else if ((l.inPieces ? p.pieceWhole : p.whole) && !wholeUnits(parseQty(qty.data))) problem("qty", `Enter a whole number for ${p.name}.`);
    const price = o.cost && l.price.trim() !== "" ? money.safeParse(l.price.trim()) : null;
    if (price && !price.success) problem("price", `Check the ${made ? "cost" : "price"} of ${p.name}.`);
    if (!made && !gstRate.safeParse(l.gstRate).success) problem("gst", `Check the GST rate of ${p.name}.`);
    if (p.tracksExpiry && l.expiryDate !== "" && l.expiryDate < o.today && l.expiryDate !== l.wasExpiry) problem("expiry", `The date of ${p.name} has passed.`);
    return {
      ...(l.lineNo !== undefined && { lineNo: l.lineNo }),
      variantId: p.variantId,
      qty: qty.data ?? "",
      inPieces: l.inPieces,
      ...(o.cost && { price: price?.data ?? null }),
      ...(!made && { gstRate: l.gstRate }),
      expiryDate: p.tracksExpiry && l.expiryDate !== "" ? l.expiryDate : null,
    };
  });

  const terms = made || !o.cost ? {} : { discount: amount("discount"), charges: amount("charges"), typedTotal: amount("typedTotal") };
  const body = {
    kind: draft.kind,
    billDate: draft.billDate,
    note: draft.note.trim(),
    ...(!made && {
      supplierId: draft.supplierId,
      billState,
      billNo: billState === "has" ? draft.billNo.trim() : "",
      pricesWithGst: draft.pricesWithGst,
      ...(draft.dueDate !== "" && { dueDate: draft.dueDate }),
      ...terms,
    }),
    lines,
  };
  return { errors, bad, body: Object.keys(errors).length > 0 ? undefined : body };
}

/** What is shown under the lines. A line without a quantity or price is not counted, and the sum is then not final. */
export function totalsOf(draft: Draft, costWithGst = true) {
  const input = draft.lines.map((l) => {
    const qty = qtyIn(l.qty);
    return { qty, price: qty === 0n ? null : paiseIn(l.price), gstRate: draft.kind === "made" ? 0n : (paiseIn(l.gstRate || "0") ?? 0n) };
  });
  const typedTotal = paiseIn(draft.typedTotal);
  const out = purchaseTotals(input, { pricesWithGst: draft.pricesWithGst, costWithGst, discount: paiseIn(draft.discount) ?? 0n, charges: paiseIn(draft.charges) ?? 0n, typedTotal });
  const apart = typedTotal === null ? 0n : typedTotal - out.sum;
  return { ...out, off: out.final && draft.lines.length > 0 && (apart > 100n || apart < -100n) };
}

/**
 * The cost and selling price of one pack or unit, when the cost went up or the price no longer covers it. `value` is the
 * line's cost. `compared` is the selling price with or without GST, as the cost is.
 */
export function costCheck(line: Line, value: bigint | null, o: { costWithGst: boolean; pricesIncludeGst: boolean }) {
  const qty = qtyIn(line.qty);
  const p = line.product;
  if (value === null || qty === 0n) return null;
  const one = line.inPieces ? parseQty(p.packSize ?? "1") : 1000n;
  const now = divideRound(value * one, qty);
  const sell = parseMoney(p.sell);
  if (sell === 0n || now === 0n) return null;
  const rate = parseMoney(p.gstRate);
  const compared = o.pricesIncludeGst === o.costWithGst ? sell : o.costWithGst ? sell + divideRound(sell * rate, 10_000n) : divideRound(sell * 10_000n, 10_000n + rate);
  const was = p.cost ? parseMoney(p.cost) : null;
  if (!((was !== null && now > was) || compared < now)) return null;
  return { was: was === null ? null : formatMoney(was), now: formatMoney(now), sell: formatMoney(sell), compared: formatMoney(compared) };
}

const figures = (d: Draft) => JSON.stringify([d.discount, d.charges, d.pricesWithGst, d.lines.map((l) => [l.lineNo, l.qty, l.inPieces, l.price, l.gstRate])]);
/** Then what their bill says has to be typed again. */
export const figuresChanged = (was: Draft, now: Draft): boolean => figures(was) !== figures(now);

/** A saved purchase as the form takes it. `product` is what is known of a line's product now. */
export function draftFrom(p: PurchaseDetail, product: (variantId: string) => ProductOnLine | undefined): Draft {
  return {
    kind: p.kind,
    supplierId: p.supplierId ?? "",
    billNo: p.billNo,
    later: p.kind === "purchase" && p.billState === "later",
    noBill: p.kind === "purchase" && p.billState === "none",
    billDate: p.billDate,
    dueDate: p.money?.dueDate ?? "",
    pricesWithGst: p.pricesWithGst,
    discount: p.amounts && Number(p.amounts.discount) !== 0 ? p.amounts.discount : "",
    charges: p.amounts && Number(p.amounts.charges) !== 0 ? p.amounts.charges : "",
    typedTotal: p.amounts?.typedTotal ?? "",
    note: p.note,
    lines: p.lines.map((l) => ({
      key: `s${l.lineNo}`,
      lineNo: l.lineNo,
      // A product that can't be read any more keeps what the purchase knows of it.
      product: product(l.variantId) ?? {
        productId: l.productId, variantId: l.variantId, name: l.name, unitName: l.inPieces ? l.pieceName ?? l.unitName : l.unitName, pieceName: l.pieceName,
        packSize: l.packSize, whole: false, pieceWhole: false, tracksExpiry: l.expiryDate !== null, gstRate: l.gstRate, sell: "0",
      },
      qty: l.qty,
      inPieces: l.inPieces,
      price: l.price ?? "",
      gstRate: l.gstRate,
      expiryDate: l.expiryDate ?? "",
      ...(l.expiryDate !== null && { wasExpiry: l.expiryDate }),
    })),
  };
}

const listed = (items: string[]) => (items.length < 2 ? (items[0] ?? "") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`);

/** What a change or a cancel did to sales, by line: the API gives how much of which product, not one number. */
export function changeNotes(c: Changed): string[] {
  const of = (s: Changed["updatedSales"]) => listed(s.lines.map((l) => `${Number(l.qty)} ${l.unitName} of ${l.name}`));
  return [
    ...(c.updatedSales.count > 0 ? [`${of(c.updatedSales)} already sold, their cost was updated.`] : []),
    ...(c.waitingAgain.count > 0 ? [`Sales of ${of(c.waitingAgain)} that had waited for this stock are waiting again.`] : []),
  ];
}

/** What a saved purchase settled of sales that had waited for stock. */
export function settledNotes(p: PurchaseDetail): string[] {
  return p.lines.filter((l) => Number(l.settled) > 0).map((l) => `${l.name}: ${countText(l.settled, l)} went to sales that had waited for stock.`);
}

export const billText = (p: { kind: Kind; billNo: string; billState: PurchaseDetail["billState"]; billDate: string }): string =>
  p.kind === "made" ? dayText(p.billDate) : `${p.billState === "has" ? `Bill ${p.billNo}` : p.billState === "later" ? "Bill to come" : "No bill"} · ${dayText(p.billDate)}`;

/**
 * What paying `paid` with a new bill of `total` does, as the server will: it goes to that bill first, an advance and the
 * rest to the oldest bills. `left`: still to pay on the new bill; `others`: what goes to other bills; `ahead`: the
 * advance afterwards. Null where that can't be said.
 */
export function paidNow(
  money: { advance: string; bills: Pick<z.infer<typeof supplierBill>, "purchaseId" | "billDate" | "amount" | "left">[] },
  total: bigint,
  billDate: string,
  paid: string,
): { left: bigint; others: bigint; ahead: bigint } | null {
  const amount = paiseIn(paid);
  // A later bill that is already part paid may hand that money to this one, which only the server can work out.
  if (!amount || money.bills.some((b) => b.billDate > billDate && parseMoney(b.left) < parseMoney(b.amount))) return null;
  // The API gives the newest first.
  const owing = [...money.bills].reverse().filter((b) => parseMoney(b.left) > 0n);
  const after = payBills(
    [...owing.map((b, seq) => ({ id: b.purchaseId, date: b.billDate, seq, amount: parseMoney(b.left) })), { id: "new", date: billDate, seq: owing.length, amount: total }],
    [{ billId: "", amount: parseMoney(money.advance) }],
    [{ seq: 0, amount, picks: ["new"] }],
  );
  const others = owing.reduce((sum, b) => sum + parseMoney(b.left) - after.left.get(b.purchaseId)!, 0n);
  return { left: after.left.get("new")!, others, ahead: after.advance };
}

/** A balance, which may be below zero, as paise. */
export const signedPaise = (text: string): bigint => (text.startsWith("-") ? -parseMoney(text.slice(1)) : parseMoney(text));

/** A line's quantity on hand, gone or settled: these count pieces where the product has a pack size. */
export function countText(q: string, line: Pick<PurchaseDetail["lines"][number], "packSize" | "unitName" | "pieceName" | "inPieces">): string {
  if (line.packSize === null) return `${Number(q)} ${line.unitName}`;
  const [all, size] = [parseQty(q), parseQty(line.packSize)];
  const [packs, loose] = [all / size, all % size];
  return stockText({ packs: formatQty(packs * 1000n), loose: formatQty(loose) }, line.inPieces ? "pack" : line.unitName, line.pieceName);
}
