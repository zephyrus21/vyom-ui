// A ReturnDetail whose figures add up, as the API's do.
import { formatMoney, formatSignedMoney, parseMoney } from "@/shared/decimal.ts";
import type { ReturnDetail } from "@/shared/return-schemas.ts";

type LineSpec = { name?: string; qty?: string; price?: string; hsn?: string; gstRate?: string; taxable: string; cgst?: string; sgst?: string; igst?: string };
export type ReturnSpec = Partial<Omit<ReturnDetail, "lines">> & { lines?: LineSpec[] };

export function makeReturn(spec: ReturnSpec = {}): ReturnDetail {
  const { lines = [{ taxable: "100.00" }], kind = "normal", ...rest } = spec;
  const made = lines.map((l, i) => {
    const [taxable, cgst, sgst, igst] = [l.taxable, l.cgst ?? "0", l.sgst ?? "0", l.igst ?? "0"].map(parseMoney);
    return {
      lineNo: i + 1,
      name: l.name ?? `Item ${i + 1}`,
      unitName: "pc",
      inPieces: false,
      qty: l.qty ?? "1",
      price: l.price ?? l.taxable,
      hsn: kind === "gst" ? (l.hsn ?? "6403") : "",
      gstRate: l.gstRate ?? "0.00",
      taxable: formatMoney(taxable!),
      cgst: formatMoney(cgst!),
      sgst: formatMoney(sgst!),
      igst: formatMoney(igst!),
      total: formatMoney(taxable! + cgst! + sgst! + igst!),
      sellable: true,
      stockProblem: null,
    };
  });
  const sum = (key: "taxable" | "cgst" | "sgst" | "igst" | "total") => made.reduce((s, l) => s + parseMoney(l[key]), 0n);
  const roundOff = parseMoney(rest.roundOff ?? "0");
  const goods = sum("total") + roundOff;
  const value = rest.value ?? formatMoney(goods);
  return {
    id: "33333333-3333-4333-8333-333333333333",
    branchId: "22222222-2222-4222-8222-222222222222",
    number: kind === "normal" ? "MN/NC2627/0001" : "MN/C2627/0001",
    kind,
    date: "2026-12-26",
    at: "2026-12-26T09:30:00.000Z",
    staffName: "Ravi",
    billId: "11111111-1111-4111-8111-111111111111",
    billNumber: kind === "normal" ? "MN/N2627/0042" : "MN/2627/0042",
    billDate: "2026-12-20",
    seller: { name: "Sharma Stores", currency: "₹", branchName: "Main", branchCode: "MN", address: "1 MG Road", phone: "9876500000", gstin: kind === "normal" ? "" : "29ABCDE1234F1Z5", stateCode: "29" },
    tagline: "",
    footer: "Thank you",
    customer: null,
    keptBy: null,
    placeOfSupply: kind === "gst" ? "29" : "",
    interstate: false,
    pricesIncludeGst: false,
    lines: made,
    goods: formatMoney(goods),
    roundOff: formatSignedMoney(roundOff),
    value,
    taxable: formatMoney(sum("taxable")),
    cgst: formatMoney(sum("cgst")),
    sgst: formatMoney(sum("sgst")),
    igst: formatMoney(sum("igst")),
    lowered: "0.00",
    exchanged: "0.00",
    given: value,
    givenMethod: "cash",
    kept: "0.00",
    covered: "0.00",
    lost: "0.00",
    balanceAfter: null,
    everything: false,
    reason: "",
    outsideRules: false,
    lateForGst: false,
    exchangeBill: null,
    ...rest,
  };
}
