import { describe, expect, it } from "vitest";
import { countedAtText, kindText, signedMoneyText, whenFor } from "./cashbook.ts";

const TZ = "Asia/Kolkata";

describe("cash book words", () => {
  it("names a line, and tells missing from extra and in from out", () => {
    expect(kindText("count", "-50.00")).toBe("Missing");
    expect(kindText("count", "50.00")).toBe("Extra");
    expect(kindText("move", "-5000.00")).toBe("Moved out");
    expect(kindText("move", "5000.00")).toBe("Moved in");
    expect(kindText("payment", "1.00")).toBe("Udhaar paid back");
  });

  it("writes a signed amount with its sign in front", () => {
    expect(signedMoneyText("-5000.00", "₹")).toBe("− ₹5,000");
    expect(signedMoneyText("500.00", "₹")).toBe("+ ₹500");
  });

  it("says when a drawer was counted: the weekday this week, the date too when older", () => {
    const now = new Date("2026-12-25T10:00:00Z");
    expect(countedAtText("2026-12-24T15:30:00Z", TZ, now)).toBe("Thu 9:00 pm");
    expect(countedAtText("2026-12-10T15:30:00Z", TZ, now)).toBe("Thu 10 Dec, 9:00 pm");
  });

  it("starts on Before it only for a day earlier than the last count's day", () => {
    const at = "2026-12-24T20:00:00Z"; // 25 Dec 1:30 am in the shop
    expect(whenFor("2026-12-24", at, TZ)).toBe("before");
    expect(whenFor("2026-12-25", at, TZ)).toBe("now");
    expect(whenFor("2026-12-24", null, TZ)).toBe("now");
  });
});
