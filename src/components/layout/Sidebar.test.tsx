// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { SessionProvider } from "@/components/system/SessionProvider.tsx";
import { ROLE_PRESETS } from "@/shared/permissions.ts";
import { makeMe, mount } from "@/test/dom.tsx";
import { Sidebar } from "./Sidebar.tsx";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }), usePathname: () => "/settings" }));

const menuOf = (container: HTMLElement) => [...container.querySelectorAll('nav[aria-label="Main"] a')];

describe("Sidebar menu", () => {
  it("lists every entry, each with an icon, to the Owner", () => {
    const view = mount(
      <SessionProvider me={makeMe({ role: "Owner" })}>
        <Sidebar />
      </SessionProvider>,
    );
    const links = menuOf(view.container);
    expect(links.map((a) => a.textContent)).toEqual(["Billing", "Bills", "Stock", "Customers", "Cash book", "Expenses", "Settings"]);
    for (const link of links) expect(link.querySelector("svg")).not.toBeNull();
    for (const link of links) expect(link.className).toContain("min-h-11");
    view.unmount();
  });

  it("lists what a Cashier may open", () => {
    const view = mount(
      <SessionProvider me={makeMe({ role: "Staff", permissions: ROLE_PRESETS.Cashier })}>
        <Sidebar />
      </SessionProvider>,
    );
    expect(menuOf(view.container).map((a) => a.textContent)).toEqual(["Billing", "Bills", "Customers", "Cash book", "Expenses", "Settings"]);
    view.unmount();
  });
});
