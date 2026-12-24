// @vitest-environment jsdom
import { act, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "@/lib/api.ts";
import { useBranch } from "@/lib/branch-store.ts";
import { useUIStore } from "@/lib/ui-store.ts";
import type { Me } from "@/shared/schemas.ts";
import { markReloaded, reloadMarked } from "@/lib/reload-mark.ts";
import { reloadOnce, SessionProvider, useSession } from "./SessionProvider.tsx";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

const me = {
  user: { id: "u1", role: "Staff", mustChangePassword: false },
  shop: { id: "shop1", slug: "bakers", name: "Bakers", theme: {} },
  branches: [{ id: "b1", name: "Main" }, { id: "b2", name: "Annex" }],
} as unknown as Me;

let root: Root;
let container: HTMLDivElement;
beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  useBranch.setState({ byShop: {}, activeBranchId: null });
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  sessionStorage.clear();
  useUIStore.setState({ message: null });
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("SessionProvider branch choice", () => {
  it("has the branch set before a child's mount effect runs, so the child's first call carries X-Branch-Id", () => {
    let seenByChild: string | null | undefined;
    function Child() {
      // A child effect runs before the provider's passive effects; a layout effect in the provider runs before both.
      useEffect(() => {
        seenByChild = useBranch.getState().activeBranchId;
      }, []);
      return null;
    }
    act(() => root.render(<SessionProvider me={me}><Child /></SessionProvider>));
    expect(seenByChild).toBe("b1");
  });
});

describe("SessionProvider.updateMe", () => {
  it("shows a change at once, and the server's copy takes over when it arrives", () => {
    let update: ((change: (m: Me) => Me) => void) | undefined;
    function Name({ value }: { value?: string }) {
      const session = useSession();
      update = session.updateMe;
      return <p>{value ?? session.me.shop.name}</p>;
    }
    act(() => root.render(<SessionProvider me={me}><Name /></SessionProvider>));
    act(() => update!((m) => ({ ...m, shop: { ...m.shop, name: "Renamed" } })));
    expect(container.querySelector("p")?.textContent).toBe("Renamed");
    act(() => root.render(<SessionProvider me={{ ...me, shop: { ...me.shop, name: "From server" } }}><Name /></SessionProvider>));
    expect(container.querySelector("p")?.textContent).toBe("From server");
  });
});

describe("reloadOnce", () => {
  it("reloads the page the first time a session ends", () => {
    const reload = vi.fn();
    reloadOnce("This shop is suspended.", reload);
    expect(reload).toHaveBeenCalledOnce();
  });

  it("shows the message instead of reloading while the mark is set", () => {
    const reload = vi.fn();
    reloadOnce("first", reload);
    reloadOnce("This shop is suspended.", reload);
    expect(reload).toHaveBeenCalledOnce();
    expect(useUIStore.getState().message).toBe("This shop is suspended.");
  });

  it("does not reload again after a long wait while the mark is set, so slow responses cannot loop", () => {
    const reload = vi.fn();
    reloadOnce("first", reload);
    vi.spyOn(Date, "now").mockReturnValue(Date.now() + 60_000);
    reloadOnce("This shop is suspended.", reload);
    expect(reload).toHaveBeenCalledOnce();
    expect(useUIStore.getState().message).toBe("This shop is suspended.");
  });

  it("reloads again once an API call has succeeded", async () => {
    const reload = vi.fn();
    reloadOnce("first", reload);
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 200 })));
    await api("GET", "/me");
    reloadOnce("second", reload);
    expect(reload).toHaveBeenCalledTimes(2);
  });

  it("a new login counts as a successful call, so a second session end right after it still reloads", async () => {
    const reload = vi.fn();
    reloadOnce("first", reload);
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 200 })));
    await api("POST", "/auth/login", { slug: "bakers", userId: "owner", password: "x" });
    reloadOnce("second", reload);
    expect(reload).toHaveBeenCalledTimes(2);
  });
});

describe("SessionProvider: a save and a refresh that overlap", () => {
  it("applies a save that is made after a refresh delivered a new copy, even from a closure made before it", () => {
    let update!: (change: (m: Me) => Me) => void;
    function Name() {
      const session = useSession();
      update = session.updateMe;
      return <p>{session.me.shop.name}</p>;
    }
    act(() => root.render(<SessionProvider me={me}><Name /></SessionProvider>));
    const updateBeforeRefresh = update;
    act(() => root.render(<SessionProvider me={{ ...me, branches: [] }}><Name /></SessionProvider>));
    act(() => updateBeforeRefresh((m) => ({ ...m, shop: { ...m.shop, name: "Saved name" } })));
    expect(container.querySelector("p")?.textContent).toBe("Saved name");
  });
});

describe("SessionProvider: the reload mark", () => {
  it("is cleared by the user's first keypress after a load", () => {
    markReloaded();
    act(() => root.render(<SessionProvider me={me}><span /></SessionProvider>));
    act(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "a" }));
    });
    expect(reloadMarked()).toBe(false);
  });

  it("is cleared by the user's first pointer press after a load", () => {
    markReloaded();
    act(() => root.render(<SessionProvider me={me}><span /></SessionProvider>));
    act(() => {
      window.dispatchEvent(new Event("pointerdown"));
    });
    expect(reloadMarked()).toBe(false);
  });

  it("stays set when nothing the user does follows the load, so an automatic loop still stops", () => {
    markReloaded();
    act(() => root.render(<SessionProvider me={me}><span /></SessionProvider>));
    expect(reloadMarked()).toBe(true);
  });
});

describe("SessionProvider manifest link", () => {
  it("links the signed-in shop's own manifest and theme colour", () => {
    const shopMe = { ...me, shop: { ...me.shop, slug: "bakers", theme: { primary: "#2e6b3a", background: "#fdf6ee" } } } as Me;
    act(() => root.render(<SessionProvider me={shopMe}><p>page</p></SessionProvider>));
    expect(document.querySelector('link[rel="manifest"]')?.getAttribute("href")).toBe("/manifest/bakers");
    expect(document.querySelector('meta[name="theme-color"]')?.getAttribute("content")).toBe("#2e6b3a");
  });
});
