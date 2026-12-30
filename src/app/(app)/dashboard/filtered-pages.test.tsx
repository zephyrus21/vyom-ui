// @vitest-environment jsdom
// What a line of "Needs attention" opens: the pages take their filter from the address.
import { act, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { afterEach, describe, expect, it, vi } from "vitest";
import { json, makeMe } from "@/test/dom.tsx";
import { renderStock, server, settle, stockRoutes } from "@/test/stock.tsx";
import CustomersPage from "../customers/page.tsx";
import ExpensesPage from "../expenses/page.tsx";
import PurchasesPage from "../purchases/page.tsx";
import StaffPage from "../staff/page.tsx";
import StockPage from "../stock/page.tsx";

vi.mock("next/navigation", async () => await import("@/test/navigation.ts"));

let view: ReturnType<typeof renderStock> | undefined;
afterEach(() => {
  view?.unmount();
  view = undefined;
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
});

// Every other request fails, which the pages show without breaking.
async function open(url: string, page: ReactNode, me = makeMe()) {
  window.history.replaceState(null, "", url);
  const api = server(stockRoutes());
  vi.stubGlobal("fetch", (input: string, init?: RequestInit) => api.fetchMock(input, init).catch(() => (api.sent.length, json(500, {}))));
  view = renderStock(page, me);
  await settle(100);
  return api.sent;
}

describe("a page opened from the dashboard", () => {
  it.each([
    ["low", "status=low"],
    ["expiring", "status=expiring"],
  ])("shows the stock that is %s", async (status, asked) => {
    const sent = await open(`/stock?status=${status}`, <StockPage />);
    expect(sent.find((s) => s.path.startsWith("/products?"))!.path).toContain(asked);
  });

  it("shows the expenses that wait", async () => {
    const sent = await open("/expenses?state=waiting", <ExpensesPage />);
    expect(sent.find((s) => s.path === "/expenses/search")!.body).toEqual({ state: "waiting" });
  });

  it("shows the purchases without prices", async () => {
    const sent = await open("/purchases?state=prices_missing", <PurchasesPage />);
    expect(sent.find((s) => s.path === "/purchases/search")!.body).toEqual({ state: "prices_missing" });
  });

  it("does not sort by overdue for someone who may not see what is owed", async () => {
    const me = makeMe({ role: "Staff", permissions: ["suppliers.view"] });
    const sent = await open("/purchases?tab=suppliers&sort=overdue", <PurchasesPage />, me);
    expect(sent.find((s) => s.path.startsWith("/suppliers?"))!.path).toContain("sort=name");
  });

  it("shows the suppliers, the most overdue first", async () => {
    const sent = await open("/purchases?tab=suppliers&sort=overdue", <PurchasesPage />);
    expect(sent.find((s) => s.path.startsWith("/suppliers?"))!.path).toContain("sort=overdue");
  });
});

// The top's "Needs you" is on every page, so its lines also lead to the page one is on.
describe("a line opened on its own page", () => {
  const go = async (url: string) => {
    act(() => useRouter().push(url));
    await settle(100);
  };
  it("narrows the stock", async () => {
    const sent = await open("/stock", <StockPage />);
    await go("/stock?status=low");
    expect(sent.filter((s) => s.path.startsWith("/products?")).at(-1)!.path).toContain("status=low");
  });
  it("narrows the expenses", async () => {
    const sent = await open("/expenses", <ExpensesPage />);
    await go("/expenses?state=waiting");
    expect(sent.filter((s) => s.path === "/expenses/search").at(-1)!.body).toEqual({ state: "waiting" });
  });
  it("narrows the purchases, and changes to the suppliers and back", async () => {
    const sent = await open("/purchases", <PurchasesPage />);
    await go("/purchases?tab=suppliers&sort=overdue");
    expect(sent.filter((s) => s.path.startsWith("/suppliers?")).at(-1)!.path).toContain("sort=overdue");
    await go("/purchases?state=prices_missing");
    expect(sent.filter((s) => s.path === "/purchases/search").at(-1)!.body).toEqual({ state: "prices_missing" });
  });
  it("changes the tab of Staff", async () => {
    await open("/staff?tab=people", <StaffPage />);
    const tab = () => document.querySelector('[id^="staff-tab"][aria-pressed="true"]')!.textContent;
    expect(tab()).toBe("People");
    await go("/staff?tab=attendance");
    expect(tab()).toBe("Attendance");
  });
});

describe("a shortcut of the dashboard", () => {
  const dialog = () => document.querySelector('[role="dialog"]')?.textContent ?? "";
  it("opens Stock in on the Stock page, for whoever may take stock in", async () => {
    await open("/stock?do=in", <StockPage />);
    expect(dialog()).toContain("Stock in");
    // Done once: neither a reload nor another branch opens it again.
    expect(window.location.search).toBe("");
    view!.unmount();
    await open("/stock?do=in", <StockPage />, makeMe({ role: "Staff", permissions: ["stock.view"] }));
    expect(dialog()).toBe("");
  });

  it("opens Add expense on the Expenses page, for whoever may record one", async () => {
    await open("/expenses?do=add", <ExpensesPage />);
    expect(dialog()).toContain("expense");
    expect(window.location.search).toBe("");
    view!.unmount();
    await open("/expenses?do=add", <ExpensesPage />, makeMe({ role: "Staff", permissions: ["expense.view"] }));
    expect(dialog()).toBe("");
  });

  it("opens Customers at Udhaar", async () => {
    await open("/customers?tab=udhaar", <CustomersPage />);
    expect(document.body.textContent).toContain("Receive a payment");
  });
});
