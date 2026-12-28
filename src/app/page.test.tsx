import { describe, expect, it, vi } from "vitest";
import { makeMe } from "@/test/dom.tsx";
import { ROLE_PRESETS } from "@/shared/permissions.ts";

vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("next/navigation", () => ({
  redirect: vi.fn((url: string) => {
    throw new Error(`REDIRECT ${url}`);
  }),
}));
vi.mock("@/lib/server-api.ts", () => ({ getMe: vi.fn() }));
vi.mock("@/lib/log.ts", () => ({ logFailure: vi.fn() }));

const { getMe } = await import("@/lib/server-api.ts");
const { logFailure } = await import("@/lib/log.ts");
const { default: Home } = await import("./page.tsx");

const destination = async (): Promise<string> => {
  try {
    await Home();
  } catch (error) {
    return String((error as Error).message).replace("REDIRECT ", "");
  }
  throw new Error("the landing page did not redirect");
};

describe("landing page", () => {
  it("sends the Owner to the Dashboard", async () => {
    vi.mocked(getMe).mockResolvedValue(makeMe({ role: "Owner" }));
    expect(await destination()).toBe("/dashboard");
  });

  it("sends a Storekeeper to Stock", async () => {
    vi.mocked(getMe).mockResolvedValue(makeMe({ role: "Staff", permissions: ROLE_PRESETS.Storekeeper }));
    expect(await destination()).toBe("/stock");
  });

  it("sends a Cashier to Billing", async () => {
    vi.mocked(getMe).mockResolvedValue(makeMe({ role: "Staff", permissions: ROLE_PRESETS.Cashier }));
    expect(await destination()).toBe("/billing");
  });

  it("sends a signed-out visitor, or an expired session, to the login page", async () => {
    vi.mocked(getMe).mockResolvedValue(null);
    expect(await destination()).toBe("/login");
  });

  it("sends a session that cannot be checked to Settings, where the error is shown, and logs it", async () => {
    const failure = new Error("API down");
    vi.mocked(getMe).mockRejectedValue(failure);
    expect(await destination()).toBe("/settings");
    expect(logFailure).toHaveBeenCalledWith("GET", "/me", failure);
  });
});
