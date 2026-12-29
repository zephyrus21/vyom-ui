// @vitest-environment jsdom
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import BillsPage from "@/app/(app)/bills/page.tsx";
import { apiError, button, field, mount, typeInto } from "@/test/dom.tsx";
import { SessionProvider } from "@/components/system/SessionProvider.tsx";
import { useBranch } from "@/lib/branch-store.ts";
import { makeBill } from "@/test/bill-detail.ts";
import { returnState } from "@/test/returns.ts";
import { billId, found, preview, row, summary, type Summary } from "@/test/bills.ts";
import type { Reply } from "@/test/products.tsx";
import { B1, B2, held, key, makeMe, pick, renderStock, scan, server, settle, switchBranch } from "@/test/stock.tsx";

const nav = vi.hoisted(() => ({ query: "", replace: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), replace: nav.replace }), usePathname: () => "/bills", useSearchParams: () => new URLSearchParams(nav.query) }));
vi.mock("@/components/feature/returns/ReturnView.tsx", () => ({
  ReturnView: ({ returnId, onClose, onOpenBill, place }: { returnId: string; onClose: () => void; onOpenBill?: (id: string) => void; place?: string }) => (
    <div role={place === "beside" && window.matchMedia?.("(min-width: 1024px)").matches ? "region" : "dialog"}>
      <p>{`slip ${returnId}`}</p>
      <button onClick={onClose}>Close slip</button>
      {[2, 9].map((n) => (
        <button key={n} onClick={() => onOpenBill?.(`00000000-0000-4000-8000-00000000000${n}`)}>{`Open bill ${n}`}</button>
      ))}
    </div>
  ),
}));

let view: ReturnType<typeof renderStock> | null = null;
let sent: ReturnType<typeof server>["sent"] = [];

// Seven days to the asked date, as the server answers them.
const DAYS = ["18200.00", "900.00", "-700.00", "0.00", "100.00", "100.00", "9100.00"];
const week: Reply = (_init, url) => {
  const end = Date.parse(url.searchParams.get("date")!);
  return Response.json({ days: DAYS.map((taken, i) => ({ date: new Date(end - (6 - i) * 86_400_000).toISOString().slice(0, 10), taken })) });
};

async function show(routes: Record<string, Reply> = {}, me = makeMe()) {
  const api = server({
    "GET /bills/summary": Response.json(summary({ taken: "9100.00" })),
    "GET /bills/week": week,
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
    returnsGiven: { cash: "0.00", upi: "150.00", card: "0.00" },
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
    expect(way("UPI")).toContain("Given back for returns− ₹150");
    // Only where something was given back; what came back in an exchange is not money and is in no figure.
    expect(way("Cash")).not.toContain("returns");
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

  it("does not count a cancel entered wrong as cash given back", async () => {
    await show({ "GET /bills/summary": Response.json(summary({ cancelWrong: "500.00" })) });
    expect(way("Cash")).toContain("Cancelled bills entered wrong− ₹500");
    expect(way("UPI")).not.toContain("entered wrong");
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
    act(() => typeInto(field(page(), "Other day") as HTMLInputElement, "2026-12-20"));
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

  it("says how each bill was paid, udhaar with its amount only", async () => {
    await show({ "POST /bills/search": Response.json(found([row(1, { paidBy: ["cash", "upi", "udhaar", "credit"], udhaar: "40.00" }), row(2, { paidBy: [] })])) });
    expect(text()).toContain("Paid by");
    expect(rowButton(1).textContent).toContain("Cash, UPI, Credit used");
    expect(rowButton(1).textContent).toContain("Udhaar ₹40");
    expect(rowButton(1).textContent).not.toContain("Udhaar,");
    expect(rowButton(2).textContent).not.toContain("Cash");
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
    const cancelled = { at: "2026-12-24T10:00:00.000Z", byName: "Ravi", reason: "x", returnedMethod: "cash" as const, returnedAmount: "100.00", noCash: false };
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

  it("does not mark a row cancelled after a return", async () => {
    let returned = false;
    const made = { id: billId(50), number: "MN/NC2627/0001", date: "2026-12-24", value: "100.00" };
    await show({
      "GET /bills/:id": () => Response.json(makeBill({ id: billId(1), branchId: B1, returns: returned ? [made] : [] })),
      [`GET /bills/${billId(1)}/return`]: Response.json(returnState({ billId: billId(1) })),
      [`POST /bills/${billId(1)}/returns`]: () => ((returned = true), Response.json({ id: billId(50), number: made.number, given: "500.00", givenMethod: "cash", kept: "0.00", lowered: "0.00" })),
    });
    await click(rowButton(1));
    await click(button(document.body, "Return items"));
    await click(button(document.body, "One more Running shoe"));
    act(() => document.querySelector<HTMLInputElement>("#return-give-money")!.click());
    await click(document.querySelector<HTMLElement>('[role="dialog"] button[type="submit"]')!);
    await click(button(document.body, "Close slip"));
    await click(button(document.body, "Close"));
    expect(rowButton(1).textContent).not.toContain("Cancelled");
    expect(sent.filter((s) => s.path.startsWith("/bills/summary"))).toHaveLength(2);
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
    expect(page().querySelector('[aria-label="Last seven days"]')).toBeNull();
  });
});

describe("returns", () => {
  const given = { id: billId(50), number: "MN/NC2627/0001", kind: "normal", date: "2026-12-24", at: "2026-12-24T09:30:00.000Z", billId: billId(1), billNumber: "MN/N2627/0001", customerName: "Meena", customerPhone: "", value: "500.00", given: "500.00", staffName: "Asha" };
  const views = (name: string) => click(button(page(), name));

  it("filters bills with a return, and without", async () => {
    await show();
    pick(select("Returns"), "yes");
    await settle();
    expect(searches().at(-1)!.body).toEqual({ returned: true });
    pick(select("Returns"), "no");
    await settle();
    expect(searches().at(-1)!.body).toEqual({ returned: false });
  });

  it("lists the returns with their own search and dates, and opens a slip", async () => {
    await show({ "POST /returns/search": Response.json({ items: [given], next: null }) });
    pick(select("Cancelled"), "yes");
    await views("Returns");
    for (const part of ["MN/NC2627/0001", "Bill MN/N2627/0001", "Meena", "₹500", "Asha", "24 Dec 2026"]) expect(text()).toContain(part);
    expect(() => field(page(), "Cancelled")).toThrow();
    act(() => typeInto(field(page(), "From") as HTMLInputElement, "2026-12-01"));
    act(() => typeInto(field(page(), "Search by number, name or phone") as HTMLInputElement, "meena"));
    await wait();
    await settle();
    expect(sent.filter((s) => s.path === "/returns/search").at(-1)!.body).toEqual({ search: "meena", from: "2026-12-01" });
    await click([...page().querySelectorAll("button")].find((b) => b.textContent!.includes("MN/NC2627/0001"))!);
    expect(document.querySelector('[role="dialog"]')!.textContent).toContain(`slip ${billId(50)}`);
    await click(button(document.body, "Close slip"));
    await views("Bills");
    expect(rowButton(1)).toBeTruthy();
  });

  it("says when there are no returns", async () => {
    await show({ "POST /returns/search": Response.json({ items: [], next: null }) });
    await views("Returns");
    expect(text()).toContain("No returns yet in this branch.");
  });
});

describe("a receipt", () => {
  const CODE = "MN/N26270001";
  const found1 = { "GET /bills/by-number": Response.json({ id: billId(1) }) };
  const box = () => field(page(), "Search by number, name or phone") as HTMLInputElement;
  const asked = () => sent.filter((s) => s.path.startsWith("/bills/by-number"));
  const opened = () => document.querySelector('[role="dialog"]')?.textContent ?? "";

  it("opens its bill when scanned anywhere on the screen, and leaves the box empty", async () => {
    await show(found1);
    rowButton(1).focus();
    scan(CODE);
    await settle();
    expect(asked().map((s) => s.path)).toEqual([`/bills/by-number?number=${encodeURIComponent(CODE)}`]);
    expect(opened()).toContain("MN/N2627/0001");
    expect(box().value).toBe("");
  });

  it("opens the bill for a number typed in the box, on Enter only", async () => {
    await show(found1);
    act(() => box().focus());
    act(() => typeInto(box(), "mn/n2627/0001"));
    await wait();
    expect(asked()).toHaveLength(0);
    key("Enter");
    await settle();
    expect(opened()).toContain("MN/N2627/0001");
  });

  it("says when no bill has that number", async () => {
    await show({ "GET /bills/by-number": apiError(404, "NOT_FOUND", "We couldn't find a bill with that number.") });
    scan(CODE);
    await settle();
    expect(document.querySelector('[role="alert"]')!.textContent).toBe(`${CODE}: We couldn't find a bill with that number.`);
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });

  it("brings that message into view, clear of the bar at the bottom", async () => {
    const shown: [string, unknown][] = [];
    Element.prototype.scrollIntoView = function (this: Element, how) {
      shown.push([this.textContent!, how]);
    };
    await show({ "GET /bills/by-number": apiError(404, "NOT_FOUND", "This bill is from the Annex branch.") });
    scan(CODE);
    await settle();
    expect(shown).toEqual([[`${CODE}: This bill is from the Annex branch.`, { block: "center" }]]);
    delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
  });

  it("searches as before for anything else", async () => {
    await show();
    act(() => box().focus());
    act(() => typeInto(box(), "meena"));
    key("Enter");
    await settle();
    expect(asked()).toHaveLength(0);
    expect(searches().at(-1)!.body).toEqual({ search: "meena" });
  });
});

const bars = () => [...page().querySelectorAll<HTMLButtonElement>('[aria-label="Last seven days"] button')];
const height = (b: HTMLButtonElement) => b.querySelector<HTMLElement>("[data-bar]")!.style.height;

describe("the last seven days", () => {
  it("are seven bars named by day and amount, a day below zero without height", async () => {
    await show();
    expect(sent.some((s) => s.path === "/bills/week?date=2026-12-24")).toBe(true);
    expect(bars().map((b) => b.getAttribute("aria-label"))).toEqual([
      "Friday 18 December, ₹18,200 taken",
      "Saturday 19 December, ₹900 taken",
      "Sunday 20 December, −₹700 taken",
      "Monday 21 December, ₹0 taken",
      "Tuesday 22 December, ₹100 taken",
      "Wednesday 23 December, ₹100 taken",
      "Thursday 24 December, ₹9,100 taken",
    ]);
    expect(height(bars()[0]!)).toBe("100%");
    expect(height(bars()[6]!)).toBe("50%");
    expect(height(bars()[2]!)).toBe("0%");
    expect(bars()[6]!.getAttribute("aria-pressed")).toBe("true");
    expect(text()).toContain("Taken today, after money given back₹9,100");
  });

  it("choose the day of the totals and the list, and Clear filters goes back to today", async () => {
    await show({ "GET /bills/summary": ((_init, url) => Response.json(summary({ date: url.searchParams.get("date")!, taken: url.searchParams.get("date") === "2026-12-24" ? "9100.00" : "333.00" }))) as Reply });
    await click(bars()[0]!);
    expect(sent.some((s) => s.path === "/bills/summary?date=2026-12-18")).toBe(true);
    expect(searches().at(-1)!.body).toEqual({ from: "2026-12-18", to: "2026-12-18" });
    expect(text()).toContain("Taken on 18 Dec 2026, after money given back₹333");
    expect(bars()[0]!.getAttribute("aria-pressed")).toBe("true");
    await click(button(page(), "Clear filters"));
    expect(searches().at(-1)!.body).toEqual({});
    expect(text()).toContain("Taken today, after money given back₹9,100");
  });

  it("take any other day from the field, its figure from that day's totals, and emptying it goes back", async () => {
    await show({ "GET /bills/summary": ((_init, url) => Response.json(summary({ date: url.searchParams.get("date")!, taken: "555.00" }))) as Reply });
    const other = () => field(page(), "Other day") as HTMLInputElement;
    act(() => typeInto(other(), "2026-11-05"));
    await settle();
    expect(text()).toContain("Taken on 5 Nov 2026, after money given back₹555");
    expect(sent.filter((s) => s.path.startsWith("/bills/week"))).toHaveLength(1);
    expect(searches().at(-1)!.body).toEqual({ from: "2026-11-05", to: "2026-11-05" });
    act(() => typeInto(other(), ""));
    await settle();
    expect(searches().at(-1)!.body).toEqual({});
  });

  it("leave the page usable when they cannot be read, and can be tried again", async () => {
    let ok = false;
    await show({ "GET /bills/week": ((init, url) => (ok ? (week as (i: RequestInit, u: URL) => Response)(init, url) : Response.json({}, { status: 500 }))) as Reply });
    expect(bars()).toHaveLength(0);
    expect(rowButton(1)).toBeTruthy();
    expect(text()).toContain("How this adds up");
    expect(text()).toContain("after money given back₹9,100");
    expect(text()).toContain("The last seven days could not be loaded.");
    ok = true;
    await click(button(page(), "Try again"));
    expect(bars()).toHaveLength(7);
  });
});

describe("a wide screen", () => {
  it("opens a bill beside the list, marks its row, replaces it, and a cancel updates the row", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: query === "(min-width: 1024px)", addEventListener: () => {}, removeEventListener: () => {} }));
    const cancelled = { at: "2026-12-24T10:00:00.000Z", byName: "Ravi", reason: "x", returnedMethod: "cash" as const, returnedAmount: "100.00", noCash: false };
    const bill = (n: number) => makeBill({ id: billId(n), number: row(n).number, branchId: B1 });
    await show({
      "POST /bills/search": Response.json(found([row(1), row(2)])),
      "GET /bills/:id": ((_init, url) => Response.json(bill(url.pathname.endsWith(billId(1)) ? 1 : 2))) as Reply,
      [`GET /bills/${billId(2)}/cancel`]: Response.json(preview({ account: null, balance: null, balanceIfGiven: null, balanceIfKept: null })),
      [`POST /bills/${billId(2)}/cancel`]: Response.json({ ...makeBill({ id: billId(2), number: row(2).number, branchId: B1, cancelled }), notReturned: [] }),
    });
    const region = () => page().querySelector('[role="region"]')!;
    await click(rowButton(1));
    expect(region().textContent).toContain("Bill MN/N2627/0001");
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(rowButton(1).getAttribute("aria-current")).toBe("true");
    await click(rowButton(2));
    expect(page().querySelectorAll('[role="region"]')).toHaveLength(1);
    expect(region().textContent).toContain("Bill MN/N2627/0002");
    expect(rowButton(1).getAttribute("aria-current")).toBeNull();
    await click(button(document.body, "Cancel bill"));
    // Its own dialog over the page, not inside the panel, and the panel stays.
    const asking = document.querySelector('[role="dialog"]')!;
    expect(region().contains(asking)).toBe(false);
    act(() => typeInto(field(document.body, "Reason for cancelling") as HTMLTextAreaElement, "x"));
    act(() => document.querySelector<HTMLInputElement>("#way-cash")!.click());
    await click(asking.querySelector<HTMLElement>('button[type="submit"]')!);
    expect(document.activeElement).toBe(document.querySelector('[data-testid="cancel-done"]'));
    expect(rowButton(2).textContent).toContain("Cancelled");
  });

  it("marks the bill the panel shows, also after Open bill from a slip, and a row always opens its bill", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: query === "(min-width: 1024px)", addEventListener: () => {}, removeEventListener: () => {} }));
    const made = { id: billId(50), number: "MN/NC2627/0001", date: "2026-12-24", value: "100.00" };
    await show({
      "POST /bills/search": Response.json(found([row(1), row(2)])),
      "GET /bills/:id": ((_init, url) => {
        const n = Number(url.pathname.slice(-1));
        return Response.json(makeBill({ id: billId(n), number: row(n).number, branchId: B1, returns: [made] }));
      }) as Reply,
    });
    const shows = () => page().querySelector('[role="region"] h2')!.textContent;
    const marked = () => [1, 2].filter((n) => rowButton(n).getAttribute("aria-current") === "true");
    const slip = () => click(button(page().querySelector('[role="region"]') as HTMLElement, "MN/NC2627/0001"));
    await click(rowButton(1));
    await slip();
    await click(button(document.body, "Open bill 2"));
    expect(shows()).toBe("Bill MN/N2627/0002");
    expect(marked()).toEqual([2]);
    await click(rowButton(1));
    expect(shows()).toBe("Bill MN/N2627/0001");
    await slip();
    await click(rowButton(1));
    expect(shows()).toBe("Bill MN/N2627/0001");
    expect(marked()).toEqual([1]);
    await slip();
    await click(button(document.body, "Open bill 9"));
    expect(shows()).toBe("Bill MN/N2627/0009");
    expect(marked()).toEqual([]);
  });
});

describe("when something fails or changes", () => {
  const wide = () => vi.stubGlobal("matchMedia", (query: string) => ({ matches: query === "(min-width: 1024px)", addEventListener: () => {}, removeEventListener: () => {} }));

  it("gives the focus back to the button that opened a slip in the panel", async () => {
    wide();
    const made = { id: billId(50), number: "MN/NC2627/0001", date: "2026-12-24", value: "100.00" };
    await show({ "GET /bills/:id": Response.json(makeBill({ id: billId(1), branchId: B1, returns: [made] })) });
    const opener = () => button(page().querySelector('[role="region"]') as HTMLElement, made.number);
    await click(rowButton(1));
    await click(opener());
    await click(button(document.body, "Close slip"));
    expect(document.activeElement).toBe(opener());
  });

  it("shows the bill again when its receipt is scanned while its return's slip is shown", async () => {
    wide();
    const made = { id: billId(50), number: "MN/NC2627/0001", date: "2026-12-24", value: "100.00" };
    await show({
      "GET /bills/:id": Response.json(makeBill({ id: billId(1), branchId: B1, returns: [made] })),
      "GET /bills/by-number": Response.json({ id: billId(1) }),
    });
    await click(rowButton(1));
    await click(button(page().querySelector('[role="region"]') as HTMLElement, made.number));
    expect(text()).toContain(`slip ${made.id}`);
    scan("MN/N26270001");
    await settle();
    expect(text()).not.toContain(`slip ${made.id}`);
    expect(page().querySelector('[role="region"] h2')!.textContent).toBe("Bill MN/N2627/0001");
  });

  it("takes no day after today from Other day", async () => {
    await show();
    const other = field(page(), "Other day") as HTMLInputElement;
    act(() => typeInto(other, "2026-12-31"));
    await settle();
    expect(searches()).toHaveLength(1);
    expect(other.value).toBe("");
  });

  it("reads the returns again after a return saved from the panel", async () => {
    const given = { id: billId(50), number: "MN/NC2627/0001", kind: "normal", date: "2026-12-24", at: "2026-12-24T09:30:00.000Z", billId: billId(2), billNumber: "MN/N2627/0002", customerName: "Meena", customerPhone: "", value: "500.00", given: "500.00", staffName: "Asha" };
    let returned = false;
    await show({
      "POST /returns/search": Response.json({ items: [given], next: null }),
      "GET /bills/:id": () => Response.json(makeBill({ id: billId(2), branchId: B1, returns: returned ? [{ id: billId(50), number: given.number, date: given.date, value: "100.00" }] : [] })),
      [`GET /bills/${billId(2)}/return`]: Response.json(returnState({ billId: billId(2) })),
      [`POST /bills/${billId(2)}/returns`]: () => ((returned = true), Response.json({ id: billId(50), number: given.number, given: "500.00", givenMethod: "cash", kept: "0.00", lowered: "0.00" })),
    });
    const lists = () => sent.filter((s) => s.path === "/returns/search").length;
    await click(button(page(), "Returns"));
    await click([...page().querySelectorAll("button")].find((b) => b.textContent!.includes(given.number))!);
    await click(button(document.body, "Open bill 2"));
    await click(button(document.body, "Return items"));
    await click(button(document.body, "One more Running shoe"));
    act(() => document.querySelector<HTMLInputElement>("#return-give-money")!.click());
    const before = lists();
    await click(document.querySelector<HTMLElement>('[role="dialog"] button[type="submit"]')!);
    expect(lists()).toBe(before + 1);
  });
});

describe("the address opens a bill", () => {
  const opened = () => sent.filter((s) => s.path === `/bills/${billId(7)}`);
  beforeEach(() => {
    nav.query = `id=${billId(7)}`;
    nav.replace.mockClear();
  });
  afterEach(() => {
    nav.query = "";
  });

  it("opens that bill, as a row does", async () => {
    await show({ "GET /bills/:id": Response.json(makeBill({ id: billId(7), branchId: B1 })) });
    expect(opened().length).toBe(1);
  });

  it("says when the bill is not found, and the list stays usable", async () => {
    await show({ "GET /bills/:id": apiError(404, "NOT_FOUND", "That bill is gone.") });
    expect(text()).toContain("That bill is gone.");
    expect(rowButton(1)).toBeTruthy();
  });

  it("takes the id out of the address when the bill closes", async () => {
    await show({ "GET /bills/:id": Response.json(makeBill({ id: billId(7), branchId: B1 })) });
    await click(button(document.body, "Close"));
    expect(nav.replace).toHaveBeenCalledWith("/bills", { scroll: false });
  });
});

describe("the address and the branch", () => {
  const opened = () => sent.filter((s) => s.path === `/bills/${billId(7)}`);
  const closeShown = () => [...document.querySelectorAll("button")].some((b) => b.textContent?.trim() === "Close" || b.getAttribute("aria-label") === "Close");
  const reRender = (me = makeMe()) => view!.rerender(<SessionProvider me={me}><BillsPage /></SessionProvider>);
  beforeEach(() => {
    nav.query = `id=${billId(7)}`;
    nav.replace.mockClear();
  });
  afterEach(() => {
    nav.query = "";
  });
  const bill7: Reply = () => Response.json(makeBill({ id: billId(7), branchId: B1 }));

  it("opens the addressed bill when the branch is chosen late", async () => {
    const api = server({ "GET /bills/summary": Response.json(summary({ taken: "9100.00" })), "GET /bills/week": week, "POST /bills/search": Response.json(found([row(1)])), "GET /bills/:id": bill7 });
    sent = api.sent;
    vi.stubGlobal("fetch", api.fetchMock);
    useBranch.setState({ byShop: {}, activeBranchId: null });
    view = mount(<SessionProvider me={makeMe()}><BillsPage /></SessionProvider>);
    await settle();
    act(() => useBranch.getState().setActive(makeMe().shop.id, B1));
    await settle();
    await settle();
    expect(opened().length).toBe(1);
  });

  it("opens the addressed bill again when the same id is chosen after a row tap", async () => {
    await show({ "GET /bills/:id": bill7 });
    expect(opened().length).toBe(1);
    await click(rowButton(1));
    expect(nav.replace).toHaveBeenCalledWith("/bills", { scroll: false });
    nav.query = "";
    reRender();
    await settle();
    nav.query = `id=${billId(7)}`;
    reRender();
    await settle();
    expect(opened().length).toBe(2);
  });

  it("takes the id out of the address when a receipt's scan opens another bill", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: query === "(min-width: 1024px)", addEventListener: () => {}, removeEventListener: () => {} }));
    await show({ "GET /bills/:id": bill7, "GET /bills/by-number": Response.json({ id: billId(1) }) });
    scan("MN/N26270001");
    await settle();
    expect(nav.replace).toHaveBeenCalledWith("/bills", { scroll: false });
  });

  it("closes the bill when the address loses its id by Back", async () => {
    await show({ "GET /bills/:id": bill7 });
    expect(closeShown()).toBe(true);
    nav.query = "";
    reRender();
    await settle();
    expect(closeShown()).toBe(false);
  });

  it("takes the id out of the address on a branch switch, and does not open the bill again", async () => {
    await show({ "GET /bills/:id": bill7 });
    expect(opened().length).toBe(1);
    act(() => switchBranch(B2, makeMe().shop.id));
    await settle();
    await settle();
    expect(nav.replace).toHaveBeenCalledWith("/bills", { scroll: false });
    expect(opened().length).toBe(1);
  });
});
