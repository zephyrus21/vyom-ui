import { describe, expect, it } from "vitest";
import { bp, vid } from "@/test/billing.ts";
import { EMPTY_CART, addItem, type BillSettings } from "./cart.ts";
import { addMethod, amountsOf, billBodyOf, chooseMethod, quickAmounts, removeMethod, startPay, typeAmount } from "./payment.ts";

const caps = { credit: 0n };
const settings: BillSettings = { pricesIncludeGst: true, roundBills: true, sellWithoutStock: true, kinds: ["normal"], stateCode: "" };

describe("amounts", () => {
  it("puts the whole total on the chosen method", () => {
    expect(amountsOf(startPay("upi"), 54000n, caps).amounts).toEqual({ upi: 54000n });
  });

  it("gives a second method the rest, as the first is changed", () => {
    let pay = addMethod(startPay("cash"), "upi", amountsOf(startPay("cash"), 54000n, caps));
    expect(amountsOf(pay, 54000n, caps).amounts).toEqual({ cash: 54000n, upi: 0n });
    pay = typeAmount(pay, "cash", "100");
    expect(amountsOf(pay, 54000n, caps)).toMatchObject({ amounts: { cash: 10000n, upi: 44000n }, missing: 0n, over: 0n });
  });

  it("says what is missing and what is too much, never below zero", () => {
    expect(amountsOf(typeAmount(startPay("cash"), "cash", "500"), 54000n, caps)).toMatchObject({ missing: 4000n, over: 0n });
    let pay = addMethod(startPay("cash"), "upi", amountsOf(startPay("cash"), 54000n, caps));
    pay = typeAmount(pay, "cash", "600");
    expect(amountsOf(pay, 54000n, caps)).toMatchObject({ amounts: { cash: 60000n, upi: 0n }, missing: 0n, over: 6000n });
  });

  it("refuses a barcode or nonsense as an amount", () => {
    expect(amountsOf(typeAmount(startPay("cash"), "cash", "89010012"), 54000n, caps).problems.cash).toContain("barcode");
    expect(amountsOf(typeAmount(startPay("cash"), "cash", "-5"), 54000n, caps).problems.cash).toBeDefined();
  });

  it("takes no more credit than the shop holds", () => {
    expect(amountsOf(startPay("credit"), 54000n, { credit: 20000n }).amounts).toEqual({ credit: 20000n });
  });

  it("forgets a method taken off, and choosing again starts over", () => {
    const two = addMethod(startPay("cash"), "upi", amountsOf(startPay("cash"), 100n, caps));
    expect(removeMethod(two, "upi").methods).toEqual(["cash"]);
    expect(chooseMethod(two, "card")).toMatchObject({ methods: ["card"], auto: "card", split: false });
  });
});

describe("quick amounts", () => {
  it("are the next hundred, five hundred and two thousand above what is to be paid, each once", () => {
    expect(quickAmounts(56500n)).toEqual([60000n, 100000n, 200000n]);
    expect(quickAmounts(169800n)).toEqual([170000n, 200000n]);
    expect(quickAmounts(200000n)).toEqual([210000n, 250000n, 400000n]);
    expect(quickAmounts(0n)).toEqual([]);
  });
});

describe("the request", () => {
  it("sends what was seen, and only payments above zero", () => {
    const hinge = bp(2, { name: "Hinge" }, { price: "45.00" });
    const cart = addItem(EMPTY_CART, hinge, vid(2));
    const body = billBodyOf(cart, settings, { amounts: { cash: 4500n, upi: 0n }, received: "50", letGo: null, note: "", requestKey: "k" });
    expect(body).toEqual({
      requestKey: "k",
      kind: "normal",
      lines: [{ variantId: vid(2), inPieces: false, qty: "1", discount: null, seen: { price: "45.00", gstRate: "5.00" } }],
      discount: null,
      customer: null,
      payments: { cash: "45.00" },
      cashReceived: "50.00",
      seenTotal: "45.00",
      seen: { pricesIncludeGst: true, roundBills: true },
    });
  });

  it("sends a typed price only for a product that asks, and GST details only on a GST invoice", () => {
    const repair = bp(4, { name: "Repair", asksPrice: true });
    let cart = addItem(EMPTY_CART, repair, vid(4));
    cart = { ...cart, lines: [{ ...cart.lines[0]!, typedPrice: "150" }], customer: { phone: "98765 43210", name: "Asha", gstin: "", placeOfSupply: "27", address: "Pune" } };
    const body = billBodyOf(cart, settings, { amounts: { udhaar: 15000n }, received: "", letGo: null, note: "", requestKey: "k" });
    expect(body.lines[0]).toMatchObject({ typedPrice: "150.00", seen: { price: "0.00" } });
    expect(body.customer).toEqual({ phone: "98765 43210", name: "Asha", gstin: "", placeOfSupply: "", address: "" });
  });
});
