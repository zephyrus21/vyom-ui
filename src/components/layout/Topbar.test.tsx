// @vitest-environment jsdom
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SessionProvider } from "@/components/system/SessionProvider.tsx";
import { useBranch } from "@/lib/branch-store.ts";
import { B1, B2, branchRow, button, json, makeMe, mount } from "@/test/dom.tsx";
import { Topbar } from "./Topbar.tsx";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }), usePathname: () => "/dashboard" }));

let mounted: ReturnType<typeof mount> | undefined;
beforeEach(() => {
  useBranch.setState({ byShop: {}, activeBranchId: null });
});
afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
  vi.unstubAllGlobals();
});

const openStatus = (container: HTMLElement) =>
  act(() => {
    (container.querySelector('[aria-haspopup="dialog"]') as HTMLButtonElement).click();
  });

describe("Topbar status", () => {
  it("says Closed for a closed branch, and Open for an open one", () => {
    vi.stubGlobal("fetch", vi.fn());
    mounted = mount(<SessionProvider me={makeMe()}><Topbar /></SessionProvider>);
    const status = () => document.querySelector('[aria-haspopup="dialog"]')?.textContent?.trim();
    expect(status()).toBe("Open");
    act(() => useBranch.getState().setActive(makeMe().shop.id, B2));
    expect(status()).toBe("Closed");
  });
});

describe("Topbar status modal", () => {
  it("closes when the branch it was opened for is no longer the current one, and never acts on the new one", () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    mounted = mount(<SessionProvider me={makeMe()}><Topbar /></SessionProvider>);
    openStatus(mounted.container);
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain("Close Main?");

    act(() => useBranch.getState().setActive(makeMe().shop.id, B2));

    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("does not reopen when the same branch becomes current again", () => {
    vi.stubGlobal("fetch", vi.fn());
    mounted = mount(<SessionProvider me={makeMe()}><Topbar /></SessionProvider>);
    openStatus(mounted.container);
    act(() => useBranch.getState().setActive(makeMe().shop.id, B2));
    act(() => useBranch.getState().setActive(makeMe().shop.id, B1));
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });

  it("sends the change for the branch it was opened for", async () => {
    const fetchMock = vi.fn(async () => json(200, branchRow({ id: B1, name: "Main", code: "MN", isOpen: false })));
    vi.stubGlobal("fetch", fetchMock);
    mounted = mount(<SessionProvider me={makeMe()}><Topbar /></SessionProvider>);
    openStatus(mounted.container);
    await act(async () => button(document.body, "Close branch").click());
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/branch/status");
    expect((init.headers as Record<string, string>)["x-branch-id"]).toBe(B1);
    expect(init.body).toBe(JSON.stringify({ isOpen: false }));
    expect(document.querySelector('[aria-haspopup="dialog"]')?.textContent?.trim()).toBe("Closed");
  });
});

describe("Topbar account menu", () => {
  const link = () => document.querySelector('a[href="/my-pay"]');

  const account = () => document.querySelector('button[aria-label^="Your account"]') as HTMLButtonElement | null;
  const open = (o: Parameters<typeof makeMe>[0]) => {
    vi.stubGlobal("fetch", vi.fn());
    mounted?.unmount();
    mounted = mount(<SessionProvider me={makeMe({ role: "Staff", name: "Asha Rao", ...o })}><Topbar /></SessionProvider>);
  };

  it.each([
    ["My attendance and pay", { ownPay: true, linked: true }],
    ["What I have", { ownPay: false, linked: true }],
  ])("offers %s, also on a phone", (words, o) => {
    open(o);
    expect(account()!.className).not.toMatch(/(^| )hidden( |$)/);
    act(() => account()!.click());
    expect(link()!.textContent).toBe(words);
    // Phones sign out from here: the bar has no room for both.
    expect(button(document.querySelector('[role="dialog"]')!, "Sign out")).toBeTruthy();
    act(() => (link() as HTMLAnchorElement).click());
    expect(link()).toBeNull();
  });

  it("has no menu for a login linked to nobody, and keeps sign out on the bar of a phone", () => {
    open({});
    expect(account()).toBeNull();
    const out = document.querySelector<HTMLButtonElement>('header button[aria-label="Sign out"], header button[title="Sign out"]')!;
    expect(out.className).not.toContain("max-lg:hidden");
  });
});

describe("Topbar and Vyom AI", () => {
  it("shows its button only to who may use it", () => {
    vi.stubGlobal("fetch", vi.fn());
    for (const [permissions, there] of [[["ai.use"], true], [["reports.view"], false]] as const) {
      mounted = mount(<SessionProvider me={makeMe({ role: "Staff", permissions: [...permissions] })}><Topbar /></SessionProvider>);
      expect(mounted.container.querySelector('a[href="/ai"]') !== null).toBe(there);
      mounted.unmount();
    }
    mounted = undefined;
  });
});
