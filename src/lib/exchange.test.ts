// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import type { BillingProduct } from "@/shared/billing-schemas.ts";
import { exchangeBody, type ReturnState } from "@/shared/return-schemas.ts";
import { bp, vid } from "@/test/billing.ts";
import { returnLine, returnState } from "@/test/returns.ts";
import { EMPTY_CART, addItem, billParts, cartTotals, exchangeCart, exchangeFigures, lineWarning, setLine, type BillSettings, type Cart, type Exchange } from "./cart.ts";
import { billKey, changeBill, forgetCustomers, heldBills, startExchange, syncBill, useBills } from "./held-bills.ts";
import { exchangeBodyOf } from "./payment.ts";

const settings: BillSettings = { pricesIncludeGst: true, roundBills: true, sellWithoutStock: true, kinds: ["normal", "gst"], stateCode: "29" };
// The old bill's shoe: option 0 came back; option 1 costs the same today, option 2 more.
const shoe = bp(1, { name: "Shoe", optionNames: ["Size"] }, { price: "500.00" }, { price: "500.00" }, { price: "600.00" });
const hinge = bp(2, { name: "Hinge" }, { price: "150.00" });
const socks = bp(3, { name: "Socks" }, { price: "400.00" });
const line = (o: Parameters<typeof returnLine>[1] = {}) => returnLine(1, { name: "Shoe", productId: shoe.id, variantId: vid(1, 0), swapPrice: "500.00", unitName: "pcs", ...o });

function exchange(o: Partial<ReturnState> = {}, back = "1", lines = [line()]): Cart {
  const state = returnState({ lines, total: "500.00", standing: { open: "0.00", accountPaid: "0.00", counterPaid: "500.00", otherOpen: "0.00" }, ...o });
  const made: Exchange = { state, back: [{ lineNo: 1, qty: back, sellable: true }], reason: "", outsideRules: false, heldFirst: false };
  return exchangeCart(made);
}
const add = (c: Cart, row: BillingProduct, n = 0, qty = "1") => {
  const made = addItem(c, row, row.variants[n]!.id);
  return setLine(made, made.lines.at(-1)!.key, { qty });
};
const figures = (c: Cart) => exchangeFigures(c, settings)!;

describe("swaps", () => {
  it("an option at the same price costs what was paid, and nothing is left either way", () => {
    const c = add(exchange(), shoe, 1);
    expect(billParts(c, settings)).toMatchObject([{ swapOf: 1, qty: 1000n }]);
    expect(figures(c)).toMatchObject({ value: 50000n, total: 50000n, toPay: 0n, give: 0n, used: 50000n, onUdhaar: 0n });
  });

  it("an even swap stays even after a price rise and a discount on the old bill", () => {
    const paid = line({ figures: { amount: "500.00", lineDiscount: "50.00", billDiscount: "0.00", taxable: "450.00", cgst: "0.00", sgst: "0.00", igst: "0.00", total: "450.00" } });
    const c = add(exchange({ total: "450.00", standing: { open: "0.00", accountPaid: "0.00", counterPaid: "450.00", otherOpen: "0.00" } }, "1", [paid]), shoe, 1);
    expect(figures(c)).toMatchObject({ total: 45000n, toPay: 0n, give: 0n });
    expect(cartTotals(c, settings).lines[0]).toMatchObject({ amount: 50000n, lineDiscount: 5000n });
  });

  it("carries over what was let go, so an even swap is still nothing", () => {
    const c = add(exchange({ short: "5.00", standing: { open: "0.00", accountPaid: "0.00", counterPaid: "495.00", otherOpen: "0.00" } }), shoe, 1);
    expect(figures(c)).toMatchObject({ value: 49500n, short: 500n, toPay: 0n, give: 0n });
  });

  it("keeps the old bill's place of supply and GSTIN where the form leaves them empty", () => {
    const c = add(exchange({ kind: "gst", placeOfSupply: "27", customerGstin: "27ABCDE1234F1Z5" }), shoe, 1);
    expect(billParts(c, settings)[0]!.swapOf).toBe(1);
    expect(billParts({ ...c, customer: null }, settings)[0]!.swapOf).toBe(1);
  });

  it("keeps the old bill's rounding apart from the new items'", () => {
    const paid = line({ figures: { amount: "450.40", lineDiscount: "0.00", billDiscount: "0.00", taxable: "450.40", cgst: "0.00", sgst: "0.00", igst: "0.00", total: "450.40" } });
    const c = add(add(exchange({ total: "450.00" }, "1", [paid]), shoe, 1), bp(9, {}, { price: "150.30" }));
    // 450, as was paid, and the new item rounded by itself: not 600.70 rounded to 601.
    expect(figures(c).total).toBe(60000n);
  });

  it("takes no more than came back: the rest goes at today's price", () => {
    const c = add(exchange(), shoe, 1, "3");
    expect(billParts(c, settings).map((p) => [p.qty, p.swapOf])).toEqual([[1000n, 1], [2000n, undefined]]);
    expect(figures(c)).toMatchObject({ total: 150000n, toPay: 100000n });
    // One line on screen, whatever it is split into.
    expect(cartTotals(c, settings).lines).toHaveLength(1);
    expect(cartTotals(c, settings).lines[0]!.total).toBe(150000n);
  });

  it("shares what came back between lines", () => {
    let c = add(exchange({}, "2", [line({ sold: "2", figures: { amount: "1000.00", lineDiscount: "0.00", billDiscount: "0.00", taxable: "1000.00", cgst: "0.00", sgst: "0.00", igst: "0.00", total: "1000.00" } })]), shoe, 0);
    c = add(c, shoe, 1, "2");
    expect(billParts(c, settings).map((p) => [p.qty, p.swapOf])).toEqual([[1000n, 1], [1000n, 1], [1000n, undefined]]);
  });

  it.each([
    ["another price", () => add(exchange(), shoe, 2)],
    ["another product", () => add(exchange(), bp(9, {}, { price: "500.00" }), 0)],
    ["another kind of bill", () => ({ ...add(exchange({ kind: "gst", placeOfSupply: "29" }), shoe, 1), kind: "normal" as const })],
    ["nothing to swap", () => add(exchange({}, "1", [line({ swapPrice: null })]), shoe, 1)],
    ["pieces for a pack", () => add(exchange({}, "1", [line({ inPieces: true })]), shoe, 1)],
    ["a typed price", () => {
      const c = add(exchange(), bp(1, { asksPrice: true }, { price: "500.00" }), 0);
      return setLine(c, c.lines[0]!.key, { typedPrice: "500" });
    }],
    ["another place of supply", () => ({ ...add(exchange({ kind: "gst", placeOfSupply: "29" }), shoe, 1), customer: { phone: "", name: "", gstin: "", placeOfSupply: "27", address: "" } })],
    ["another GSTIN", () => ({ ...add(exchange({ kind: "gst", placeOfSupply: "29", customerGstin: "29ABCDE1234F1Z5" }), shoe, 1), customer: { phone: "", name: "", gstin: "29AAAAA0000A1Z5", placeOfSupply: "29", address: "" } })],
  ])("is no swap: %s", (_, make) => {
    expect(billParts(make(), settings).every((p) => p.swapOf === undefined)).toBe(true);
  });
});

describe("what is left either way", () => {
  it("to pay when the new items are worth more, to give when less", () => {
    expect(figures(add(add(exchange(), shoe, 1), hinge))).toMatchObject({ toPay: 15000n, give: 0n });
    expect(figures(add(exchange(), socks))).toMatchObject({ toPay: 0n, give: 10000n, used: 40000n });
  });

  const udhaar = { account: "live" as const, customerPhone: "9876543210", customerName: "Ravi", standing: { open: "500.00", accountPaid: "0.00", counterPaid: "0.00", otherOpen: "0.00" } };
  it("puts what came off udhaar back on it, so an even swap is nothing to settle", () => {
    expect(figures(add(exchange(udhaar), shoe, 1))).toMatchObject({ lowered: 50000n, onUdhaar: 50000n, used: 0n, toPay: 0n, give: 0n });
    expect(figures(add(add(exchange(udhaar), shoe, 1), hinge))).toMatchObject({ onUdhaar: 50000n, toPay: 15000n });
    expect(figures(add(exchange(udhaar), socks))).toMatchObject({ onUdhaar: 40000n, toPay: 0n, give: 0n });
  });

  it("uses paid money before udhaar", () => {
    const part = { ...udhaar, standing: { open: "100.00", accountPaid: "0.00", counterPaid: "400.00", otherOpen: "0.00" } };
    expect(figures(add(exchange(part), shoe, 1))).toMatchObject({ used: 40000n, onUdhaar: 10000n, toPay: 0n });
    expect(figures(add(exchange(part), bp(9, {}, { price: "200.00" })))).toMatchObject({ used: 20000n, onUdhaar: 0n, give: 20000n });
  });

  it("puts nothing on udhaar for a deleted account", () => {
    expect(figures(add(exchange({ ...udhaar, account: "deleted" }), shoe, 1))).toMatchObject({ onUdhaar: 0n, toPay: 50000n });
  });

  it("says when less can come back now than was chosen", () => {
    expect(figures(exchange({}, "1", [line({ back: "1", left: "0" })])).stale).toBe(true);
  });
});

describe("the request", () => {
  it("sends no discount on a swap: it was in what was paid", () => {
    const c = add(exchange(), shoe, 1);
    const marked = setLine(c, c.lines[0]!.key, { discount: { kind: "percent", value: 1000n } });
    const body = exchangeBodyOf(marked, settings, { amounts: {}, received: "", letGo: null, note: "", requestKey: "key", give: null, method: null });
    expect(body.bill.lines[0]!.discount).toBeNull();
    expect(body.bill.seenTotal).toBe("500.00");
  });

  it("is what the API takes: lines, swaps, udhaar put back and the figures shown", () => {
    const c = add(add(exchange({ account: "live", customerPhone: "9876543210", customerName: "Ravi", standing: { open: "100.00", accountPaid: "0.00", counterPaid: "400.00", otherOpen: "0.00" } }), shoe, 1), hinge);
    const body = exchangeBodyOf(c, settings, { amounts: { cash: 15000n }, received: "", letGo: null, note: "", requestKey: "6f0f4a3e-9d2e-4c57-9f0b-7f4f6d0c9a11", give: null, method: null });
    expect(exchangeBody.parse(body)).toMatchObject({
      back: { lines: [{ lineNo: 1, qty: "1", sellable: true }], reason: "", outsideRules: false },
      bill: { kind: "normal", seenTotal: "650.00", payments: { cash: "150.00", udhaar: "100.00" }, customer: { phone: "9876543210", name: "Ravi" }, lines: [{ variantId: vid(1, 1), qty: "1", swapOf: 1 }, { variantId: vid(2), qty: "1" }] },
      rest: { give: null },
      seen: { value: "500.00", lowered: "100.00", used: "400.00", give: "0.00", returns: 0 },
    });
    expect(body.bill.lines[1]).not.toHaveProperty("swapOf");
  });
});

it("counts what comes back as in stock again", () => {
  const last = bp(1, { name: "Shoe" }, { price: "500.00", packs: "0" });
  const c = add(exchange(), last, 0);
  expect(lineWarning(c.lines[0]!, c.lines, settings, c.exchange)).toBeNull();
  expect(lineWarning(c.lines[0]!, c.lines, settings)).toContain("None in stock");
});

describe("starting and keeping an exchange", () => {
  const where = { shopId: "shop", branchId: "branch" };
  const made = () => {
    const state = returnState({ account: "live", customerName: "Ravi", customerPhone: "9876543210", lines: [line()] });
    return { state, back: [{ lineNo: 1, qty: "1", sellable: true }], reason: "Ravi's size", outsideRules: false };
  };
  const bill = () => useBills.getState().bills[billKey(where)]!;
  const inProgress = () => changeBill(where, (c) => addItem(c, hinge, vid(2)));
  beforeEach(() => {
    localStorage.clear();
    useBills.setState({ bills: {}, unsaved: false });
  });

  it("holds the bill in progress and takes the customer over", () => {
    inProgress();
    expect(startExchange(where, made())).toBe("ok");
    expect(heldBills.list(where)).toHaveLength(1);
    expect(bill()).toMatchObject({ lines: [], kind: "normal", customer: { phone: "9876543210", name: "Ravi", known: true }, exchange: { heldFirst: true } });
  });

  it("holds nothing where the screen is empty", () => {
    expect(startExchange(where, made())).toBe("ok");
    expect(heldBills.list(where)).toEqual([]);
    expect(bill().exchange?.heldFirst).toBe(false);
  });

  it("changes nothing when 20 bills are held, when one is open, and while a payment has no answer", () => {
    for (let i = 0; i < 20; i++) heldBills.hold(where, EMPTY_CART);
    inProgress();
    const before = bill();
    expect(startExchange(where, made())).toBe("full");
    expect(bill()).toBe(before);
    changeBill(where, (c) => ({ ...c, pending: { body: { requestKey: "k" } as never, at: 1, userId: "u", userName: "U" } }));
    expect(startExchange(where, made())).toBe("pending");
    changeBill(where, () => EMPTY_CART);
    expect(startExchange(where, made())).toBe("ok");
    expect(startExchange(where, made())).toBe("open");
  });

  it("is still there after a reload", () => {
    startExchange(where, made());
    useBills.setState({ bills: {} });
    syncBill(where);
    expect(bill().exchange).toMatchObject({ back: [{ lineNo: 1 }], state: { number: "MN/N2627/0001" }, reason: "Ravi's size" });
  });

  it("is gone for the next person who signs in", () => {
    startExchange(where, made());
    forgetCustomers();
    syncBill(where);
    expect(bill()).toEqual(EMPTY_CART);
    expect(localStorage.getItem(billKey(where))).not.toContain("Ravi");
  });

  it("keeps a sent one, without names and not to be sent again", () => {
    startExchange(where, made());
    changeBill(where, (c) => add(c, shoe, 1));
    const body = exchangeBodyOf(bill(), settings, { amounts: {}, received: "", letGo: null, note: "", requestKey: "key", give: null, method: null });
    changeBill(where, (c) => ({ ...c, pending: { body, at: 1, userId: "u", userName: "U" } }));
    forgetCustomers();
    syncBill(where);
    expect(bill().pending).toMatchObject({ stripped: true, body: { bill: { customer: null }, back: { lines: [{ lineNo: 1 }] } } });
    expect(bill().exchange).toBeDefined();
    expect(localStorage.getItem(billKey(where))).not.toContain("Ravi");
    expect(localStorage.getItem(billKey(where))).not.toContain("9876543210");
  });
});
