// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { mount } from "@/test/dom.tsx";
import { DEFAULT_THEME } from "@/shared/theme.ts";
import type { Branding } from "@/shared/schemas.ts";

vi.mock("next/headers", () => ({ headers: async () => new Headers(), cookies: vi.fn() }));
vi.mock("@/lib/server-api.ts", () => ({ getBranding: vi.fn() }));
vi.mock("@/lib/log.ts", () => ({ logFailure: vi.fn() }));

const { cookies } = await import("next/headers");
const { getBranding } = await import("@/lib/server-api.ts");
const { logFailure } = await import("@/lib/log.ts");
const { SessionNotice } = await import("./SessionNotice.tsx");

const remembered = (value: string | undefined) =>
  vi.mocked(cookies).mockResolvedValue({ get: (name: string) => (value === undefined ? undefined : { name, value }) } as never);

const BAKERS: Branding = {
  slug: "bakers",
  name: "Bakers Cafe",
  tagline: "Secret tagline",
  theme: { primary: "#112233", background: "#ffffff" },
  logoUrl: null,
};

const render = async (message = "Your shop is suspended.") => mount(await SessionNotice({ message }));

afterEach(() => {
  document.head.innerHTML = "";
  vi.clearAllMocks();
});

describe("SessionNotice", () => {
  it("shows the shop's name and colours when the remembered shop is known", async () => {
    remembered("bakers");
    vi.mocked(getBranding).mockResolvedValue(BAKERS);
    const view = await render();
    expect(getBranding).toHaveBeenCalledWith("bakers", expect.any(Headers), 3_000);
    expect(view.container.textContent).toContain("Bakers Cafe");
    expect(view.container.querySelector("style")?.textContent).toContain("#112233");
    view.unmount();
  });

  it("shows nothing about the shop beyond its name and colours", async () => {
    remembered("bakers");
    vi.mocked(getBranding).mockResolvedValue(BAKERS);
    const view = await render();
    expect(view.container.textContent).not.toContain("Secret tagline");
    view.unmount();
  });

  it("still shows the message and the way out when branding cannot be loaded", async () => {
    remembered("bakers");
    const failure = new Error("API down");
    vi.mocked(getBranding).mockRejectedValue(failure);
    const view = await render();
    expect(logFailure).toHaveBeenCalledWith("GET", "/public/shops/:slug", failure);
    expect(view.container.querySelector('[role="alert"]')?.textContent).toBe("Your shop is suspended.");
    expect(view.container.querySelector("style")?.textContent).toContain(DEFAULT_THEME.primary);
    expect(view.container.textContent).not.toContain("Bakers Cafe");
    expect(view.container.textContent).toContain("Try again");
    expect(view.container.textContent).toContain("Sign out");
    const tryAgain = [...view.container.querySelectorAll("button")].find((b) => b.textContent === "Try again");
    expect(tryAgain?.className).toContain("min-h-11");
    view.unmount();
  });

  it("ignores a cookie that is not a shop code, and does not ask the API about it", async () => {
    remembered("../../admin");
    const view = await render();
    expect(getBranding).not.toHaveBeenCalled();
    expect(view.container.querySelector('[role="alert"]')?.textContent).toBe("Your shop is suspended.");
    view.unmount();
  });

  it("uses the default colours when no shop is remembered", async () => {
    remembered(undefined);
    const view = await render();
    expect(getBranding).not.toHaveBeenCalled();
    expect(view.container.querySelector("style")?.textContent).toContain(DEFAULT_THEME.primary);
    view.unmount();
  });
});
