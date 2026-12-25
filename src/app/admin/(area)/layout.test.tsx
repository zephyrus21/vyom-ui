// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/api.ts";
import { mount } from "@/test/dom.tsx";
import { getPlatformMe } from "@/lib/server-api.ts";
import AdminLayout from "./layout.tsx";

vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`REDIRECT ${to}`);
  },
}));
vi.mock("@/lib/server-api.ts", () => ({ getPlatformMe: vi.fn() }));
vi.mock("@/components/feature/admin/AdminSignOut.tsx", () => ({ AdminSignOut: () => null }));
vi.mock("@/lib/log.ts", () => ({ logFailure: vi.fn() }));

afterEach(() => {
  vi.clearAllMocks();
});

const render = async () => mount(await AdminLayout({ children: <p>Shop area content</p> }));

describe("the platform admin area's guard", () => {
  it("sends a visitor with no admin session to the admin sign-in", async () => {
    vi.mocked(getPlatformMe).mockResolvedValue(null);
    await expect(AdminLayout({ children: <p>Shop area content</p> })).rejects.toThrow("REDIRECT /admin/login");
  });

  it("shows the API's message and nothing of the area when the check fails", async () => {
    vi.mocked(getPlatformMe).mockRejectedValue(new ApiError("INTERNAL", 503, "The service is busy. Try again in a moment."));
    const m = await render();
    expect(m.container.querySelector('[role="alert"]')?.textContent).toBe("The service is busy. Try again in a moment.");
    expect(m.container.textContent).not.toContain("Platform admin");
    expect(m.container.textContent).not.toContain("Shop area content");
    expect(m.container.textContent).toContain("Try again");
    m.unmount();
  });

  it("renders the area for an admin session", async () => {
    vi.mocked(getPlatformMe).mockResolvedValue({ id: "a1", email: "ops@example.com", name: "Ops" } as never);
    const m = await render();
    expect(m.container.textContent).toContain("Platform admin");
    expect(m.container.textContent).toContain("Shop area content");
    // The frame of the app, with the work on a white sheet.
    expect(m.container.querySelector("header")?.closest(".bg-primary")).not.toBeNull();
    expect(m.container.querySelector("main .bg-panel")?.textContent).toBe("Shop area content");
    m.unmount();
  });
});
