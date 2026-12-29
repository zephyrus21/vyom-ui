// @vitest-environment jsdom
import { act } from "react";
import { describe, expect, it, vi } from "vitest";
import { BranchGate } from "@/components/system/BranchGate.tsx";
import { SessionProvider } from "@/components/system/SessionProvider.tsx";
import { button, json, makeMe, mount } from "@/test/dom.tsx";
import { Settings } from "./Settings.tsx";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }), usePathname: () => "/settings" }));

const tabs = () => [...document.querySelectorAll('[aria-label="Settings sections"] button')].map((tab) => tab.textContent);

describe("Settings tabs", () => {
  it("opens the tab named in the address", () => {
    const { unmount } = mount(<SessionProvider me={makeMe()}><Settings tab="staff" /></SessionProvider>);
    expect(document.querySelector('[aria-label="Settings sections"] [aria-pressed="true"]')?.textContent).toBe("Logins and roles");
    unmount();
  });

  it("shows Shop, Branches, Logins and roles and My account to the Owner, and marks the open one", () => {
    const { unmount } = mount(<SessionProvider me={makeMe()}><Settings /></SessionProvider>);
    expect(tabs()).toEqual(["Shop", "Branches", "Products", "Logins and roles", "My account", "Activity"]);
    expect(document.querySelector('[aria-label="Settings sections"] [aria-pressed="true"]')?.textContent).toBe("Shop");
    unmount();
  });

  it("shows Activity last, only with activity.view, also to someone with that right alone", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json(200, { items: [], next: null, people: [] })));
    const viewer = makeMe({ role: "Staff", permissions: ["activity.view"] });
    const { unmount, container } = mount(<SessionProvider me={viewer}><Settings /></SessionProvider>);
    expect(tabs()).toEqual(["My account", "Activity"]);
    await act(async () => button(container, "Activity").click());
    expect(container.querySelector("#activity-kind")).not.toBeNull();
    unmount();
    const other = mount(<SessionProvider me={makeMe({ role: "Staff", permissions: ["staff.manage"] })}><Settings /></SessionProvider>);
    expect(tabs()).not.toContain("Activity");
    other.unmount();
    vi.unstubAllGlobals();
  });

  it("reaches the sections from a row of tabs above them, with no cards", () => {
    const { unmount, container } = mount(<SessionProvider me={makeMe()}><Settings /></SessionProvider>);
    const nav = container.querySelector('[aria-label="Settings sections"]')!;
    expect(nav.classList).toContain("overflow-x-auto"); // on a phone the row scrolls, not the page
    expect(nav.nextElementSibling!.querySelector("h2")).not.toBeNull();
    expect(container.querySelector("section.shadow-card")).toBeNull();
    unmount();
  });

  it("shows Logins and roles without Shop or Branches to a staff manager who may not change the store", () => {
    const manager = makeMe({ role: "Staff", permissions: ["staff.manage"] });
    const { unmount } = mount(<SessionProvider me={manager}><Settings /></SessionProvider>);
    expect(tabs()).toEqual(["Logins and roles", "My account"]);
    unmount();
  });

  it("hides Logins and roles from someone with store.settings but not staff.manage", () => {
    const shopOnly = makeMe({ role: "Staff", permissions: ["store.settings"] });
    const { unmount } = mount(<SessionProvider me={shopOnly}><Settings /></SessionProvider>);
    expect(tabs()).toEqual(["Shop", "Branches", "Products", "My account"]);
    unmount();
  });

  it("shows Products with only the lists card to someone with store.lists, and asks for no shop settings", async () => {
    const fetchMock = vi.fn(async (_url: string) => json(200, { categories: [], units: [], reasons: [], assetCategories: [] }));
    vi.stubGlobal("fetch", fetchMock);
    const lister = makeMe({ role: "Staff", permissions: ["store.lists"] });
    const { unmount, container } = mount(<SessionProvider me={lister}><Settings /></SessionProvider>);
    expect(tabs()).toEqual(["Products", "My account"]);
    await act(async () => button(container, "Products").click());
    expect(container.textContent).toContain("Categories");
    expect(container.textContent).not.toContain("Low stock level");
    const urls = fetchMock.mock.calls.map(([url]) => url);
    expect(urls).toContain("/api/lists");
    expect(urls).not.toContain("/api/shop/settings");
    unmount();
    vi.unstubAllGlobals();
  });

  it("shows Products with only the stock settings card to someone with store.settings, and asks for no lists", async () => {
    const fetchMock = vi.fn(async (_url: string) => json(200, { usesOptions: true, usesExpiry: true, usesPacks: false, pricesIncludeGst: true, lowStockLevel: "5", expiringSoonDays: 7 }));
    vi.stubGlobal("fetch", fetchMock);
    const settingsOnly = makeMe({ role: "Staff", permissions: ["store.settings"] });
    const { unmount, container } = mount(<SessionProvider me={settingsOnly}><Settings /></SessionProvider>);
    await act(async () => button(container, "Products").click());
    expect(container.textContent).toContain("Low stock level");
    expect(container.textContent).not.toContain("Categories");
    const urls = fetchMock.mock.calls.map(([url]) => url);
    expect(urls).toContain("/api/shop/settings");
    expect(urls).not.toContain("/api/lists");
    unmount();
    vi.unstubAllGlobals();
  });

  it("shows only My account to staff without store.settings, with no tab bar", () => {
    const staff = makeMe({ role: "Staff", permissions: [], branches: [] });
    const { unmount } = mount(<SessionProvider me={staff}><Settings /></SessionProvider>);
    expect(tabs()).toEqual([]);
    expect(document.body.textContent).toContain("My account");
    unmount();
  });

  it("a staff member with no branch sees the notice with My account below it, and no tabs", () => {
    const staff = makeMe({ role: "Staff", permissions: ["store.settings"], branches: [] });
    const { unmount } = mount(
      <SessionProvider me={staff}>
        <BranchGate>
          <Settings />
        </BranchGate>
      </SessionProvider>,
    );
    expect(document.body.textContent).toContain("You have not been assigned to a branch.");
    expect(document.body.textContent).toContain("My account");
    expect(tabs()).toEqual([]);
    unmount();
  });
});
