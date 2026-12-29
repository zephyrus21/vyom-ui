// @vitest-environment jsdom
import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useStore } from "@/components/feature/expenses/waiting.ts";
import { SessionProvider } from "@/components/system/SessionProvider.tsx";
import { useBranch } from "@/lib/branch-store.ts";
import { ROLE_PRESETS } from "@/shared/permissions.ts";
import { button, json, makeMe, mount } from "@/test/dom.tsx";
import { BottomNav } from "./BottomNav.tsx";
import { TopMenu } from "./TopMenu.tsx";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }), usePathname: () => "/settings" }));

let view: ReturnType<typeof mount> | undefined;
afterEach(() => {
  view?.unmount();
  view = undefined;
  vi.unstubAllGlobals();
  useStore.setState({ count: 0, stale: 0 });
  useBranch.setState({ byShop: {}, activeBranchId: null });
});

// Every width query matches up to this window width.
const windowOf = (width: number) =>
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: width >= Number(/min-width: (\d+)px/.exec(query)?.[1] ?? Infinity),
    addEventListener: () => {},
    removeEventListener: () => {},
  }));

async function show(menu = <TopMenu />, o: Parameters<typeof makeMe>[0] = {}, waiting = 0) {
  vi.stubGlobal("fetch", vi.fn(async () => json(200, { waitingExpenses: waiting })));
  view = mount(<SessionProvider me={makeMe(o)}>{menu}</SessionProvider>);
  await act(async () => {});
  return view;
}

const links = (root: ParentNode) => [...root.querySelectorAll('nav[aria-label="Main"] a')];
const names = (root: ParentNode) => links(root).map((a) => a.textContent);

describe("TopMenu", () => {
  it("lists every entry to the Owner on a very wide screen", async () => {
    windowOf(1440);
    const { container } = await show();
    // Twelve entries, room for eight: the last five, Reports among them, are under More.
    expect(names(container)).toEqual(["Dashboard", "Billing", "Bills", "Stock", "Consumables", "Assets", "Purchases"]);
    for (const link of links(container)) expect(link.className).toContain("min-h-11");
  });

  it("lists what a Cashier may open", async () => {
    windowOf(1440);
    const { container } = await show(<TopMenu />, { role: "Staff", permissions: ROLE_PRESETS.Cashier });
    expect(names(container)).toEqual(["Billing", "Bills", "Customers", "Cash book", "Expenses", "Settings"]);
  });

  it("marks the current page", async () => {
    windowOf(1440);
    const { container } = await show();
    expect([...container.querySelectorAll("[aria-current]")].map((a) => [a.textContent, a.getAttribute("aria-current")])).toEqual([["More", "true"]]);
  });

  it("shows the expenses waiting on their entry", async () => {
    windowOf(1440);
    const { container } = await show(<TopMenu />, {}, 3);
    expect(container.querySelector('button [aria-label="3 waiting for approval"]')).not.toBeNull();
  });

  it("puts what does not fit under More, with the count there too", async () => {
    windowOf(1100);
    const { container } = await show(<TopMenu />, {}, 3);
    expect(names(container)).toEqual(["Dashboard", "Billing", "Bills", "Stock"]);
    const more = container.querySelector("button")!;
    expect(more.textContent).toBe("More3");
    expect(more.getAttribute("aria-current")).toBe("true");
    act(() => more.click());
    const inMore = [...document.querySelectorAll('[role="dialog"] a')];
    expect(inMore.map((a) => a.textContent)).toEqual(["Consumables", "Assets", "Purchases", "Customers", "Cash book", "Expenses3", "Reports", "Staff", "Settings"]);
    // Out of the top bar, whose layer would leave it under an open detail.
    expect(container.querySelector('[role="dialog"]')).toBeNull();
  });
});

describe("the phone's menu", () => {
  it("has an icon on every entry, also under More", async () => {
    const { container } = await show(<BottomNav />);
    act(() => button(container, "More").click());
    const all = [...document.querySelectorAll('nav[aria-label="Main"] a, [role="dialog"] a')];
    expect(all).toHaveLength(13);
    for (const link of all) expect(link.querySelector("svg")).not.toBeNull();
    for (const link of all) expect(link.className).toContain("min-h-11");
  });
});
