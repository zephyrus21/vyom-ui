// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { mount } from "@/test/dom.tsx";
import { DEFAULT_THEME } from "@/shared/theme.ts";
import { AppManifest } from "./AppManifest.tsx";

afterEach(() => {
  document.head.innerHTML = "";
});

describe("AppManifest", () => {
  it("links the shop's manifest and theme colour", () => {
    const view = mount(<AppManifest slug="acme" theme={{ primary: "#1f5f99", background: "#f4f8fc" }} />);
    expect(document.querySelector('link[rel="manifest"]')?.getAttribute("href")).toBe("/manifest/acme");
    expect(document.querySelector('meta[name="theme-color"]')?.getAttribute("content")).toBe("#1f5f99");
    view.unmount();
  });

  it("links the Vyom defaults where there is no shop", () => {
    const view = mount(<AppManifest slug={null} theme={DEFAULT_THEME} />);
    expect(document.querySelector('link[rel="manifest"]')?.getAttribute("href")).toBe("/manifest/_");
    expect(document.querySelector('meta[name="theme-color"]')?.getAttribute("content")).toBe(DEFAULT_THEME.primary);
    view.unmount();
  });
});
