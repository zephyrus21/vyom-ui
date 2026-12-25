import { expect, it } from "vitest";
import { kindText } from "@/lib/cashbook.ts";

// An expense entered wrong is undone without any cash coming back, so the line must not say it did.
it("does not call an undone expense money back", () => {
  expect(kindText("expense_undone", "50.00")).toBe("Expense undone");
});
