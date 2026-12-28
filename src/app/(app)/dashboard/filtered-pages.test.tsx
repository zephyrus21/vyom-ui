// @vitest-environment jsdom
// What a line of "Needs attention" opens: the pages take their filter from the address.
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { json, makeMe } from "@/test/dom.tsx";
import { renderStock, server, settle, stockRoutes } from "@/test/stock.tsx";
import ExpensesPage from "../expenses/page.tsx";
import PurchasesPage from "../purchases/page.tsx";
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
