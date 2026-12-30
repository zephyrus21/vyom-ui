// Fixtures for the customer and udhaar screens.
import { act } from "react";
import { SessionProvider } from "@/components/system/SessionProvider.tsx";
import { useBranch } from "@/lib/branch-store.ts";
import type { PermissionKey } from "@/shared/permissions.ts";
import { B1, B2, makeMe, mount } from "./dom.tsx";
import { server, type Reply } from "./products.tsx";

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
export const C1 = uuid(1);
export const E = (n: number) => uuid(100 + n);
export const BILL = uuid(900);

export const ALL: PermissionKey[] = ["customers.view", "customers.edit", "credit.receive", "credit.manage", "bill.history", "bill.print"];

export const row = (o: Record<string, unknown> = {}) => ({
  id: C1, name: "Nimmi Traders", phone: "9876543210", balance: "1500.00", spend: "125000.00", visits: 7, lastVisit: "2026-12-20", ...o,
});
export const customer = (o: Record<string, unknown> = {}) => ({
  ...row(), gstin: "", stateCode: "", address: "12 Market Road", note: "", creditLimit: null as string | null, version: 3, months: [{ month: "2026-11", spent: "0.00" }, { month: "2026-12", spent: "5000.00" }], ...o,
});
export const entry = (n: number, o: Record<string, unknown> = {}) => ({
  id: E(n), type: "bill", amount: "2000.00", balance: "2000.00", on: "2026-12-20", at: "2026-12-20T05:00:00.000000Z", branchName: "Main",
  method: null, note: "", receiptNo: null, actorName: "Ravi", billId: null, billNumber: null, reverses: null, reversible: null, ...o,
});
export const PAYMENT = entry(2, { type: "payment", amount: "-500.00", balance: "1500.00", method: "upi", receiptNo: "MN/R2627/0001", reversible: "500.00" });
export const SALE = entry(1, { billId: BILL, billNumber: "MN/N2627/0004" });

export const receipt = (o: Record<string, unknown> = {}) => ({
  id: E(9), receiptNo: "MN/R2627/0002", date: "2026-12-24", at: "2026-12-24T06:00:00.000000Z", amount: "500.00", method: "cash", balanceAfter: "1000.00", staffName: "Ravi",
  customer: { name: "Nimmi Traders", phone: "9876543210" },
  shop: { name: "Bakers", tagline: "", currency: "₹", receiptFooter: "" },
  branch: { name: "Main", code: "MN", address: "", phone: "", gstin: "" }, ...o,
});

export const billRow = (o: Record<string, unknown> = {}) => ({
  id: BILL, number: "MN/N2627/0004", kind: "normal", date: "2026-12-20", at: "2026-12-20T05:00:00.000000Z", branchId: B1, branchName: "Main",
  customerName: "Nimmi Traders", customerPhone: "9876543210", total: "2000.00", udhaar: "2000.00", cancelled: false, staffName: "Ravi", ...o,
});

export const answer = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
export const refused = (status: number, code: string, message: string) => answer({ error: { code, message } }, status);
export const nothing = () => new Response(null, { status: 204 });

export function routes(extra: Record<string, Reply> = {}, stored = customer()): Record<string, Reply> {
  return {
    "POST /customers/search": answer({ total: 1, items: [row()] }),
    "GET /customers/owing": answer({ total: 1, owed: "1500.00", paidBack: "500.00", items: [{ id: C1, name: "Nimmi Traders", phone: "9876543210", balance: "1500.00", since: "2026-12-12", days: 12 }] }),
    [`GET /customers/${C1}`]: answer(stored),
    [`GET /customers/${C1}/entries`]: answer({ items: [PAYMENT, SALE], next: null }),
    "POST /bills/search": answer({ items: [billRow()], next: null, staff: [] }),
    ...extra,
  };
}

export function open(extra: Record<string, Reply> = {}, o: { permissions?: PermissionKey[]; role?: "Owner" | "Staff"; path?: string; stored?: ReturnType<typeof customer>; closed?: boolean; page: React.ReactNode }) {
  window.history.pushState(null, "", o.path ?? "/customers");
  const api = server(routes(extra, o.stored));
  globalThis.fetch = api.fetchMock as typeof fetch;
  const me = makeMe({ role: o.role ?? "Staff", permissions: o.permissions ?? ALL, branches: [{ id: B1, name: "Main", code: "MN", isOpen: !o.closed }, { id: B2, name: "Annex", code: "AN", isOpen: true }] });
  useBranch.getState().setActive(me.shop.id, B1);
  return { ...mount(<SessionProvider me={me}>{o.page}</SessionProvider>), sent: api.sent };
}

export const settle = (ms = 0) =>
  act(async () => {
    for (let turn = 0; turn < 6; turn++) await new Promise((resolve) => setTimeout(resolve, ms));
  });
export const press = async (element: HTMLElement) => {
  await act(async () => {
    element.focus();
    element.click();
  });
  await settle();
};

