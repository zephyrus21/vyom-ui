// @vitest-environment jsdom
import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { B1, makeMe } from "@/test/dom.tsx";
import { renderStock } from "@/test/stock.tsx";
import { useCamera } from "@/components/feature/billing/camera.ts";
import { useStore } from "@/components/feature/expenses/waiting.ts";
import { useUnpricedStore } from "@/components/feature/purchases/unpriced.ts";
import { BottomNav } from "./BottomNav.tsx";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }), usePathname: () => "/dashboard" }));

let view: ReturnType<typeof renderStock> | undefined;
afterEach(() => {
  view?.unmount();
  view = undefined;
  vi.unstubAllGlobals();
  useCamera.setState({ open: false });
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

describe("what waits under More", () => {
  it("is one number for all of it, whose label says what it is made of", () => {
    vi.stubGlobal("fetch", () => new Promise(() => {}));
    view = renderStock(<BottomNav />, makeMe());
    act(() => {
      useStore.setState({ count: 2 });
      useUnpricedStore.setState({ of: B1, count: 1 });
    });
    const more = [...document.querySelectorAll('nav[aria-label="Main"] > button')].find((b) => b.textContent!.startsWith("More"))!;
    expect([...more.querySelectorAll("[aria-label]")].map((e) => [e.textContent, e.getAttribute("aria-label")])).toEqual([["3", "2 waiting for approval, 1 purchase waiting for prices"]]);
    act(() => {
      useStore.setState({ count: 0 });
      useUnpricedStore.setState({ of: null, count: 0 });
    });
    expect(more.textContent).toBe("More");
  });
});

describe("BottomNav scan", () => {
  const places = () => [...document.querySelectorAll('nav[aria-label="Main"] > a, nav[aria-label="Main"] > button')].map((e) => e.getAttribute("aria-label") ?? e.textContent);

  it("has the scan button in the middle, and it opens Billing with the camera", () => {
    vi.stubGlobal("fetch", () => new Promise(() => {}));
    view = renderStock(<BottomNav />, makeMe());
    expect(places()).toEqual(["Today", "Billing", "Scan", "Stock", "More"]);
    const scan = document.querySelector<HTMLAnchorElement>('a[aria-label="Scan"]')!;
    expect(scan.getAttribute("href")).toBe("/billing");
    scan.addEventListener("click", (event) => event.preventDefault());
    act(() => scan.click());
    expect(useCamera.getState().open).toBe(true);
  });

  it("has none for whoever may not bill", () => {
    vi.stubGlobal("fetch", () => new Promise(() => {}));
    view = renderStock(<BottomNav />, makeMe({ role: "Staff", permissions: ["stock.view"] }));
    expect(places()).toEqual(["Stock", "More"]);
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
