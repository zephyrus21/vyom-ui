// @vitest-environment jsdom
import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useStore } from "@/components/feature/expenses/waiting.ts";
import { SessionProvider } from "@/components/system/SessionProvider.tsx";
import { useBranch } from "@/lib/branch-store.ts";
import { ROLE_PRESETS } from "@/shared/permissions.ts";
import { button, json, makeMe, mount } from "@/test/dom.tsx";
import { BottomNav } from "./BottomNav.tsx";
import { SideMenu } from "./SideMenu.tsx";

const page = vi.hoisted(() => ({ path: "/reports" }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }), usePathname: () => page.path }));

let view: ReturnType<typeof mount> | undefined;
afterEach(() => {
  view?.unmount();
  view = undefined;
  page.path = "/reports";
  vi.unstubAllGlobals();
  useStore.setState({ count: 0, stale: 0 });
  useBranch.setState({ byShop: {}, activeBranchId: null });
});

async function show(menu = <SideMenu />, o: Parameters<typeof makeMe>[0] = {}, waiting = 0) {
  vi.stubGlobal("fetch", vi.fn(async () => json(200, { waitingExpenses: waiting })));
  view = mount(<SessionProvider me={makeMe(o)}>{menu}</SessionProvider>);
  await act(async () => {});
  return view;
}

const links = (root: ParentNode) => [...root.querySelectorAll('nav[aria-label="Main"] a:not([aria-label="Scan"])')];
const names = (root: ParentNode) => links(root).map((a) => a.textContent);

const more = (root: ParentNode) => [...root.querySelectorAll<HTMLButtonElement>("nav button")].find((b) => b.textContent?.startsWith("More"));

describe("SideMenu", () => {
  it("shows the Owner the daily pages around the scan button, and the rest under More", async () => {
    const { container } = await show();
    const places = [...container.querySelectorAll("nav a, nav button")].map((e) => e.getAttribute("aria-label") ?? e.textContent);
    expect(places).toEqual(["Today", "Billing", "Bills", "Customers", "Scan", "Stock", "Purchases", "Cash book", "More"]);
    for (const place of container.querySelectorAll("nav a, nav button")) {
      expect(place.querySelector("svg")).not.toBeNull();
      expect(place.className).toMatch(/min-h-11|size-\[72px\]/);
    }
    act(() => more(container)!.click());
    const dialog = document.querySelector('[role="dialog"]')!;
    expect([...dialog.querySelectorAll("a")].map((a) => a.textContent)).toEqual(["Consumables", "Assets", "Expenses", "Reports", "Staff"]);
    // On a computer the search is at the top of the page.
    expect(dialog.textContent).not.toContain("Find anything");
  });

  it("lists what a Cashier may open, with no More", async () => {
    const { container } = await show(<SideMenu />, { role: "Staff", permissions: ROLE_PRESETS.Cashier });
    expect(names(container)).toEqual(["Billing", "Bills", "Customers", "Cash book", "Expenses"]);
    expect(more(container)).toBeUndefined();
  });

  it("has no scan button without the right to bill", async () => {
    const { container } = await show(<SideMenu />, { role: "Staff", permissions: ROLE_PRESETS.Storekeeper });
    expect(container.querySelector('[aria-label="Scan"]')).toBeNull();
  });

  it("marks the current page, and More for a page under it", async () => {
    const { container } = await show();
    expect(more(container)!.getAttribute("aria-current")).toBe("true");
    view!.unmount();
    page.path = "/stock";
    const again = await show();
    expect([...again.container.querySelectorAll("[aria-current]")].map((a) => [a.textContent, a.getAttribute("aria-current")])).toEqual([["Stock", "page"]]);
  });

  it("shows the expenses waiting on their link, or on More while they are under it", async () => {
    const { container } = await show(<SideMenu />, {}, 3);
    expect(more(container)!.querySelector('[aria-label="3 waiting for approval"]')).not.toBeNull();
    view!.unmount();
    const few = await show(<SideMenu />, { role: "Staff", permissions: ["expense.view", "expense.pay"] }, 3);
    expect(few.container.querySelector('a[href="/expenses"] [aria-label="3 waiting for approval"]')).not.toBeNull();
  });
});

describe("the phone's menu", () => {
  it("shows the waiting expenses on More and in its dialog, and marks More for a page under it", async () => {
    // Reports is one of the entries under More on a phone. The layout mounts the side menu too, and it loads the counts.
    const { container } = await show(
      <>
        <SideMenu />
        <BottomNav />
      </>,
      {},
      3,
    );
    const last = [...container.querySelectorAll("nav")[1]!.querySelectorAll("button")].at(-1)!;
    expect(last.textContent).toBe("More3");
    expect(last.getAttribute("aria-current")).toBe("true");
    act(() => last.click());
    const dialog = document.querySelector('[role="dialog"]')!;
    expect([...dialog.querySelectorAll("a")].map((a) => a.textContent)).toContain("Expenses3");
    expect(container.contains(dialog)).toBe(false);
  });

  it("has an icon on every entry, also under More", async () => {
    const { container } = await show(<BottomNav />);
    act(() => button(container, "More").click());
    const all = [...document.querySelectorAll('nav[aria-label="Main"] a:not([aria-label="Scan"]), [role="dialog"] a')];
    expect(all).toHaveLength(12);
    for (const link of all) expect(link.querySelector("svg")).not.toBeNull();
    for (const link of all) expect(link.className).toContain("min-h-11");
  });
});
