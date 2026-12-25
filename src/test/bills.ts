// Answers of the Bills routes, for tests.
import type { z } from "zod";
import type { billSearchResponse, CancelPreview, daySummaryResponse } from "@/shared/billing-schemas.ts";

export type SearchAnswer = z.infer<typeof billSearchResponse>;
export type Row = SearchAnswer["items"][number];
export type Summary = z.infer<typeof daySummaryResponse>;

export const billId = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

export function row(n: number, o: Partial<Row> = {}): Row {
  return {
    id: billId(n),
    number: `MN/N2627/${String(n).padStart(4, "0")}`,
    kind: "normal",
    date: "2026-12-24",
    at: "2026-12-24T09:30:00.000Z",
    branchId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    branchName: "Main",
    customerName: "",
    customerPhone: "",
    total: "100.00",
    udhaar: "0.00",
    cancelled: false,
    staffName: "Asha",
    paidBy: ["cash"],
    ...o,
  };
}

export const found = (items: Row[], next: string | null = null): SearchAnswer => ({ items, next, staff: [{ id: billId(900), name: "Asha" }] });

const ways = (cash = "0.00", upi = "0.00", card = "0.00") => ({ cash, upi, card });

export function summary(o: Partial<Summary> = {}): Summary {
  return {
    date: "2026-12-24",
    bills: 0,
    cancellations: 0,
    billPayments: { ...ways(), udhaar: "0.00", credit: "0.00" },
    short: "0.00",
    udhaarReceived: ways(),
    udhaarReversed: ways(),
    cancelReturns: ways(),
    cancelWrong: "0.00",
    creditHandedBack: ways(),
    returnsGiven: ways(),
    net: ways(),
    taken: "0.00",
    ...o,
  };
}

export function preview(o: Partial<CancelPreview> = {}): CancelPreview {
  return {
    number: "MN/N2627/0001",
    total: "500.00",
    paid: "500.00",
    udhaar: "0.00",
    reversedWriteOff: "0.00",
    overpaid: "0.00",
    giveBack: "500.00",
    mustKeep: "0.00",
    keepAllowed: true,
    account: "live",
    balance: "300.00",
    balanceIfGiven: "300.00",
    balanceIfKept: "-200.00",
    lines: [{ name: "Wood screw", unitName: "box", inPieces: false, qty: "2", counted: true, problem: null }],
    earlierMonth: false,
    ...o,
  };
}
