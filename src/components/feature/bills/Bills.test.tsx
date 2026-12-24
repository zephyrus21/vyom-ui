// @vitest-environment jsdom
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import BillsPage from "@/app/(app)/bills/page.tsx";
import { button, field, typeInto } from "@/test/dom.tsx";
import { makeBill } from "@/test/bill-detail.ts";
import { billId, found, preview, row, summary, type Summary } from "@/test/bills.ts";
import type { Reply } from "@/test/products.tsx";
import { B1, B2, held, makeMe, pick, renderStock, server, settle, switchBranch } from "@/test/stock.tsx";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }), usePathname: () => "/bills" }));

let view: ReturnType<typeof renderStock> | null = null;
let sent: ReturnType<typeof server>["sent"] = [];

async function show(routes: Record<string, Reply> = {}, me = makeMe()) {
  const api = server({
    "GET /bills/summary": Response.json(summary()),
    "POST /bills/search": Response.json(found([row(1)])),
    "GET /bills/:id": Response.json(makeBill({ id: billId(1), branchId: B1 })),
    ...routes,
  });
  sent = api.sent;
  vi.stubGlobal("fetch", api.fetchMock);
  view = renderStock(<BillsPage />, me);
  await settle();
  return view.container;
}
const page = () => view!.container;
const text = () => document.body.textContent!;
const searches = () => sent.filter((s) => s.path === "/bills/search");
const click = async (element: HTMLElement) => {
  act(() => element.click());
  await settle();
};
const rowButton = (n: number) => [...page().querySelectorAll("button")].find((b) => b.textContent!.includes(row(n).number))!;
const select = (label: string) => field(page(), label) as unknown as HTMLSelectElement;
const wait = () => act(() => new Promise((resolve) => setTimeout(resolve, 300)));

beforeEach(() => vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-24T12:00:00Z") }));
afterEach(() => {
  view?.unmount();
  view = null;
  vi.useRealTimers();
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe("day totals", () => {
  const busy: Summary = summary({
    bills: 12,
    cancellations: 1,
    billPayments: { cash: "950000.50", upi: "200.00", card: "0.00", udhaar: "4000.00", credit: "70.00" },
    short: "3.00",
    udhaarReceived: { cash: "1000.00", upi: "0.00", card: "0.00" },
    udhaarReversed: { cash: "25.00", upi: "0.00", card: "0.00" },
    cancelReturns: { cash: "500.00", upi: "900.00", card: "0.00" },
    creditHandedBack: { cash: "10.00", upi: "0.00", card: "0.00" },
    net: { cash: "950465.50", upi: "-700.00", card: "0.00" },
  });
  const way = (name: string) => page().querySelector(`[aria-label="${name}"]`)!.textContent!;

  it("shows today first, with every figure of the answer in words", async () => {
    await show({ "GET /bills/summary": Response.json(busy) });
    expect(sent.some((s) => s.path === "/bills/summary?date=2026-12-24")).toBe(true);
    expect(way("Cash")).toContain("From bills+ ₹9,50,000.50");
    expect(way("Cash")).toContain("Udhaar received+ ₹1,000");
    expect(way("Cash")).toContain("Udhaar payments reversed− ₹25");
    expect(way("Cash")).toContain("Given back for cancelled bills− ₹500");
    expect(way("Cash")).toContain("Credit handed back− ₹10");
    expect(way("Cash")).toContain("Net for the day₹9,50,465.50");
    expect(way("Cash")).toContain("The drawer should hold ₹9,50,465.50 more than at the start of the day");
    // Rows that are zero and not one of the three always shown are left out.
    expect(way("UPI")).not.toContain("reversed");
    expect(way("UPI")).toContain("Udhaar received+ ₹0");
    expect(way("UPI")).toContain("Net for the day−₹700");
    expect(text()).toContain("Udhaar given (no money received yet)₹4,000");
    expect(text()).toContain("Let go₹3");
    expect(text()).toContain("Paid with credit the shop held₹70");
    expect(text()).toContain("12 bills made, 1 bill cancelled");
  });

  it("says how much less the drawer holds when more went out than came in", async () => {
    await show({ "GET /bills/summary": Response.json(summary({ net: { cash: "-200.00", upi: "0.00", card: "0.00" } })) });
    expect(way("Cash")).toContain("The drawer should hold ₹200 less than at the start of the day");
  });

  it("asks for another day, and a late answer for the earlier one does not replace it", async () => {
    const slow = held();
    await show({
      "GET /bills/summary": ((_init, url) =>
        url.searchParams.get("date") === "2026-12-24" ? slow.answer : Response.json(summary({ date: "2026-12-20", bills: 7 }))) as Reply,
    });
    act(() => typeInto(field(page(), "Day") as HTMLInputElement, "2026-12-20"));
    await settle();
    expect(text()).toContain("7 bills made");
    await slow.release(Response.json(summary({ bills: 99 })));
    await settle();
    expect(text()).toContain("7 bills made");
    expect(text()).not.toContain("99 bills made");
  });

  it("offers Try again when the totals cannot be read", async () => {
    let ok = false;
    await show({ "GET /bills/summary": () => (ok ? Response.json(summary({ bills: 3 })) : Response.json({}, { status: 500 })) });
    ok = true;
    await click(button(page(), "Try again"));
    expect(text()).toContain("3 bills made");
  });
});

describe("list", () => {
  it("shows number, time, customer, total, marks and staff", async () => {
    await show({
      "POST /bills/search": Response.json(found([row(1, { customerName: "Meena", total: "999999.00", udhaar: "40.00", cancelled: true }), row(2)])),
    });
    const first = rowButton(1).textContent!;
    for (const part of ["MN/N2627/0001", "24 Dec 2026", "3:00", "Meena", "₹9,99,999", "Udhaar ₹40", "Cancelled", "Asha"]) expect(first).toContain(part);
    expect(rowButton(2).textContent).not.toContain("Cancelled");
    expect(rowButton(2).textContent).toContain("No customer named");
  });

  it("sends each filter, and keeps the button's count", async () => {
    await show();
    const toggle = [...page().querySelectorAll("button")].find((b) => b.textContent!.startsWith("Filters"))!;
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    await click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    act(() => typeInto(field(page(), "From") as HTMLInputElement, "2026-12-01"));
    act(() => typeInto(field(page(), "To") as HTMLInputElement, "2026-12-20"));
    pick(select("Cancelled"), "no");
    pick(select("On udhaar"), "yes");
    pick(select("Kind of bill"), "supply");
    pick(select("Staff"), billId(900));
    act(() => typeInto(field(page(), "Search by number, name or phone") as HTMLInputElement, " meena "));
    await wait();
    await settle();
    expect(searches().at(-1)!.body).toEqual({
      search: "meena",
      from: "2026-12-01",
      to: "2026-12-20",
      cancelled: false,
      udhaar: true,
      kind: "supply",
      staffId: billId(900),
    });
    expect(toggle.textContent).toBe("Filters (6)");
  });

  it("drops the answer of an older search that arrives late", async () => {
    const slow = held();
    await show({
      "POST /bills/search": ((init) => {
        const body = JSON.parse(init.body as string) as { search?: string };
        if (body.search === "old") return slow.answer;
        return Response.json(found(body.search === "new" ? [row(2)] : [row(1)]));
      }) as Reply,
    });
    const box = field(page(), "Search by number, name or phone") as HTMLInputElement;
    act(() => typeInto(box, "old"));
    await wait();
    act(() => typeInto(box, "new"));
    await wait();
    await settle();
    await slow.release(Response.json(found([row(3)])));
    await settle();
    expect(rowButton(2)).toBeTruthy();
    expect(rowButton(3)).toBeUndefined();
  });

  it("shows more by the cursor, keeping what is there", async () => {
    await show({
      "POST /bills/search": ((init) => {
        const body = JSON.parse(init.body as string) as { before?: string };
        return Response.json(body.before ? found([row(2)]) : found([row(1)], billId(1)));
      }) as Reply,
    });
    await click(button(page(), "Show more"));
    expect(searches().at(-1)!.body).toEqual({ before: billId(1) });
    expect(rowButton(1)).toBeTruthy();
    expect(rowButton(2)).toBeTruthy();
    expect(() => button(page(), "Show more")).toThrow();
  });

  it("says when there are none, and when none match", async () => {
    await show({ "POST /bills/search": Response.json(found([])) });
    expect(text()).toContain("No bills yet in this branch.");
    pick(select("Cancelled"), "yes");
    await settle();
    expect(text()).toContain("No bills match");
    await click(button(page(), "Clear filters"));
    expect(searches().at(-1)!.body).toEqual({});
  });

  it("offers Try again when the list cannot be read", async () => {
    let ok = false;
    await show({ "POST /bills/search": () => (ok ? Response.json(found([row(1)])) : Response.json({}, { status: 500 })) });
    expect(text()).toContain("Bills could not be loaded");
    ok = true;
    await click(button(page(), "Try again"));
    expect(rowButton(1)).toBeTruthy();
  });

  it("starts again for another branch, showing nothing of the first one", async () => {
    const slow = held();
    let calls = 0;
    await show({ "POST /bills/search": () => (calls++ === 0 ? Response.json(found([row(1)])) : slow.answer) });
    switchBranch(B2, makeMe().shop.id);
    await settle();
    expect(rowButton(1)).toBeUndefined();
    expect(searches().at(-1)!.headers["x-branch-id"]).toBe(B2);
  });

  it("marks the row and reads the totals again after a cancel", async () => {
    const cancelled = { at: "2026-12-24T10:00:00.000Z", byName: "Ravi", reason: "x", returnedMethod: "cash" as const, returnedAmount: "100.00" };
    await show({
      [`GET /bills/${billId(1)}/cancel`]: Response.json(preview({ account: null, balance: null, balanceIfGiven: null, balanceIfKept: null })),
      [`POST /bills/${billId(1)}/cancel`]: Response.json({ ...makeBill({ id: billId(1), branchId: B1, cancelled }), notReturned: [] }),
    });
    await click(rowButton(1));
    await click(button(document.body, "Cancel bill"));
    act(() => typeInto(field(document.body, "Reason for cancelling") as HTMLTextAreaElement, "x"));
    act(() => document.querySelector<HTMLInputElement>("#way-cash")!.click());
    await click(document.querySelector<HTMLElement>('[role="dialog"] button[type="submit"]')!);
    await click(button(document.body, "Close"));
    expect(rowButton(1).textContent).toContain("Cancelled");
    expect(sent.filter((s) => s.path.startsWith("/bills/summary"))).toHaveLength(2);
    expect(searches()).toHaveLength(1);
  });

  it("opens a bill, and the focus comes back to its row", async () => {
    await show();
    rowButton(1).focus();
    await click(rowButton(1));
    expect(document.querySelector('[role="dialog"]')!.textContent).toContain("MN/N2627/0001");
    await click(button(document.body, "Close"));
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(document.activeElement).toBe(rowButton(1));
  });
});

describe("rights", () => {
  it("has no page without bill.history, and asks the API nothing", async () => {
    await show({}, makeMe({ role: "Staff", permissions: ["bill.create"] }));
    expect(text()).toContain("don't have permission");
    expect(sent).toEqual([]);
  });
});
