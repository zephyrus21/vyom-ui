// @vitest-environment jsdom
import { act, type ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SessionProvider } from "@/components/system/SessionProvider.tsx";
import { button, field, json, makeMe, mount, typeInto } from "@/test/dom.tsx";
import { C1, entry, open as openPage, settle } from "@/test/customers.tsx";
import { useBranch } from "@/lib/branch-store.ts";
import { useUIStore } from "@/lib/ui-store.ts";
import { UndoForm } from "./AccountForms.tsx";
import { CustomerPage } from "./CustomerPage.tsx";
import { PaymentForm } from "./PaymentForm.tsx";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }), usePathname: () => "/customers" }));

const person = { id: "c1", name: "Asha", phone: "9876543210", balance: "500.00" };
let mounted: ReturnType<typeof mount> | undefined;
afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
  vi.unstubAllGlobals();
  localStorage.clear();
});

async function show(ui: ReactNode, lastCountAt: string | null, post: (n: number) => Response) {
  const sent: Record<string, unknown>[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method !== "POST") return url === "/api/cashbook/here" ? json(200, { lastCountAt, today: "2026-12-25" }) : json(404, {});
    sent.push(JSON.parse(init.body as string));
    return post(sent.length);
  }));
  mounted = mount(<SessionProvider me={makeMe()}>{ui}</SessionProvider>);
  await act(async () => {});
  return sent;
}
const press = (name: string) => act(async () => button(document.body, name).click());
const details = () => document.querySelector("details");

describe("udhaar payment and the last count", () => {
  const paid = () => json(201, { receiptNo: "R1", method: "cash", amount: "500.00", balanceAfter: "0.00", shop: { currency: "₹" } });

  it("offers it closed, and sends nothing about it unless chosen", async () => {
    const sent = await show(<PaymentForm person={person} onClose={() => {}} onDone={() => {}} />, "2026-12-24T15:30:00.000Z", () => json(400, { error: { code: "VALIDATION", message: "No." } }));
    expect(details()!.open).toBe(false);
    expect(details()!.textContent).toContain("Taken before the last count?");
    await press("Receive");
    expect(sent[0]).not.toHaveProperty("cash");
    await act(async () => [...details()!.querySelectorAll("input")][1]!.click());
    await press("Receive");
    expect(sent[1]).toMatchObject({ cash: "before", lastCountAt: "2026-12-24T15:30:00.000Z" });
  });

  it("is not offered for UPI, nor for a drawer never counted", async () => {
    await show(<PaymentForm person={person} onClose={() => {}} onDone={() => {}} />, "2026-12-24T15:30:00.000Z", paid);
    await act(async () => document.getElementById("pay-upi")!.click());
    expect(details()).toBeNull();
    mounted!.unmount();
    await show(<PaymentForm person={person} onClose={() => {}} onDone={() => {}} />, null, paid);
    await act(async () => document.getElementById("pay-cash")!.click());
    expect(details()).toBeNull();
  });
});

describe("reversing a payment the drawer was counted after", () => {
  it("asks, keeps the reason and sends again with the answer", async () => {
    const onDone = vi.fn();
    const sent = await show(
      <UndoForm person={person} entry={{ id: "e1", amount: "-500.00", reversible: "500.00" }} what="payment" onClose={() => {}} onDone={onDone} />,
      null,
      (n) => (n === 1 ? json(409, { error: { code: "CASH_QUESTION", message: "The drawer was counted.", details: { lastCountAt: "2026-12-24T15:30:00.000Z" } } }) : json(200, {})),
    );
    await act(async () => typeInto(field(document.body, "Reason"), "entered twice"));
    await press("Continue");
    await press("Undo ₹500");
    expect(document.body.textContent).toContain("Was the cash handed over now?");
    expect((field(document.body, "Reason") as HTMLInputElement).value).toBe("entered twice");
    await act(async () => field(document.body, "Yes").click());
    await press("Continue");
    await press("Undo ₹500");
    expect(sent[1]).toMatchObject({ reason: "entered twice", cashBack: "now" });
  });
});

describe("cash of another branch's drawer", () => {
  it("is named in the question and in what was done", async () => {
    useBranch.getState().setActive(makeMe().shop.id, "b-main");
    const sent = await show(
      <UndoForm person={person} entry={{ id: "e1", amount: "-500.00", reversible: "500.00", method: "cash", branchName: "Annex" }} what="payment" onClose={() => {}} onDone={() => {}} />,
      null,
      (n) => (n === 1 ? json(409, { error: { code: "CASH_QUESTION", message: "The drawer was counted.", details: { lastCountAt: null, branchId: "b-annex", branchName: "Annex" } } }) : json(200, {})),
    );
    await act(async () => typeInto(field(document.body, "Reason"), "entered twice"));
    await press("Continue");
    await press("Undo ₹500");
    expect(document.body.textContent).toContain("Was the cash handed over now, from the drawer of Annex?");
    await act(async () => field(document.body, "Yes").click());
    await press("Continue");
    await press("Undo ₹500");
    expect(sent).toHaveLength(2);
    expect(useUIStore.getState().message).toBe("₹500 undone, from the drawer of Annex");
  });
});

describe("a cancel entered wrong, on the customer's account", () => {
  it("does not say money was handed back", async () => {
    const page = openPage(
      { [`GET /customers/${C1}/entries`]: json(200, { items: [entry(3, { type: "refund", amount: "500.00", method: "cash", noCash: true })], next: null }) },
      { page: <CustomerPage id={C1} onBack={() => {}} onOpen={() => {}} /> },
    );
    mounted = page;
    await settle();
    expect(document.body.textContent).toContain("Entered wrong: no cash was given back");
    expect(document.body.textContent).not.toContain("Money handed back");
  });
});
