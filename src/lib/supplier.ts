// Words and figures of the supplier screens. What a payment pays is worked out by the shared rule, never in a component.
import type { z } from "zod";
import { money, dayText } from "@/lib/receipt-text.ts";
import { formatMoney, parseMoney } from "@/shared/decimal.ts";
import { positiveMoney } from "@/shared/product-schemas.ts";
import { payBills, type SupplierEntryKind } from "@/shared/purchases.ts";
import type { supplierBill, supplierResponse } from "@/shared/supplier-schemas.ts";

export type SupplierDetail = z.infer<typeof supplierResponse>;
export type Bill = z.infer<typeof supplierBill>;

export const STATE_TEXT = { paid: "Paid", unpaid: "Unpaid", overdue: "Overdue" } as const;
export const ENTRY_TEXT: Record<SupplierEntryKind, string> = {
  opening: "Owed before Vyom",
  purchase: "Purchase",
  payment: "Payment",
  payment_undone: "Payment undone",
  return: "Goods returned",
  money_back: "Money back",
  return_undone: "Return undone",
  money_back_undone: "Money back undone",
};

/** A balance, signed decimal text: above zero the shop owes, below zero it is an advance. */
export function owedText(balance: string, currency: string): string {
  if (Number(balance) === 0) return "Nothing owed";
  return balance.startsWith("-") ? `They owe you ${money(balance.slice(1), currency)}` : `You owe them ${money(balance, currency)}`;
}
export const isAbove = (amount: string): boolean => !amount.startsWith("-") && Number(amount) > 0;

/** What a bill is called: its own number and theirs. */
export const billName = (b: Bill): string => (b.purchaseId === "opening" ? "Owed before Vyom" : [b.number, b.billNo && `bill ${b.billNo}`, dayText(b.billDate)].filter(Boolean).join(" · "));

/** What `typed` would pay: the bills it goes to, oldest first after the picked ones, and what is left as an advance. */
export function previewPayment(bills: Bill[], typed: string, picks: string[]): { bills: (Bill & { pays: string })[]; advance: string } {
  const parsed = positiveMoney.safeParse(typed);
  if (!parsed.success) return { bills: [], advance: "0.00" };
  // The API gives the newest first. What a bill still owes is what a new payment can pay of it.
  const owing = [...bills].reverse().filter((b) => isAbove(b.left));
  const after = payBills(
    owing.map((b, seq) => ({ id: b.purchaseId, date: b.billDate, seq, amount: parseMoney(b.left) })),
    [],
    [{ seq: 0, amount: parseMoney(parsed.data), picks }],
  );
  const paid = owing.flatMap((b) => {
    const left = after.left.get(b.purchaseId)!;
    const pays = parseMoney(b.left) - left;
    return pays > 0n ? [{ ...b, pays: formatMoney(pays), left: formatMoney(left) }] : [];
  });
  return { bills: paid, advance: formatMoney(after.advance) };
}
