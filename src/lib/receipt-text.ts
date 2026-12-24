// What a bill and a payment receipt say. The slip, the A4 invoice and the WhatsApp text all take their rows from here,
// so they cannot disagree. Figures are the bill's stored ones: nothing is added up or worked out here.
import type { z } from "zod";
import { hsnSummary } from "@/shared/bill-math.ts";
import type { BillDetail } from "@/shared/billing-schemas.ts";
import type { receiptResponse } from "@/shared/customer-schemas.ts";
import { formatMoney, parseMoney } from "@/shared/decimal.ts";
import { stateText } from "@/shared/gst-states.ts";
import { moneyText } from "./money.ts";

export type PaymentEntry = z.infer<typeof receiptResponse>;
export type Row = { label: string; value: string };
export type Marks = { copy?: boolean; cancelled?: boolean };

export const COMPOSITION = "Composition taxable person, not eligible to collect tax on supplies";
export const METHOD = { cash: "Cash", upi: "UPI", card: "Card", udhaar: "Udhaar", credit: "Credit used" } as const;

const isZero = (amount: string) => !/[1-9]/.test(amount);
const below = (amount: string) => amount.startsWith("-") && !isZero(amount);
/** '-0.50' -> '−₹0.50'. */
export const money = (amount: string, currency: string): string =>
  `${below(amount) ? "−" : ""}${moneyText(amount.replace(/^-/, ""), currency)}`;

export const dayText = (date: string) =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString("en-IN", { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" });
export const timeText = (at: string, timeZone: string) =>
  new Date(at).toLocaleTimeString("en-IN", { timeZone, hour: "numeric", minute: "2-digit" });
export const dayOf = (at: string, timeZone: string) =>
  new Date(at).toLocaleDateString("en-IN", { timeZone, day: "numeric", month: "short", year: "numeric" });

export const billTitle = (kind: BillDetail["kind"]) => (kind === "gst" ? "Tax invoice" : kind === "supply" ? "Bill of supply" : "Bill");

/** '18.00' -> '18%', '2.50' -> '2.5%'. */
export const percent = (rate: string) => `${rate.includes(".") ? rate.replace(/\.?0+$/, "") : rate}%`;

export const taxNames = (bill: BillDetail) => (bill.interstate ? (["igst"] as const) : (["cgst", "sgst"] as const));

/**
 * The sum a customer can follow: the first row, everything added to it, and the Total last. "Taxable value" after a
 * discount is the line under what stands above it. With GST inside the prices the tax is not part of the sum (see
 * the summary by HSN).
 */
export function totalRows(bill: BillDetail): Row[] {
  const cur = bill.seller.currency;
  const taxAdded = bill.kind === "gst" && !bill.pricesIncludeGst;
  const rows: Row[] = [];
  const add = (label: string, value: string) => rows.push({ label, value: money(value, cur) });
  if (!isZero(bill.discount) || (!taxAdded && !isZero(bill.roundOff))) add("Subtotal", bill.subtotal);
  if (!isZero(bill.discount)) {
    const typed = bill.billDiscount?.kind === "percent" && bill.lines.every((l) => isZero(l.lineDiscount));
    rows.push({ label: typed ? `Discount (${percent(bill.billDiscount!.value)})` : "Discount", value: money(`-${bill.discount}`, cur) });
  }
  if (taxAdded) {
    add("Taxable value", bill.taxable);
    for (const t of taxNames(bill)) add(t.toUpperCase(), bill[t]);
  }
  if (!isZero(bill.roundOff)) rows.push({ label: "Round off", value: `${below(bill.roundOff) ? "" : "+"}${money(bill.roundOff, cur)}` });
  add("Total", bill.total);
  return rows;
}

/** How the total was met: these add up to it. `notes` stand under a row and are not part of the sum. */
export function paidRows(bill: BillDetail): (Row & { notes: Row[] })[] {
  const cur = bill.seller.currency;
  const rows = bill.payments.map((p) => ({
    label: p.method === "udhaar" && !bill.cancelled ? "Udhaar added" : METHOD[p.method],
    value: money(p.amount, cur),
    notes:
      p.method === "cash" && bill.cashReceived !== null && bill.change !== null && !isZero(bill.change)
        ? [
            { label: "Cash given", value: money(bill.cashReceived, cur) },
            { label: "Change", value: money(bill.change, cur) },
          ]
        : [],
  }));
  if (!isZero(bill.short)) rows.push({ label: "Let go", value: money(bill.short, cur), notes: [] });
  return rows;
}

// Null when there is nothing to say: no account, or a cancelled bill, whose figure is no longer the balance.
export function balanceText(bill: BillDetail): string | null {
  const balance = bill.balanceAfter;
  if (balance === null || bill.cancelled || (isZero(balance) && isZero(bill.udhaar))) return null;
  return below(balance)
    ? `The shop holds ${money(balance.slice(1), bill.seller.currency)} for you`
    : `Balance owed after this bill: ${money(balance, bill.seller.currency)}`;
}

export function cancelledRows(bill: BillDetail, timeZone: string): string[] {
  const c = bill.cancelled;
  if (!c) return [];
  // The first is the mark itself, short enough for one line on the narrowest slip.
  const rows = ["CANCELLED", `Cancelled on ${dayOf(c.at, timeZone)}`];
  if (c.returnedMethod && !isZero(c.returnedAmount)) {
    rows.push(`Given back (${METHOD[c.returnedMethod]}): ${money(c.returnedAmount, bill.seller.currency)}`);
  }
  return rows;
}

/** One row per HSN and rate, with money as decimal text. */
export function hsnRows(bill: BillDetail) {
  const lines = bill.lines.map((l) => ({
    hsn: l.hsn,
    gstRate: parseMoney(l.gstRate),
    amount: parseMoney(l.amount),
    lineDiscount: parseMoney(l.lineDiscount),
    billDiscount: parseMoney(l.billDiscount),
    taxable: parseMoney(l.taxable),
    cgst: parseMoney(l.cgst),
    sgst: parseMoney(l.sgst),
    igst: parseMoney(l.igst),
    total: parseMoney(l.total),
  }));
  return hsnSummary(lines).map((r) => ({
    hsn: r.hsn,
    rate: percent(formatMoney(r.gstRate)),
    taxable: formatMoney(r.taxable),
    cgst: formatMoney(r.cgst),
    sgst: formatMoney(r.sgst),
    igst: formatMoney(r.igst),
  }));
}

export function paymentBalance(entry: PaymentEntry): string {
  return below(entry.balanceAfter)
    ? `The shop holds ${money(entry.balanceAfter.slice(1), entry.shop.currency)} for you`
    : `Balance still owed: ${money(entry.balanceAfter, entry.shop.currency)}`;
}

// ─── Plain text for WhatsApp ────────────────────────────────────────────────

// WhatsApp has no escape character. A zero-width space on both sides stops a pair of its marks in a name from
// formatting the text; a single mark formats nothing and is left alone.
const plain = (text: string) =>
  ["*", "_", "~", "`"].reduce((t, mark) => (t.indexOf(mark) === t.lastIndexOf(mark) ? t : t.replaceAll(mark, `\u200B${mark}\u200B`)), text);

const joined = (parts: (string | false | null | undefined)[]) => parts.filter((p) => typeof p === "string").join("\n");

// WhatsApp may refuse a longer link. The rest of the 4,000 is for the address before the text.
const LINK_TEXT_LIMIT = 3_950;

// The bill as text. One too long for a link keeps its head, its totals and as many first items as fit.
export function billText(bill: BillDetail, timeZone: string, duplicate = false): string {
  const fits = (text: string) => encodeURIComponent(text).length <= LINK_TEXT_LIMIT;
  let shown = bill.lines.length;
  let text = textWith(bill, timeZone, duplicate, shown, true);
  while (shown > 0 && !fits(text)) text = textWith(bill, timeZone, duplicate, --shown, true);
  // Very many different HSN codes: their rows go too, the tax totals stay.
  return fits(text) ? text : textWith(bill, timeZone, duplicate, 0, false);
}

function textWith(bill: BillDetail, timeZone: string, duplicate: boolean, shown: number, byHsn: boolean): string {
  const more = bill.lines.length - shown;
  const { seller, customer } = bill;
  const cur = seller.currency;
  const gst = bill.kind === "gst";
  const taxed = bill.kind !== "normal"; // GSTINs belong on an invoice and a bill of supply
  return joined([
    ...cancelledRows(bill, timeZone),
    duplicate && "Duplicate",
    plain(seller.name),
    !!seller.address && plain(seller.address),
    !!seller.phone && `Phone: ${seller.phone}`,
    taxed && !!seller.gstin && `GSTIN: ${seller.gstin}`,
    "",
    billTitle(bill.kind),
    bill.kind === "supply" && COMPOSITION,
    `No. ${bill.number}`,
    `${dayText(bill.date)}, ${timeText(bill.at, timeZone)}`,
    !!customer?.name && `Customer: ${plain(customer.name)}`,
    taxed && !!customer?.gstin && `Customer GSTIN: ${customer.gstin}`,
    taxed && !!customer?.address && `Address: ${plain(customer.address)}`,
    gst && !!bill.placeOfSupply && `Place of supply: ${stateText(bill.placeOfSupply)}`,
    "",
    ...bill.lines.slice(0, shown).flatMap((l) => [
      plain(l.name),
      gst ? `HSN ${l.hsn} · GST ${percent(l.gstRate)}` : taxed && !!l.hsn && `HSN ${l.hsn}`,
      `  ${l.qty} ${l.unitName} × ${money(l.price, cur)} = ${money(l.amount, cur)}`,
      !isZero(l.lineDiscount) && `  Item discount: ${money(l.lineDiscount, cur)}`,
    ]),
    more > 0 && `and ${more} more ${more === 1 ? "item" : "items"}`,
    "",
    ...totalRows(bill).map((r) => `${r.label}: ${r.value}`),
    ...(gst
      ? [
          "",
          bill.pricesIncludeGst ? "GST included in the prices" : "GST summary",
          ...(byHsn ? hsnRows(bill) : []).map(
            (r) => `HSN ${r.hsn} @ ${r.rate}: taxable ${money(r.taxable, cur)}, ${taxNames(bill).map((t) => `${t.toUpperCase()} ${money(r[t], cur)}`).join(", ")}`,
          ),
          bill.pricesIncludeGst && `Taxable value: ${money(bill.taxable, cur)}`,
          ...(bill.pricesIncludeGst ? taxNames(bill).map((t) => `${t.toUpperCase()}: ${money(bill[t], cur)}`) : []),
        ]
      : []),
    "",
    ...paidRows(bill).flatMap((r) => [`${r.label}: ${r.value}`, ...r.notes.map((n) => `${n.label}: ${n.value}`)]),
    balanceText(bill),
    !!bill.footer && `\n${plain(bill.footer)}`,
  ]);
}

export function paymentText(entry: PaymentEntry, timeZone: string, marks: Marks = {}): string {
  const { shop, branch, customer } = entry;
  return joined([
    marks.cancelled && "CANCELLED",
    marks.copy && "Copy",
    plain(shop.name),
    !!branch.phone && `Phone: ${branch.phone}`,
    "",
    "Payment receipt",
    `No. ${entry.receiptNo}`,
    `${dayText(entry.date)}, ${timeText(entry.at, timeZone)}`,
    !!customer.name && `Customer: ${plain(customer.name)}`,
    "",
    `Received: ${money(entry.amount, shop.currency)} by ${METHOD[entry.method]}`,
    !marks.cancelled && paymentBalance(entry),
    !!shop.receiptFooter && `\n${plain(shop.receiptFooter)}`,
  ]);
}

/** For a customer who owes: call it only with a balance above zero. */
export function reminderText(customer: { balance: string }, shop: { name: string; currency: string }): string {
  return `Hello, this is a gentle reminder from ${plain(shop.name)}. An amount of ${money(customer.balance, shop.currency)} is due on your account. Please pay when it suits you. Thank you.`;
}

/** Opens a chat with a 10-digit Indian number, or lets the person pick one. For a link or a press, never on its own. */
export function whatsAppUrl(phone: string, text: string): string {
  const digits = phone.replace(/\D/g, "");
  return `https://wa.me/${digits.length === 10 ? `91${digits}` : ""}?text=${encodeURIComponent(text)}`;
}
