// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "./api.ts";
import { useBranch } from "./branch-store.ts";
import { signOut } from "./session.ts";
import { markReloaded } from "./reload-mark.ts";
import { useUIStore } from "./ui-store.ts";

vi.mock("./api.ts", () => ({ api: vi.fn() }));

const assign = vi.fn();

beforeEach(() => {
  vi.stubGlobal("location", { ...window.location, assign });
  vi.mocked(api).mockResolvedValue(undefined);
  useBranch.setState({ byShop: { "shop-a": "branch-1" }, activeBranchId: "branch-1" });
  useUIStore.setState({ message: "Saved", variant: "success", nonce: 1 });
  markReloaded();
  document.cookie = "vyom_shop=acme; path=/";
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("signOut", () => {
  it("ends the session, then leaves nothing of the shop on the device except the remembered shop code", async () => {
    await signOut();
    expect(api).toHaveBeenCalledWith("POST", "/auth/logout");
    expect(localStorage.getItem("vyom-branch")).toBeNull();
    expect(sessionStorage.getItem("vyom:session-reloaded")).toBeNull();
    expect(useBranch.getState()).toMatchObject({ byShop: {}, activeBranchId: null });
    expect(useUIStore.getState().message).toBeNull();
    expect(document.cookie).toContain("vyom_shop=acme");
    expect(assign).toHaveBeenCalledWith("/login");
  });

  it("keeps the device's state when the server refuses to end the session", async () => {
    vi.mocked(api).mockRejectedValueOnce(new Error("offline"));
    await expect(signOut()).rejects.toThrow("offline");
    expect(useBranch.getState().byShop).toEqual({ "shop-a": "branch-1" });
    expect(assign).not.toHaveBeenCalled();
  });
});
