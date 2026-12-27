// What a bill and a payment receipt say. The slip, the A4 invoice and the WhatsApp text all take their rows from here,
// so they cannot disagree. Figures are the bill's stored ones: nothing is added up or worked out here.
import type { z } from "zod";
import { hsnSummary } from "@/shared/bill-math.ts";
import type { BillDetail } from "@/shared/billing-schemas.ts";
import type { receiptResponse } from "@/shared/customer-schemas.ts";
import { formatMoney, formatSignedMoney, parseMoney, parseQty, divideRound } from "@/shared/decimal.ts";
import { stateText } from "@/shared/gst-states.ts";
import type { ReturnDetail } from "@/shared/return-schemas.ts";
import { OFFER_NAME } from "./loyalty.ts";
import { moneyText } from "./money.ts";

export type PaymentEntry = z.infer<typeof receiptResponse>;
export type Row = { label: string; value: string };
export type Marks = { copy?: boolean; cancelled?: boolean };

export const COMPOSITION = "Composition taxable person, not eligible to collect tax on supplies";
export const METHOD = { cash: "Cash", upi: "UPI", card: "Card", udhaar: "Udhaar", credit: "Credit used", exchange: "Exchange" } as const;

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

export const taxNames = (bill: { interstate: boolean }) => (bill.interstate ? (["igst"] as const) : (["cgst", "sgst"] as const));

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
  // The offer and the points are part of the discount, each with its own line.
  const offer = bill.loyalty?.offer;
  const spent = bill.loyalty && !isZero(bill.loyalty.value) ? bill.loyalty : null;
  const other = parseMoney(bill.discount) - parseMoney(offer?.amount ?? "0") - parseMoney(spent?.value ?? "0");
  if (other > 0n) {
    // Named only where the amount is that percentage: not with swap lines, nor with an offer no longer shown apart.
    const typed =
      bill.billDiscount?.kind === "percent" &&
      bill.lines.every((l) => !l.swap && isZero(l.lineDiscount)) &&
      other === divideRound(parseMoney(bill.subtotal) * parseMoney(bill.billDiscount.value), 10_000n);
    rows.push({ label: typed ? `Discount (${percent(bill.billDiscount!.value)})` : "Discount", value: money(`-${formatMoney(other)}`, cur) });
  }
  if (offer && !isZero(offer.amount)) rows.push({ label: OFFER_NAME[offer.kind], value: money(`-${offer.amount}`, cur) });
  if (spent) rows.push({ label: `Points used (${spent.used})`, value: money(`-${spent.value}`, cur) });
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

const signedPoints = (n: number) => (n < 0 ? `−${-n}` : String(n));

// What the bill earned and the customer's points just after it. Nothing while loyalty is off (the server leaves it out),
// on a cancelled bill, and where no point is anywhere.
export function billPointsRows(bill: BillDetail): string[] {
  const l = bill.loyalty;
  if (!l || bill.cancelled || (l.earned === 0 && l.used === 0 && l.balance === 0)) return [];
  return [...(l.earned > 0 ? [`Points earned on this bill: ${l.earned}`] : []), `Points after this bill: ${signedPoints(l.balance)}`];
}

/** A cancel entered wrong handed no cash back, whatever amount the bill holds as returned. */
export const NO_CASH = "Entered wrong: no cash was given back.";

export function cancelledRows(bill: BillDetail, timeZone: string): string[] {
  const c = bill.cancelled;
  if (!c) return [];
  // The first is the mark itself, short enough for one line on the narrowest slip.
  const rows = ["CANCELLED", `Cancelled on ${dayOf(c.at, timeZone)}`];
  if (c.noCash) rows.push(NO_CASH);
  else if (c.returnedMethod && !isZero(c.returnedAmount)) {
    rows.push(`Given back (${METHOD[c.returnedMethod]}): ${money(c.returnedAmount, bill.seller.currency)}`);
  }
  return rows;
}

type TaxedLine = { hsn: string; gstRate: string; taxable: string; cgst: string; sgst: string; igst: string };

/** One row per HSN and rate, with money as decimal text. */
export function hsnRows(doc: { lines: TaxedLine[] }) {
  const lines = doc.lines.map((l) => ({
    hsn: l.hsn,
    gstRate: parseMoney(l.gstRate),
    // The summary reads the taxable value and the taxes only.
    amount: 0n,
    lineDiscount: 0n,
    billDiscount: 0n,
    total: 0n,
    taxable: parseMoney(l.taxable),
    cgst: parseMoney(l.cgst),
    sgst: parseMoney(l.sgst),
    igst: parseMoney(l.igst),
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

// ─── What came back ─────────────────────────────────────────────────────────

/** '2 of 3 pcs returned', or null when nothing of the line came back. */
export const returnedText = (line: BillDetail["lines"][number]): string | null => (isZero(line.returned) ? null : `${line.returned} of ${line.qty} ${line.unitName} returned`);

/** The returns made of a bill, and for an exchange's new bill the return it is for. */
export const returnRows = (bill: BillDetail): string[] => [
  ...(bill.exchangeOf ? [`Exchange for return ${bill.exchangeOf.number}`] : []),
  ...bill.returns.map((r) => `Return ${r.number}, ${dayText(r.date)}`),
];

// ─── The return slip ────────────────────────────────────────────────────────

export const returnTitle = (kind: ReturnDetail["kind"]) => (kind === "normal" ? "Return" : "Credit note");

export const againstText = (note: ReturnDetail) =>
  `Against ${note.kind === "gst" ? "invoice" : note.kind === "supply" ? "bill of supply" : "bill"} ${note.billNumber} of ${dayText(note.billDate)}`;

const taxAddedTo = (note: ReturnDetail) => note.kind === "gst" && !note.pricesIncludeGst;

/** What one line adds to the first row of `returnTotals`. */
export const returnAmount = (note: ReturnDetail, line: ReturnDetail["lines"][number]) => (taxAddedTo(note) ? line.taxable : line.total);

/**
 * What stands between a line's quantity and its worth: the price only where the two multiply to the worth, so that no
 * line reads as a wrong sum. A paisa or two on part of a line is rounding; more than that is a discount.
 */
export function returnPrice(note: ReturnDetail, line: ReturnDetail["lines"][number]): string {
  // Paise times thousandths.
  const less = parseMoney(line.price) * parseQty(line.qty) - parseMoney(returnAmount(note, line)) * 1000n;
  return less === 0n ? `price ${money(line.price, note.seller.currency)}` : less > 2000n ? "after discount" : "";
}

/** As `totalRows`: the first row, everything added to it, and the Total (what the return is worth) last. */
export function returnTotals(note: ReturnDetail): Row[] {
  const cur = note.seller.currency;
  const rows: Row[] = [];
  const add = (label: string, value: string) => rows.push({ label, value: money(value, cur) });
  // Part of the bill that was let go is not worth anything when it comes back.
  const goods = parseMoney(note.goods);
  const cut = goods - parseMoney(note.value);
  const roundOff = !isZero(note.roundOff);
  if (taxAddedTo(note)) {
    add("Taxable value", note.taxable);
    for (const t of taxNames(note)) add(t.toUpperCase(), note[t]);
  } else if (roundOff || cut !== 0n) {
    const before = note.roundOff.startsWith("-") ? goods + parseMoney(note.roundOff.slice(1)) : goods - parseMoney(note.roundOff);
    add("Subtotal", formatSignedMoney(before));
  }
  if (roundOff) rows.push({ label: "Round off", value: `${below(note.roundOff) ? "" : "+"}${money(note.roundOff, cur)}` });
  if (cut !== 0n) add("Let go on the bill", formatSignedMoney(-cut));
  add("Total", note.value);
  return rows;
}

// Who holds the credit where it is not the bill's own customer account: the number typed at the return.
export const keeperOf = ({ keptBy }: ReturnDetail): string | null => (keptBy === null ? null : keptBy.name ? `${keptBy.name} (${keptBy.phone})` : keptBy.phone);

/** What staff are told beside what to hand over. */
export function keptText(note: ReturnDetail): string {
  const keeper = keeperOf(note);
  return `${money(note.kept, note.seller.currency)} is kept as credit on the ${keeper === null ? "customer's account" : `account of ${keeper}`}.`;
}

/** Where the value went, only the parts that are not zero: they add up to the Total. */
export function wentRows(note: ReturnDetail): Row[] {
  const parts: [string, string][] = [
    ["Taken off what you owed on this bill", note.lowered],
    [note.exchangeBill ? `Used for the exchange, bill ${note.exchangeBill.number}` : "Used for the exchange", note.exchanged],
    [note.givenMethod ? `Given back (${METHOD[note.givenMethod]})` : "Given back", note.given],
    [`Kept as credit for ${keeperOf(note) ?? "you"}`, note.kept],
    ["Taken off what you owed on other bills", note.covered],
    ["Not given back: written off or let go", note.lost],
  ];
  return parts.filter(([, value]) => !isZero(value)).map(([label, value]) => ({ label, value: money(value, note.seller.currency) }));
}

// What a return did to the points. An exchange's balance is on its new bill.
export function returnPointsRows(note: ReturnDetail): string[] {
  const l = note.loyalty;
  if (!l || (l.back === 0 && l.taken === 0)) return [];
  return [
    ...(l.back !== 0 ? [`Points used on the bill, given back: ${l.back}`] : []),
    ...(l.taken !== 0 ? [`Points taken back: ${l.taken}`] : []),
    note.exchangeBill ? `Your points now are on bill ${note.exchangeBill.number}.` : `Points after this return: ${signedPoints(l.balance)}`,
  ];
}

// Null without an account, and when nothing is owed or held and the return did not touch what was owed. An exchange's
// slip says no balance: the same save may have put udhaar on the new bill, whose paper has it. It names that bill.
export function returnBalance(note: ReturnDetail): string | null {
  // `wentRows` names it already where the goods paid for part of it.
  if (note.exchangeBill) return isZero(note.exchanged) ? `Exchanged: see bill ${note.exchangeBill.number}` : null;
  const balance = note.balanceAfter;
  if (balance === null || (isZero(balance) && [note.lowered, note.kept, note.covered].every(isZero))) return null;
  // The balance is the account's that keeps the credit.
  const keeper = keeperOf(note);
  return below(balance)
    ? `The shop holds ${money(balance.slice(1), note.seller.currency)} for ${keeper ?? "you"}`
    : `Balance owed after this return${keeper === null ? "" : ` by ${keeper}`}: ${money(balance, note.seller.currency)}`;
}

export function paymentBalance(entry: PaymentEntry): string {
  return below(entry.balanceAfter)
    ? `The shop holds ${money(entry.balanceAfter.slice(1), entry.shop.currency)} for you`
    : `Balance still owed: ${money(entry.balanceAfter, entry.shop.currency)}`;
}

// ─── Plain text for WhatsApp ────────────────────────────────────────────────

// WhatsApp has no escape character. A zero-width space on both sides stops a pair of its marks in a name from
// formatting the text; a single mark formats nothing and is left alone.
export const plain = (text: string) =>
  ["*", "_", "~", "`"].reduce((t, mark) => (t.indexOf(mark) === t.lastIndexOf(mark) ? t : t.replaceAll(mark, `\u200B${mark}\u200B`)), text);

export const joined = (parts: (string | false | null | undefined)[]) => parts.filter((p) => typeof p === "string").join("\n");

// WhatsApp may refuse a longer link. The rest of the 4,000 is for the address before the text.
const LINK_TEXT_LIMIT = 3_950;

// The bill as text. One too long for a link keeps its head, its totals and as many first items as fit.
export function billText(bill: BillDetail, timeZone: string, duplicate = false): string {
  return fitted(bill.lines.length, (shown, byHsn) => textWith(bill, timeZone, duplicate, shown, byHsn));
}

function fitted(count: number, write: (shown: number, byHsn: boolean) => string): string {
  const fits = (text: string) => encodeURIComponent(text).length <= LINK_TEXT_LIMIT;
  let shown = count;
  let text = write(shown, true);
  while (shown > 0 && !fits(text)) text = write(--shown, true);
  // Very many different HSN codes: their rows go too, the tax totals stay.
  return fits(text) ? text : write(0, false);
}

export function returnText(note: ReturnDetail, timeZone: string): string {
  const { seller, customer } = note;
  const cur = seller.currency;
  const gst = note.kind === "gst";
  const taxed = note.kind !== "normal";
  return fitted(note.lines.length, (shown, byHsn) => {
    const more = note.lines.length - shown;
    return joined([
      plain(seller.name),
      !!seller.address && plain(seller.address),
      !!seller.phone && `Phone: ${seller.phone}`,
      taxed && !!seller.gstin && `GSTIN: ${seller.gstin}`,
      "",
      returnTitle(note.kind),
      note.kind === "supply" && COMPOSITION,
      `No. ${note.number}`,
      `${dayText(note.date)}, ${timeText(note.at, timeZone)}`,
      againstText(note),
      `Served by: ${plain(note.staffName)}`,
      !!customer?.name && `Customer: ${plain(customer.name)}`,
      taxed && !!customer?.gstin && `Customer GSTIN: ${customer.gstin}`,
      taxed && !!customer?.address && `Address: ${plain(customer.address)}`,
      gst && !!note.placeOfSupply && `Place of supply: ${stateText(note.placeOfSupply)}`,
      "",
      ...note.lines.slice(0, shown).flatMap((l) => [
        plain(l.name),
        gst ? `HSN ${l.hsn} · GST ${percent(l.gstRate)}` : taxed && !!l.hsn && `HSN ${l.hsn}`,
        `  ${[`${l.qty} ${l.unitName}`, returnPrice(note, l)].filter(Boolean).join(" · ")}: ${money(returnAmount(note, l), cur)}`,
      ]),
      more > 0 && `and ${more} more ${more === 1 ? "item" : "items"}`,
      "",
      ...returnTotals(note).map((r) => `${r.label}: ${r.value}`),
      ...(gst
        ? [
            "",
            note.pricesIncludeGst ? "GST included in the prices" : "GST summary",
            ...(byHsn ? hsnRows(note) : []).map(
              (r) => `HSN ${r.hsn} @ ${r.rate}: taxable ${money(r.taxable, cur)}, ${taxNames(note).map((t) => `${t.toUpperCase()} ${money(r[t], cur)}`).join(", ")}`,
            ),
            `Taxable value: ${money(note.taxable, cur)}`,
            ...taxNames(note).map((t) => `${t.toUpperCase()}: ${money(note[t], cur)}`),
          ]
        : []),
      "",
      ...wentRows(note).map((r) => `${plain(r.label)}: ${r.value}`),
      plain(returnBalance(note) ?? "") || null,
      ...returnPointsRows(note),
      !!note.footer && `\n${plain(note.footer)}`,
    ]);
  });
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
      !!returnedText(l) && `  ${returnedText(l)}`,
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
    ...billPointsRows(bill),
    ...returnRows(bill),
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
