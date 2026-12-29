// @vitest-environment jsdom
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SessionProvider } from "@/components/system/SessionProvider.tsx";
import { useBranch } from "@/lib/branch-store.ts";
import { B1, B2, branchRow, button, json, makeMe, mount, typeInto } from "@/test/dom.tsx";
import { Topbar } from "./Topbar.tsx";

const nav = vi.hoisted(() => ({ path: "/dashboard" }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }), usePathname: () => nav.path }));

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

describe("Topbar search and the top of the page", () => {
  const field = () => document.querySelector<HTMLInputElement>('input[role="combobox"]');
  const key = (init: KeyboardEventInit) => act(() => window.dispatchEvent(new KeyboardEvent("keydown", { cancelable: true, ...init })));
  // Wide: the layout's min-width query matches; a phone: it does not.
  const screen = (wide: boolean) =>
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: wide && query === "(min-width: 1024px)", media: query, addEventListener() {}, removeEventListener() {} }));

  beforeEach(() => {
    nav.path = "/dashboard";
    vi.stubGlobal("fetch", vi.fn());
  });

  it("has the search and New bill in the white part, from the wide layout", () => {
    screen(true);
    mounted = mount(<SessionProvider me={makeMe()}><Topbar /></SessionProvider>);
    expect(field()).not.toBeNull();
    expect(document.querySelector('a[href="/billing"]')?.textContent).toContain("New bill");
  });

  it("keeps the bar on Billing, without a search", () => {
    screen(true);
    nav.path = "/billing";
    mounted = mount(<SessionProvider me={makeMe()}><Topbar /></SessionProvider>);
    expect(field()).toBeNull();
    expect(document.querySelector('a[href="/billing"]')).toBeNull();
  });

  it("has no search without any of its three rights", () => {
    screen(true);
    mounted = mount(<SessionProvider me={makeMe({ role: "Staff", permissions: ["reports.view"] })}><Topbar /></SessionProvider>);
    expect(field()).toBeNull();
  });

  it("has New bill for whoever may bill, without a right to search too", () => {
    screen(true);
    mounted = mount(<SessionProvider me={makeMe({ role: "Staff", permissions: ["bill.create"] })}><Topbar /></SessionProvider>);
    expect(field()).toBeNull();
    expect(document.querySelector('a[href="/billing"]')?.textContent).toContain("New bill");
  });

  it("has New bill only with bill.create", () => {
    screen(true);
    mounted = mount(<SessionProvider me={makeMe({ role: "Staff", permissions: ["bill.history"] })}><Topbar /></SessionProvider>);
    expect(document.querySelector('a[href="/billing"]')).toBeNull();
    expect(field()).not.toBeNull();
  });

  it("Ctrl K focuses the field from the wide layout", () => {
    screen(true);
    mounted = mount(<SessionProvider me={makeMe()}><Topbar /></SessionProvider>);
    key({ key: "k", ctrlKey: true });
    expect(document.activeElement).toBe(field());
  });

  it("Cmd K opens the find dialog on a phone", () => {
    screen(false);
    mounted = mount(<SessionProvider me={makeMe()}><Topbar /></SessionProvider>);
    key({ key: "k", metaKey: true });
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain("Find anything");
  });

  it("Ctrl K does nothing on Billing, and not while another dialog is open", () => {
    screen(false);
    nav.path = "/billing";
    mounted = mount(<SessionProvider me={makeMe()}><Topbar /></SessionProvider>);
    key({ key: "k", ctrlKey: true });
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    nav.path = "/dashboard";
    mounted.unmount();
    mounted = mount(<SessionProvider me={makeMe()}><Topbar /></SessionProvider>);
    openStatus(mounted.container);
    key({ key: "k", ctrlKey: true });
    expect(document.querySelectorAll('[role="dialog"]').length).toBe(1);
    expect(document.body.textContent).not.toContain("Find anything");
  });
});

describe("Topbar: the search of the branch, and the height of the bar", () => {
  const field = () => document.querySelector<HTMLInputElement>('input[role="combobox"]');
  beforeEach(() => {
    nav.path = "/dashboard";
    vi.stubGlobal("fetch", vi.fn(() => new Promise(() => {})));
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: query === "(min-width: 1024px)", media: query, addEventListener() {}, removeEventListener() {} }));
  });

  it("empties the search when the branch changes, so the old branch's answers are not shown", () => {
    mounted = mount(<SessionProvider me={makeMe()}><Topbar /></SessionProvider>);
    act(() => typeInto(field()!, "ab"));
    expect(field()!.value).toBe("ab");
    act(() => useBranch.getState().setActive(makeMe().shop.id, B2));
    expect(field()!.value).toBe("");
  });

  it.each(["/dashboard", "/billing"])("gives the bar its height from lg on %s", (path) => {
    nav.path = path;
    mounted = mount(<SessionProvider me={makeMe()}><Topbar /></SessionProvider>);
    expect(document.querySelector("header")!.className).toContain("lg:h-[var(--bar)]");
  });
});
