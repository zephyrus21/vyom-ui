import { describe, expect, it } from "vitest";
import { blankForm, createBody, patchBody, type ExpenseValues } from "./expense-form.ts";

const CAT = "00000000-0000-4000-8000-000000000001";
const today = "2026-12-25";
const form = (o: Partial<ExpenseValues> = {}): ExpenseValues => ({ ...blankForm(today), categoryId: CAT, amount: "50", ...o });
const ctx = { today, canPay: true, accounts: 1, lastCountAt: null, timezone: "Asia/Kolkata" };

describe("createBody", () => {
  it("is cash, today, for the common case", () => {
    expect(createBody(form(), ctx).body).toEqual({
      categoryId: CAT, costDate: today, amount: "50.00", gst: null, payee: "", payeeBillNo: "", note: "", months: null,
      pay: { date: today, parts: [{ way: "cash", accountId: null, amount: "50.00" }], lastCountAt: null },
    });
  });

  it("waits without the pay right, unless the cash is already out of the drawer", () => {
    const noPay = { ...ctx, canPay: false };
    expect(createBody(form({ way: "upi" }), noPay).body!.pay).toBeNull();
    expect(createBody(form({ way: "upi", taken: true }), noPay).body!.pay!.parts[0]!.way).toBe("cash");
  });

  it("splits only when the parts add up and no way is used twice", () => {
    const split = (b: string, way: "upi" | "cash" = "upi") => form({ amount: "100", split: [{ way: "cash", accountId: null, amount: "40" }, { way, accountId: null, amount: b }] });
    expect(createBody(split("50"), ctx).errors.parts).toBe("The parts must add up to the amount.");
    expect(createBody(split("60", "cash"), ctx).errors.parts).toBe("Use each way of payment once for each account.");
    expect(createBody(split("60"), ctx).body!.pay!.parts).toHaveLength(2);
  });

  it("asks when the cash moved once the drawer was counted", () => {
    const counted = { ...ctx, lastCountAt: "2026-12-24T15:30:00Z" };
    expect(createBody(form(), counted).body!.pay!.cash).toBe("now");
    expect(createBody(form({ costDate: "2026-12-20" }), counted).body!.pay!.cash).toBe("before");
  });

  it("names the field that is wrong", () => {
    expect(createBody(form({ categoryId: "", amount: "0", costDate: "2026-11-01", gst: "x" }), ctx).errors).toMatchObject({
      categoryId: "Choose what it was for.", amount: expect.any(String), costDate: expect.any(String), gst: expect.any(String),
    });
    expect(createBody(form({ gst: "50" }), ctx).errors.gst).toBe("The GST must be less than the amount.");
  });
});

describe("months it covers", () => {
  it("is a whole number from 2 to 120, or left empty", () => {
    expect(createBody(form({ months: " 12 " }), ctx).body!.months).toBe(12);
    for (const months of ["1", "0", "121", "2.5", "1e1", "a"]) expect(createBody(form({ months }), ctx).errors.months, months).toBe("Enter a number of months from 2 to 120.");
  });
});

describe("patchBody", () => {
  it("sends only what was changed", () => {
    const was = form();
    expect(patchBody(was, { ...was, note: " milk ", gst: "" }, today).body).toEqual({ note: "milk" });
  });
});
