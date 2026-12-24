// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { mount } from "@/test/dom.tsx";
import { DEFAULT_THEME } from "@/shared/theme.ts";
import { AuthCard } from "./AuthCard.tsx";

afterEach(() => {
  document.head.innerHTML = "";
});

describe("AuthCard manifest link", () => {
  it("links the shop's own manifest and theme colour when given a shop", () => {
    const view = mount(
      <AuthCard shop={{ slug: "acme", name: "Acme", logoUrl: null, theme: { primary: "#1f5f99", background: "#f4f8fc" } }} title="Acme">
        <p />
      </AuthCard>,
    );
    expect(document.querySelector('link[rel="manifest"]')?.getAttribute("href")).toBe("/manifest/acme");
    expect(document.querySelector('meta[name="theme-color"]')?.getAttribute("content")).toBe("#1f5f99");
    view.unmount();
  });

  it("links the Vyom defaults when there is no shop", () => {
    const view = mount(
      <AuthCard shop={null} title="Sign in">
        <p />
      </AuthCard>,
    );
    expect(document.querySelector('link[rel="manifest"]')?.getAttribute("href")).toBe("/manifest/_");
    expect(document.querySelector('meta[name="theme-color"]')?.getAttribute("content")).toBe(DEFAULT_THEME.primary);
    view.unmount();
  });
});
