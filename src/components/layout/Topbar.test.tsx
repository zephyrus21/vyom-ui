// @vitest-environment jsdom
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SessionProvider } from "@/components/system/SessionProvider.tsx";
import { useBranch } from "@/lib/branch-store.ts";
import { B1, B2, apiError, branchRow, button, json, makeMe, mount, typeInto } from "@/test/dom.tsx";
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

const screen = (wide: boolean) =>
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: wide && query === "(min-width: 1024px)", media: query, addEventListener() {}, removeEventListener() {} }));
const show = (o: Parameters<typeof makeMe>[0] = {}) => {
  mounted?.unmount();
  mounted = mount(<SessionProvider me={makeMe(o)}><Topbar /></SessionProvider>);
};
const header = () => document.querySelector("header")!;
const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]');
const account = () => document.querySelector<HTMLButtonElement>('button[aria-label^="Your account"]')!;
const openAccount = () => act(() => account().click());
// The dialog that asks about closing or opening: behind the account, then the branch's state.
const openStatus = () => {
  openAccount();
  act(() => [...dialog()!.querySelectorAll("button")].find((b) => / (Close|Open) it$/.test(b.textContent!))!.click());
};

describe("Topbar title", () => {
  beforeEach(() => vi.stubGlobal("fetch", vi.fn()));
  afterEach(() => {
    nav.path = "/dashboard";
  });

  it.each([
    ["/dashboard", "Today", {}],
    ["/billing", "Billing", {}],
    ["/stock", "Stock", {}],
    ["/consumables", "Consumables", {}],
    ["/ai", "Vyom AI", {}],
    ["/customers", "Customers", {}],
    ["/customers", "Udhaar", { role: "Staff", permissions: ["credit.receive"] }],
    ["/my-pay", "My attendance and pay", { ownPay: true, linked: true }],
    ["/my-pay", "My attendance and pay", {}],
    ["/my-pay", "What I have", { ownPay: false, linked: true }],
    ["/nowhere", "Bakers", {}],
  ] as const)("names %s %s", (path, title, o) => {
    nav.path = path;
    show({ branches: [{ id: B1, name: "Main", code: "MN", isOpen: true }], ...(o as Parameters<typeof makeMe>[0]) });
    expect(document.querySelectorAll("h1")).toHaveLength(1);
    expect(document.querySelector("h1")!.textContent).toBe(title);
  });
});

describe("Topbar status", () => {
  it("writes Closed beside a closed branch, and nothing beside an open one", () => {
    vi.stubGlobal("fetch", vi.fn());
    show();
    // The phone's line over the title, and the wide screen's words beside it.
    const said = () => [header().querySelector("p")!.textContent, header().querySelector("h1 span + span")?.textContent];
    expect(said()).toEqual(["Bakers, Main", "Main"]);
    act(() => useBranch.getState().setActive(makeMe().shop.id, B2));
    expect(said()).toEqual(["Bakers, Annex · Closed", "Annex · Closed"]);
    // Long names are cut, "Closed" never is.
    for (const mark of header().querySelectorAll(".text-danger")) expect(mark.closest(".truncate")).toBeNull();
  });

  it("names a single branch beside the title only while it is closed", () => {
    vi.stubGlobal("fetch", vi.fn());
    show({ branches: [{ id: B1, name: "Main", code: "MN", isOpen: true }] });
    expect(header().querySelector("h1 span + span")).toBeNull();
    show({ branches: [{ id: B1, name: "Main", code: "MN", isOpen: false }] });
    expect(header().querySelector("h1 span + span")!.textContent).toBe("Main · Closed");
  });
});

describe("Topbar status modal", () => {
  it("closes when the branch it was opened for is no longer the current one, and never acts on the new one", () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    show();
    openStatus();
    expect(dialog()?.textContent).toContain("Close Main?");

    act(() => useBranch.getState().setActive(makeMe().shop.id, B2));

    expect(dialog()).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("does not reopen when the same branch becomes current again", () => {
    vi.stubGlobal("fetch", vi.fn());
    show();
    openStatus();
    act(() => useBranch.getState().setActive(makeMe().shop.id, B2));
    act(() => useBranch.getState().setActive(makeMe().shop.id, B1));
    expect(dialog()).toBeNull();
  });

  it("sends the change for the branch it was opened for", async () => {
    const fetchMock = vi.fn(async () => json(200, branchRow({ id: B1, name: "Main", code: "MN", isOpen: false })));
    vi.stubGlobal("fetch", fetchMock);
    show();
    openStatus();
    await act(async () => button(document.body, "Close branch").click());
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/branch/status");
    expect((init.headers as Record<string, string>)["x-branch-id"]).toBe(B1);
    expect(init.body).toBe(JSON.stringify({ isOpen: false }));
    expect(header().querySelector("p")!.textContent).toContain("Closed");
  });
});

describe("Topbar account menu", () => {
  const link = () => document.querySelector('a[href="/my-pay"]');
  const open = (o: Parameters<typeof makeMe>[0] = {}) => {
    vi.stubGlobal("fetch", vi.fn());
    show({ role: "Staff", name: "Asha Rao", ...o });
  };

  it("is there for everyone, on a phone too, with the person's name and the way out", () => {
    open();
    expect(account().getAttribute("aria-label")).toBe("Your account: Asha Rao, No access");
    expect(account().className).not.toMatch(/(^| )(lg:|max-lg:)?hidden( |$)/);
    openAccount();
    expect(dialog()!.textContent).toContain("Asha Rao");
    expect(button(dialog()!, "Sign out")).toBeTruthy();
    expect(link()).toBeNull();
  });

  it.each([
    ["My attendance and pay", { ownPay: true, linked: true }],
    ["What I have", { ownPay: false, linked: true }],
  ])("offers %s, also on a phone", (words, o) => {
    open(o);
    openAccount();
    expect(link()!.textContent).toBe(words);
    act(() => (link() as HTMLAnchorElement).click());
    expect(link()).toBeNull();
  });

  it("changes the branch, where there is more than one", () => {
    open();
    expect(header().querySelector("select")).toBeNull();
    openAccount();
    const select = dialog()!.querySelector<HTMLSelectElement>("select#branch")!;
    expect([...select.options].map((o) => o.textContent)).toEqual(["Main", "Annex"]);
    act(() => {
      select.value = B2;
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(useBranch.getState().activeBranchId).toBe(B2);
    open({ branches: [{ id: B1, name: "Main", code: "MN", isOpen: true }] });
    openAccount();
    expect(dialog()!.querySelector("select")).toBeNull();
  });

  it("says whether the branch is open, as a button only with store.status", () => {
    open({ permissions: ["store.status"] });
    openAccount();
    expect(button(dialog()!, "Main is open. Close it")).toBeTruthy();
    act(() => useBranch.getState().setActive(makeMe().shop.id, B2));
    expect(button(dialog()!, "Annex is closed. Open it")).toBeTruthy();
    act(() => button(dialog()!, "Annex is closed. Open it").click());
    expect(dialog()!.textContent).toContain("Open Annex?");
    act(() => useBranch.getState().setActive(makeMe().shop.id, B1));
    open();
    openAccount();
    expect(dialog()!.textContent).toContain("Main is open.");
    expect(dialog()!.textContent).not.toContain("Close it");
  });
});

describe("Topbar: light or dark", () => {
  it("is chosen in the account menu by everyone, and kept on this device", () => {
    localStorage.removeItem("vyom.look");
    show();
    openAccount();
    const group = () => dialog()!.querySelector('[role="group"][aria-label="Light or dark"]')!;
    const pressed = () => group().querySelector('[aria-pressed="true"]')!.textContent;
    expect([...group().querySelectorAll("button")].map((b) => b.textContent)).toEqual(["Device", "Light", "Dark"]);
    expect(pressed()).toBe("Device");
    act(() => button(group(), "Dark").click());
    expect(pressed()).toBe("Dark");
    expect(localStorage.getItem("vyom.look")).toBe("dark");
    act(() => button(group(), "Device").click());
    expect(localStorage.getItem("vyom.look")).toBeNull();
  });
});

describe("Topbar and Vyom AI", () => {
  it("has its own button and is not in the account menu, which has Settings for everyone", () => {
    vi.stubGlobal("fetch", vi.fn());
    for (const permissions of [["ai.use"], ["reports.view"]] as const) {
      show({ role: "Staff", permissions: [...permissions] });
      openAccount();
      expect(dialog()!.querySelector('a[href="/ai"]')).toBeNull();
      expect(dialog()!.querySelector('a[href="/settings"]')!.textContent).toBe("Settings");
    }
  });
});

describe("Topbar's bell", () => {
  const bell = () => document.querySelector<HTMLButtonElement>('button[aria-label="Needs you"]');
  const lines = { lines: [{ kind: "low_stock", count: 2, branchId: B1, branchName: "Main" }] };

  it("is there only with dashboard.view and a right to at least one line", () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    for (const [permissions, there] of [[["dashboard.view", "stock.view"], true], [["dashboard.view", "bill.history"], false], [["stock.view"], false]] as const) {
      show({ role: "Staff", permissions: [...permissions] });
      expect(bell() !== null).toBe(there);
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("is for phones only, and asks for the lines when opened", async () => {
    const fetchMock = vi.fn(async () => json(200, lines));
    vi.stubGlobal("fetch", fetchMock);
    show();
    expect(bell()!.className).toMatch(/(^| )lg:hidden( |$)/);
    expect(fetchMock).not.toHaveBeenCalled();
    await act(async () => bell()!.click());
    expect((fetchMock.mock.calls[0] as unknown as [string])[0]).toMatch(/^\/api\/dashboard\/attention\?from=(\d{4}-\d\d-\d\d)&to=\1$/);
    expect(dialog()!.textContent).toContain("2 products are low or out");
    const line = dialog()!.querySelector<HTMLAnchorElement>('a[href="/stock?status=low"]')!;
    line.addEventListener("click", (e) => e.preventDefault());
    act(() => line.click());
    expect(dialog()).toBeNull();
  });

  it("says when nothing needs one, and offers to try a failed answer again", async () => {
    let fail = true;
    vi.stubGlobal("fetch", vi.fn(async () => (fail ? apiError(500, "INTERNAL", "Broken.") : json(200, { lines: [] }))));
    show();
    await act(async () => bell()!.click());
    expect(dialog()!.textContent).toContain("Broken.");
    fail = false;
    await act(async () => button(dialog()!, "Try again").click());
    expect(dialog()!.textContent).toContain("Nothing needs you.");
  });
});

describe("Topbar search and the top of the page", () => {
  const field = () => document.querySelector<HTMLInputElement>('input[role="combobox"]');
  const key = (init: KeyboardEventInit) => act(() => window.dispatchEvent(new KeyboardEvent("keydown", { cancelable: true, ...init })));
  beforeEach(() => {
    nav.path = "/dashboard";
    vi.stubGlobal("fetch", vi.fn());
  });

  it("has the search at the top, from the wide layout", () => {
    screen(true);
    show();
    expect(field()).not.toBeNull();
    screen(false);
    show();
    expect(field()).toBeNull();
  });

  it.each(["/dashboard", "/billing"])("has no New bill of its own on %s", (path) => {
    screen(true);
    nav.path = path;
    show();
    expect(field()).not.toBeNull();
    expect(document.querySelector('a[href="/billing"]')).toBeNull();
  });

  it("has no search without any of its three rights", () => {
    screen(true);
    show({ role: "Staff", permissions: ["reports.view"] });
    expect(field()).toBeNull();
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

  it("Ctrl K does nothing while another dialog is open", () => {
    screen(false);
    mounted = mount(<SessionProvider me={makeMe()}><Topbar /></SessionProvider>);
    openAccount();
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

  it.each(["/dashboard", "/billing"])("gives the bar its height on %s", (path) => {
    nav.path = path;
    mounted = mount(<SessionProvider me={makeMe()}><Topbar /></SessionProvider>);
    expect(document.querySelector("header")!.className).toMatch(/(^| )h-\[var\(--bar\)\]( |$)/);
  });
});

describe("Vyom AI at the top", () => {
  it("is in sight on every page for whoever may use it, and for nobody else", () => {
    vi.stubGlobal("fetch", vi.fn());
    for (const [permissions, there] of [[["ai.use"], true], [["reports.view"], false]] as const) {
      const shown = mount(<SessionProvider me={makeMe({ role: "Staff", permissions: [...permissions] })}><Topbar /></SessionProvider>);
      expect(shown.container.querySelector('header a[href="/ai"][aria-label="Vyom AI"]') !== null).toBe(there);
      shown.unmount();
    }
  });
});
