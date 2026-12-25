import { describe, expect, it } from "vitest";
import { billText, returnText, totalRows, billPointsRows, returnPointsRows } from "@/lib/receipt-text.ts";
import { greetingText, monthDayProblem, monthDayValue } from "@/lib/loyalty.ts";
import { makeBill } from "@/test/bill-detail.ts";
import { EMPTY_CART, addItem } from "@/lib/cart.ts";
import { billBodyOf } from "@/lib/payment.ts";
import { bp, vid } from "@/test/billing.ts";
import { makeReturn } from "@/test/return-detail.ts";

const TZ = "Asia/Kolkata";
const WORDS = /point|offer|birthday|anniversary/i;
const loyalty = { offer: { kind: "birthday" as const, amount: "100.00" }, used: 250, value: "25.00", earned: 8, balance: 18 };
const bill = () => makeBill({ lines: [{ price: "1000" }], billDiscount: { kind: "amount", value: "175" }, loyalty });

describe("typed points where none can be used", () => {
  const rates = { enabled: true, earnPoints: 1, earnPer: 10000n, pointsPerRupee: 10, minPoints: 20, offerPercent: 0n, offerCap: 0n };
  const settings = { pricesIncludeGst: true, roundBills: true, sellWithoutStock: true, kinds: ["normal" as const], stateCode: "", loyalty: rates };
  const product = bp(1, {}, { price: "100.00" });
  const cart = (points: number) => ({ ...addItem(EMPTY_CART, product, vid(1, 0)), customer: { phone: "9876543210", name: "", gstin: "", placeOfSupply: "", address: "" }, loyalty: { phone: "9876543210", points, offer: null, use: "30" } });
  const body = (points: number) => billBodyOf(cart(points), settings, { amounts: {}, received: "", letGo: null, note: "", requestKey: "k" });
  it("are neither taken off the total nor sent", () => {
    expect(body(12)).not.toHaveProperty("points");
    expect(body(12).seenTotal).toBe("100.00");
    expect(body(40)).toMatchObject({ points: 30, seenTotal: "97.00" });
  });
});

describe("a bill's paper", () => {
  it("gives the offer and the points their own lines, and they still add up", () => {
    expect(totalRows(bill()).map((r) => [r.label, r.value])).toEqual([
      ["Subtotal", "₹1,000"],
      ["Discount", "−₹50"],
      ["Birthday offer", "−₹100"],
      ["Points used (250)", "−₹25"],
      ["Total", "₹825"],
    ]);
  });

  it("has no other discount line when the offer and points are all of it", () => {
    const b = makeBill({ lines: [{ price: "1000" }], billDiscount: { kind: "amount", value: "125" }, loyalty });
    expect(totalRows(b).map((r) => r.label)).toEqual(["Subtotal", "Birthday offer", "Points used (250)", "Total"]);
  });

  it("says what was earned and the points after it, and so does WhatsApp", () => {
    expect(billPointsRows(bill())).toEqual(["Points earned on this bill: 8", "Points after this bill: 18"]);
    expect(billText(bill(), TZ)).toContain("Points earned on this bill: 8");
    expect(billText(bill(), TZ)).toContain("Birthday offer: −₹100");
  });

  it("says nothing without loyalty, on a cancelled bill, or where there are no points at all", () => {
    expect(billText(makeBill(), TZ)).not.toMatch(WORDS);
    expect(billPointsRows(makeBill({ loyalty: { offer: null, used: 0, value: "0.00", earned: 0, balance: 0 } }))).toEqual([]);
    expect(billPointsRows(makeBill({ loyalty, cancelled: { at: "2026-12-25T05:00:00.000Z", byName: "R", reason: "x", returnedMethod: null, returnedAmount: "0.00", noCash: false } }))).toEqual([]);
  });
});

describe("a return's paper", () => {
  const points = { back: 30, taken: 4, balance: 26 };
  it("says what came back and what was taken, in plain words", () => {
    const note = makeReturn({ loyalty: points });
    expect(returnPointsRows(note)).toEqual(["Points used on the bill, given back: 30", "Points taken back: 4", "Points after this return: 26"]);
    expect(returnText(note, TZ)).toContain("Points taken back: 4");
  });
  it("leaves the points of an exchange to the new bill", () => {
    const note = makeReturn({ loyalty: points, exchangeBill: { id: "1", number: "MN/N2627/0050" } });
    expect(returnPointsRows(note)).toEqual(["Points used on the bill, given back: 30", "Points taken back: 4", "Your points now are on bill MN/N2627/0050."]);
  });
  it("says nothing when no point moved, or without loyalty", () => {
    expect(returnPointsRows(makeReturn({ loyalty: { back: 0, taken: 0, balance: 9 } }))).toEqual([]);
    expect(returnText(makeReturn(), TZ)).not.toMatch(WORDS);
  });
});

describe("a day and a month", () => {
  it.each([
    ["-", null],
    ["02-29", null],
    ["12-31", null],
    ["04-31", "April has only 30 days."],
    ["02-30", "February has only 29 days."],
    ["-05", "Choose both the day and the month, or neither."],
    ["05-", "Choose both the day and the month, or neither."],
  ])("%s", (value, problem) => expect(monthDayProblem(value)).toBe(problem));
  it("is sent as MM-DD, and nothing as null", () => {
    expect([monthDayValue("02-29"), monthDayValue("-")]).toEqual(["02-29", null]);
  });
});

describe("the greeting", () => {
  const rates = { enabled: true, earnPoints: 1, earnPer: 10000n, pointsPerRupee: 10, minPoints: 100, offerPercent: 1000n, offerCap: 20000n };
  const base = { name: "Meena", shop: "Sharma Stores", currency: "₹", occasion: "birthday" as const, today: true, day: "24 Dec", points: 120, offer: true, rates };
  it("promises no offer that is not due, or that the shop does not have", () => {
    expect(greetingText({ ...base, offer: false })).not.toContain("offer");
    expect(greetingText({ ...base, rates: { ...rates, offerCap: 0n } })).not.toContain("offer");
  });
  it("names the occasion, the offer and the points", () => {
    expect(greetingText(base)).toBe("Happy birthday, Meena! Best wishes from Sharma Stores.\nOur birthday offer: 10% off, up to ₹200.\nYou have 120 points with us, worth ₹12.");
  });
  it("says when it is coming, and leaves out what there is none of", () => {
    expect(greetingText({ ...base, name: "", occasion: "anniversary", today: false, day: "28 Dec", points: 0, offer: false, rates })).toBe(
      "Hello! Sharma Stores wishes you a happy anniversary on 28 Dec.",
    );
  });
});

describe("the percentage of a bill discount", () => {
  const tenOff = () => makeBill({ kind: "supply", lines: [{ price: "1000" }], billDiscount: { kind: "percent", value: "10" } });
  const label = (b: ReturnType<typeof makeBill>) => totalRows(b).find((r) => r.label.startsWith("Discount"))!.label;

  it("is named only where the amount is that percentage", () => {
    expect(label(tenOff())).toBe("Discount (10%)");
    // Reprinted with loyalty off: the offer's 100 is part of the discount.
    expect(label({ ...tenOff(), discount: "200.00" })).toBe("Discount");
  });

  it("is not named on a bill with swap lines", () => {
    const bill = tenOff();
    expect(label({ ...bill, lines: [...bill.lines, { ...bill.lines[0]!, swap: true, billDiscount: "0.00" }] })).toBe("Discount");
  });
});
