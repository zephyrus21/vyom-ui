import { describe, expect, it } from "vitest";
import { moneyText, priceRange } from "./money.ts";

describe("moneyText", () => {
  it("groups in the Indian style with two decimals", () => {
    expect(moneyText("1999", "₹")).toBe("₹1,999");
    expect(moneyText("1999.00", "₹")).toBe("₹1,999");
    expect(moneyText("1999.5", "₹")).toBe("₹1,999.50");
    expect(moneyText("1999.50", "₹")).toBe("₹1,999.50");
  });

  it("keeps very large values exact, with no floating-point rounding", () => {
    expect(moneyText("12345678901234567890.99", "₹")).toBe("₹1,23,45,67,89,01,23,45,67,890.99");
    expect(moneyText("9999999999.00", "₹")).toBe("₹9,99,99,99,999");
  });
});

describe("priceRange", () => {
  it("shows one price when every variant has the same price", () => {
    expect(priceRange(["1999.00", "1999.00"], "₹")).toBe("₹1,999");
  });

  it("shows the lowest and highest price when they differ, whatever the order", () => {
    expect(priceRange(["2499.00", "1999.00", "2100.50"], "₹")).toBe("₹1,999 – ₹2,499");
  });
});
