import { describe, expect, it } from "vitest";
import { ALL_PERMISSIONS, type Access, type PermissionKey } from "@/shared/permissions.ts";
import { staffTabs } from "./nav.ts";
import { mayGiveAdvance, mayPay, maySetPay, payText, rateNote } from "./staff.ts";

const owner: Access = { role: "Owner", permissions: ALL_PERMISSIONS };
const who = (...permissions: PermissionKey[]): Access => ({ role: "Staff", permissions });
const rate = (from: string, amount: string, o: object = {}) => ({ from, kind: "monthly" as const, amount, daysOff: "4", holidaysPaid: true, ...o });

describe("the Staff tabs", () => {
  it("shows each only with its right", () => {
    expect(staffTabs(owner)).toEqual(["attendance", "pay", "people"]);
    expect(staffTabs(who("attendance.view"))).toEqual(["attendance"]);
    expect(staffTabs(who("salary.view"))).toEqual(["pay", "people"]);
    expect(staffTabs(who("advance.view"))).toEqual(["people"]);
    expect(staffTabs(who("staff.manage"))).toEqual(["people"]);
    expect(staffTabs(who("attendance.edit", "salary.pay"))).toEqual([]);
  });
});

describe("what may be done with a person's money", () => {
  const other = { mayTouchPay: true };
  it("needs both rights, and never on their own record", () => {
    expect([mayPay(who("salary.pay", "salary.view"), other), mayPay(who("salary.pay"), other), mayPay(who("salary.view"), other)]).toEqual([true, false, false]);
    expect([mayGiveAdvance(who("advance.approve", "advance.view"), other), mayGiveAdvance(who("advance.approve", "salary.view"), other), mayGiveAdvance(who("advance.approve"), other)]).toEqual([true, true, false]);
    expect([maySetPay(who("salary.edit", "salary.view"), other), maySetPay(who("salary.edit"), other)]).toEqual([true, false]);
    const own = { mayTouchPay: false };
    expect([mayPay(owner, own), mayGiveAdvance(owner, own), maySetPay(owner, own)]).toEqual([false, false, false]);
  });
});

describe("pay in words", () => {
  it("names the kind, the amount and the paid days", () => {
    expect(payText(rate("2026-12-01", "12000.00"), "₹")).toBe("₹12,000 a month, 4 paid days off");
    expect(payText(rate("2026-12-01", "12000.00", { daysOff: "1" }), "₹")).toBe("₹12,000 a month, 1 paid day off");
    expect(payText(rate("2026-12-01", "12000.00", { daysOff: "0" }), "₹")).toBe("₹12,000 a month, no paid days off");
    expect(payText(rate("2026-12-01", "500.00", { kind: "daily", daysOff: "0" }), "₹")).toBe("₹500 a day, shop holidays paid");
    expect(payText(rate("2026-12-01", "500.00", { kind: "daily", daysOff: "0", holidaysPaid: false }), "₹")).toBe("₹500 a day, shop holidays not paid");
  });

  it("says which pay a new one follows on, replaces or comes before", () => {
    const rates = [rate("2026-12-01", "10000.00"), rate("2027-03-01", "12000.00")];
    expect(rateNote(rates, "2027-05-01", "₹")).toBe("Follows ₹12,000 a month from 1 Mar 2027.");
    expect(rateNote(rates, "2027-02-01", "₹")).toBe("Follows ₹10,000 a month from 1 Dec 2026. ₹12,000 a month still starts on 1 Mar 2027.");
    expect(rateNote(rates, "2027-03-01", "₹")).toBe("Replaces ₹12,000 a month from 1 Mar 2027.");
    expect(rateNote(rates, "2026-11-01", "₹")).toBe("Counts until ₹10,000 a month starts on 1 Dec 2026.");
    expect(rateNote([], "2027-05-01", "₹")).toBeNull();
    expect(rateNote(rates, "", "₹")).toBeNull();
  });
});
