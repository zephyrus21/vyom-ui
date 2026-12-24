// A ReturnState and a ReturnDetail for tests. The figures of a line are those of a sale without tax or discount.
import type { ReturnState } from "@/shared/return-schemas.ts";

type Line = ReturnState["lines"][number];

export function returnLine(lineNo: number, o: Partial<Line> & { total?: string } = {}): Line {
  const { total = "500.00", ...rest } = o;
  const sold = rest.sold ?? "1";
  const back = rest.back ?? "0";
  return {
    lineNo,
    productId: `00000000-0000-4000-8000-${String(lineNo).padStart(12, "0")}`,
    variantId: `00000000-0000-4000-8000-${String(lineNo * 1000 + 500_000).padStart(12, "0")}`,
    swapPrice: null,
    name: `Item ${lineNo}`,
    unitName: "pc",
    inPieces: false,
    price: total,
    sold,
    back,
    left: String(Number(sold) - Number(back)),
    whole: true,
    figures: { amount: total, lineDiscount: "0.00", billDiscount: "0.00", taxable: total, cgst: "0.00", sgst: "0.00", igst: "0.00", total },
    returnable: true,
    counted: true,
    problem: null,
    passedDate: null,
    ...rest,
  };
}

/** Two items, ₹500 and ₹300, paid at the counter by a walk-in; every way is on. */
export function returnState(o: Partial<ReturnState> = {}): ReturnState {
  return {
    billId: "11111111-1111-4111-8111-111111111111",
    number: "MN/N2627/0001",
    kind: "normal",
    date: "2026-12-24",
    customerName: "",
    customerPhone: "",
    customerGstin: "",
    customerAddress: "",
    placeOfSupply: "",
    account: null,
    lines: [returnLine(1, { name: "Running shoe" }), returnLine(2, { name: "Socks", total: "300.00", sold: "3" })],
    total: "800.00",
    short: "0.00",
    rounded: true,
    goodsBack: "0.00",
    valueBack: "0.00",
    ways: { money: true, exchange: true, credit: true },
    lastDay: null,
    late: false,
    lateForGst: false,
    standing: { open: "0.00", accountPaid: "0.00", counterPaid: "800.00", otherOpen: "0.00" },
    returns: [],
    ...o,
  };
}
