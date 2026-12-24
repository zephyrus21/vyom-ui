// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { mount } from "@/test/dom.tsx";
import { DEFAULT_THEME } from "@/shared/theme.ts";

vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn(), useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/lib/server-api.ts", () => ({ getPlatformMe: vi.fn(async () => ({ name: "Platform Admin", email: "admin@example.test" })) }));

const { default: AdminLoginPage } = await import("./login/page.tsx");
const { default: AdminLayout } = await import("./(area)/layout.tsx");

afterEach(() => {
  document.head.innerHTML = "";
});

describe("platform admin pages", () => {
  it("link the Vyom defaults on the sign-in page, never a shop's", () => {
    const view = mount(<AdminLoginPage />);
    expect(document.querySelectorAll('link[rel="manifest"]')).toHaveLength(1);
    expect(document.querySelector('link[rel="manifest"]')?.getAttribute("href")).toBe("/manifest/_");
    expect(document.querySelector('meta[name="theme-color"]')?.getAttribute("content")).toBe(DEFAULT_THEME.primary);
    view.unmount();
  });

  it("link the Vyom defaults in the admin area, never a shop's", async () => {
    const view = mount(await AdminLayout({ children: <p>Shops</p> }));
    expect(document.querySelectorAll('link[rel="manifest"]')).toHaveLength(1);
    expect(document.querySelector('link[rel="manifest"]')?.getAttribute("href")).toBe("/manifest/_");
    view.unmount();
  });
});
