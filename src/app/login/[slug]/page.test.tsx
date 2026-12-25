// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { mount } from "@/test/dom.tsx";
import type { Branding } from "@/shared/schemas.ts";

vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("@/lib/server-api.ts", () => ({ getBranding: vi.fn() }));

const { getBranding } = await import("@/lib/server-api.ts");
const { default: ShopLoginPage } = await import("./page.tsx");

afterEach(() => {
  document.head.innerHTML = "";
});

describe("shop login page", () => {
  it("shows the shop's name and logo on a sheet on its colour", async () => {
    vi.mocked(getBranding).mockResolvedValue({ slug: "bluebird-cafe", name: "Bluebird Cafe", tagline: "Open late", theme: { primary: "#6a2c6e", background: "#fdf6ee" }, logoUrl: "/logo.png" });
    const view = mount(await ShopLoginPage({ params: Promise.resolve({ slug: "bluebird-cafe" }) }));
    const main = view.container.querySelector("main")!;
    expect(main.classList).toContain("bg-primary");
    expect(main.querySelector("style")?.textContent).toContain("--color-primary: #6a2c6e");
    expect(main.querySelector("h1.shop-name")?.textContent).toBe("Bluebird Cafe");
    expect(main.querySelector("img")?.getAttribute("src")).toBe("/logo.png");
    expect(main.textContent).toContain("Open late");
    view.unmount();
  });

  it("links this shop's manifest and theme colour, and no other shop's", async () => {
    const shop: Branding = {
      slug: "bluebird-cafe",
      name: "Bluebird Cafe",
      tagline: "",
      theme: { primary: "#6a2c6e", background: "#fdf6ee" },
      logoUrl: null,
    };
    vi.mocked(getBranding).mockResolvedValue(shop);
    const view = mount(await ShopLoginPage({ params: Promise.resolve({ slug: "bluebird-cafe" }) }));
    expect(getBranding).toHaveBeenCalledWith("bluebird-cafe", expect.any(Headers));
    expect(document.querySelectorAll('link[rel="manifest"]')).toHaveLength(1);
    expect(document.querySelector('link[rel="manifest"]')?.getAttribute("href")).toBe("/manifest/bluebird-cafe");
    expect(document.querySelector('meta[name="theme-color"]')?.getAttribute("content")).toBe("#6a2c6e");
    view.unmount();
  });
});
