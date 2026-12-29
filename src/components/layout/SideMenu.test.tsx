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

const page = vi.hoisted(() => ({ path: "/settings" }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }), usePathname: () => page.path }));

let view: ReturnType<typeof mount> | undefined;
afterEach(() => {
  view?.unmount();
  view = undefined;
  page.path = "/settings";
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

const links = (root: ParentNode) => [...root.querySelectorAll('nav[aria-label="Main"] a')];
const names = (root: ParentNode) => links(root).map((a) => a.textContent);

describe("SideMenu", () => {
  it("shows every entry to the Owner, with no More", async () => {
    const { container } = await show();
    expect(links(container)).toHaveLength(13);
    expect(container.querySelector("nav button")).toBeNull();
    for (const link of links(container)) {
      expect(link.querySelector("svg")).not.toBeNull();
      expect(link.textContent?.trim()).not.toBe("");
      expect(link.className).toContain("min-h-11");
    }
  });

  it("lists what a Cashier may open", async () => {
    const { container } = await show(<SideMenu />, { role: "Staff", permissions: ROLE_PRESETS.Cashier });
    expect(names(container)).toEqual(["Billing", "Bills", "Customers", "Cash book", "Expenses", "Settings"]);
  });

  it("marks the current page", async () => {
    const { container } = await show();
    expect([...container.querySelectorAll("[aria-current]")].map((a) => [a.textContent, a.getAttribute("aria-current")])).toEqual([["Settings", "page"]]);
  });

  it("shows the expenses waiting on their link", async () => {
    const { container } = await show(<SideMenu />, {}, 3);
    expect(container.querySelector('a[href="/expenses"] [aria-label="3 waiting for approval"]')).not.toBeNull();
  });

  it("is 208 px wide off Billing", async () => {
    page.path = "/settings";
    const { container } = await show();
    expect(container.querySelector("nav")!.className).toContain("xl:w-[208px]");
  });

  it("stays 76 px wide on Billing", async () => {
    page.path = "/billing";
    const { container } = await show();
    expect(container.querySelector("nav")!.className).not.toContain("xl:w-[208px]");
  });
});

describe("the phone's menu", () => {
  it("shows the waiting expenses on More and in its dialog, and marks More for a page under it", async () => {
    // Settings is one of the entries under More on a phone. The layout mounts the side menu too, and it loads the counts.
    const { container } = await show(
      <>
        <SideMenu />
        <BottomNav />
      </>,
      {},
      3,
    );
    const more = container.querySelector("button")!;
    expect(more.textContent).toBe("More3");
    expect(more.getAttribute("aria-current")).toBe("true");
    act(() => more.click());
    const dialog = document.querySelector('[role="dialog"]')!;
    expect([...dialog.querySelectorAll("a")].map((a) => a.textContent)).toContain("Expenses3");
    expect(container.contains(dialog)).toBe(false);
  });

  it("has an icon on every entry, also under More", async () => {
    const { container } = await show(<BottomNav />);
    act(() => button(container, "More").click());
    const all = [...document.querySelectorAll('nav[aria-label="Main"] a, [role="dialog"] a')];
    expect(all).toHaveLength(13);
    for (const link of all) expect(link.querySelector("svg")).not.toBeNull();
    for (const link of all) expect(link.className).toContain("min-h-11");
  });
});

describe("the menu's height", () => {
  it("scrolls within the screen's height, so that every entry can be reached", async () => {
    const { container } = await show();
    const menu = container.querySelector("nav")!.className;
    expect(menu).toContain("overflow-y-auto");
    expect(menu).toContain("h-[calc(100dvh-var(--bar))]");
  });
});
