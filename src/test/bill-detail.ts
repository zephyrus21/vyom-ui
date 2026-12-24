// A BillDetail whose figures come from the shared arithmetic, as the API's do.
import { billTotals, type BillKind, type Discount } from "@/shared/bill-math.ts";
import { formatMoney, formatSignedMoney, parseMoney, parseQty } from "@/shared/decimal.ts";
import type { BillDetail } from "@/shared/billing-schemas.ts";

export type LineSpec = { name?: string; price: string; qty?: string; rate?: string; hsn?: string; discount?: { kind: "percent" | "amount"; value: string } };
export type BillSpec = Partial<Omit<BillDetail, "lines" | "billDiscount" | "kind">> & {
  kind?: BillKind;
  lines?: LineSpec[];
  billDiscount?: { kind: "percent" | "amount"; value: string } | null;
  roundBills?: boolean;
};

const disc = (d: LineSpec["discount"] | null): Discount => (d ? { kind: d.kind, value: parseMoney(d.value) } : null);

export function makeBill(spec: BillSpec = {}): BillDetail {
  const { lines = [{ price: "100" }], kind = "normal", billDiscount = null, roundBills = true, ...rest } = spec;
  const interstate = rest.interstate ?? false;
  const pricesIncludeGst = rest.pricesIncludeGst ?? false;
  const t = billTotals(
    lines.map((l) => ({ price: parseMoney(l.price), qty: parseQty(l.qty ?? "1"), gstRate: parseMoney(l.rate ?? "0"), discount: disc(l.discount) })),
    { kind, interstate, pricesIncludeGst, discount: disc(billDiscount), roundOff: roundBills },
  );
  const money = formatMoney;
  const short = parseMoney(rest.short ?? "0");
  return {
    id: "11111111-1111-4111-8111-111111111111",
    branchId: "22222222-2222-4222-8222-222222222222",
    number: "MN/N2627/0001",
    kind,
    date: "2026-12-24",
    at: "2026-12-24T09:30:00.000Z",
    staffName: "Asha",
    seller: { name: "Sharma Stores", currency: "₹", branchName: "Main", branchCode: "MN", address: "1 MG Road", phone: "9876500000", gstin: kind === "normal" ? "" : "29ABCDE1234F1Z5", stateCode: "29" },
    tagline: "",
    footer: "Thank you",
    customer: null,
    placeOfSupply: kind === "gst" ? "29" : "",
    interstate,
    pricesIncludeGst,
    lines: lines.map((l, i) => {
      const o = t.lines[i]!;
      return {
        name: l.name ?? `Item ${i + 1}`,
        unitName: "pc",
        inPieces: false,
        qty: l.qty ?? "1",
        price: money(parseMoney(l.price)),
        hsn: kind === "gst" ? (l.hsn ?? "6403") : "",
        gstRate: money(parseMoney(l.rate ?? "0")),
        discount: l.discount ? { kind: l.discount.kind, value: money(parseMoney(l.discount.value)) } : null,
        amount: money(o.amount),
        lineDiscount: money(o.lineDiscount),
        billDiscount: money(o.billDiscount),
        taxable: money(o.taxable),
        cgst: money(o.cgst),
        sgst: money(o.sgst),
        igst: money(o.igst),
        total: money(o.total),
        returned: "0",
        swap: false,
      };
    }),
    billDiscount: billDiscount ? { kind: billDiscount.kind, value: money(parseMoney(billDiscount.value)) } : null,
    subtotal: money(t.subtotal),
    discount: money(t.discount),
    taxable: money(t.taxable),
    cgst: money(t.cgst),
    sgst: money(t.sgst),
    igst: money(t.igst),
    roundOff: formatSignedMoney(t.roundOff),
    total: money(t.total),
    short: money(short),
    shortNote: "",
    payments: [{ method: "cash", amount: money(t.total - short) }],
    cashReceived: null,
    change: null,
    udhaar: "0.00",
    balanceAfter: null,
    cancelled: null,
    returns: [],
    exchangeOf: null,
    ...rest,
  };
}
