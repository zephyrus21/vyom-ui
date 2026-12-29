// @vitest-environment jsdom
import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { makeMe } from "@/test/dom.tsx";
import { renderStock } from "@/test/stock.tsx";
import { BottomNav } from "./BottomNav.tsx";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }), usePathname: () => "/dashboard" }));

let view: ReturnType<typeof renderStock> | undefined;
afterEach(() => {
  view?.unmount();
  view = undefined;
  vi.unstubAllGlobals();
});

describe("BottomNav", () => {
  it("names the dashboard Today, first, and it is still the dashboard", () => {
    vi.stubGlobal("fetch", () => new Promise(() => {}));
    view = renderStock(<BottomNav />, makeMe());
    const first = document.querySelector<HTMLAnchorElement>('nav[aria-label="Main"] a')!;
    expect(first.textContent).toBe("Today");
    expect(first.getAttribute("href")).toBe("/dashboard");
    expect(first.getAttribute("aria-current")).toBe("page");
  });
});

describe("BottomNav search", () => {
  const more = () => [...document.querySelectorAll<HTMLButtonElement>("nav[aria-label=\"Main\"] button")].find((b) => b.textContent?.includes("More"));

  it("puts Find anything first in More, and it opens the search", () => {
    vi.stubGlobal("fetch", () => new Promise(() => {}));
    view = renderStock(<BottomNav />, makeMe());
    act(() => more()!.click());
    const first = document.querySelector<HTMLButtonElement>('[role="dialog"] ul button')!;
    expect(first.textContent).toBe("Find anything");
    act(() => first.click());
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain("Find anything");
    expect(document.querySelector('input[role="combobox"]')).not.toBeNull();
  });

  it("puts a More in the bar for the search when every place is in the bar", () => {
    vi.stubGlobal("fetch", () => new Promise(() => {}));
    view = renderStock(<BottomNav />, makeMe({ role: "Staff", permissions: ["stock.view"] }));
    expect(more()).toBeDefined();
    act(() => more()!.click());
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain("Find anything");
  });

  it("has no More and no search without any of its rights", () => {
    vi.stubGlobal("fetch", () => new Promise(() => {}));
    view = renderStock(<BottomNav />, makeMe({ role: "Staff", permissions: ["reports.view"] }));
    expect(more()).toBeUndefined();
  });
});
