// @vitest-environment jsdom
import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SessionProvider } from "@/components/system/SessionProvider.tsx";
import { apiError, button, field, json, makeMe, mount, typeInto } from "@/test/dom.tsx";
import { themeTokens } from "@/shared/theme.ts";
import { ThemeCard } from "./ThemeCard.tsx";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

const primary = () => document.documentElement.style.getPropertyValue("--color-primary");

let mounted: ReturnType<typeof mount> | undefined;
afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
  vi.unstubAllGlobals();
  document.documentElement.removeAttribute("style");
});

const renderCard = () => {
  mounted = mount(<SessionProvider me={makeMe()}><ThemeCard /></SessionProvider>);
  return mounted;
};

describe("ThemeCard preview", () => {
  it("shows the picked colour on the page, and cancel puts the saved colour back", () => {
    renderCard();
    typeInto(field(document.body, "Main colour"), "#1f5f99");
    expect(primary()).toBe("#1f5f99");
    act(() => button(document.body, "Cancel").click());
    expect(primary()).toBe("");
  });

  it("leaving the tab puts the saved colour back", () => {
    const { unmount } = renderCard();
    typeInto(field(document.body, "Main colour"), "#1f5f99");
    expect(primary()).toBe("#1f5f99");
    unmount();
    mounted = undefined;
    expect(primary()).toBe("");
  });

  it("a refused save puts the saved colour back on the page and keeps the picks", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => apiError(500, "INTERNAL", "Something went wrong.")));
    renderCard();
    typeInto(field(document.body, "Main colour"), "#1f5f99");
    await act(async () => button(document.body, "Save theme").click());
    expect(primary()).toBe("");
    expect(field(document.body, "Main colour").value).toBe("#1f5f99");
    expect(document.body.textContent).toContain("Something went wrong.");
  });
});

describe("ThemeCard in the dark", () => {
  it("previews the shades for the look on screen, also when that changes", async () => {
    const panel = () => document.documentElement.style.getPropertyValue("--color-panel");
    renderCard();
    typeInto(field(document.body, "Main colour"), "#1f5f99");
    expect(panel()).toBe("#ffffff");
    await act(async () => void (document.documentElement.dataset.theme = "dark"));
    expect(panel()).toBe(themeTokens({ primary: "#1f5f99", background: "#fdf6ee" }, true).panel);
    await act(async () => void delete document.documentElement.dataset.theme);
    expect(panel()).toBe("#ffffff");
  });
});

describe("ThemeCard follows the saved theme", () => {
  it("an untouched colour takes the saved value, and a picked one keeps the pick", () => {
    mounted = mount(<SessionProvider me={makeMe()}><ThemeCard /></SessionProvider>);
    typeInto(field(document.body, "Main colour"), "#1f5f99");
    mounted.rerender(
      <SessionProvider me={makeMe({ theme: { primary: "#2e6b3a", background: "#f5f0e6" } })}>
        <ThemeCard />
      </SessionProvider>,
    );
    expect(field(document.body, "Main colour").value).toBe("#1f5f99");
    expect(button(document.body, "Save theme").disabled).toBe(false);
  });

  it("a saved theme that matches no pick leaves Save disabled and the page on the saved colours", () => {
    mounted = mount(<SessionProvider me={makeMe()}><ThemeCard /></SessionProvider>);
    mounted.rerender(
      <SessionProvider me={makeMe({ theme: { primary: "#2e6b3a", background: "#f5f0e6" } })}>
        <ThemeCard />
      </SessionProvider>,
    );
    expect(button(document.body, "Save theme").disabled).toBe(true);
    expect(primary()).toBe("");
  });
});

describe("ThemeCard round 2", () => {
  it("keeps a colour picked while a save runs, when the save then succeeds", async () => {
    let finish!: (response: Response) => void;
    vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>((resolve) => (finish = resolve))));
    renderCard();
    typeInto(field(document.body, "Main colour"), "#1f5f99");
    await act(async () => button(document.body, "Save theme").click());
    typeInto(field(document.body, "Main colour"), "#2e6b3a");
    await act(async () => finish(json(200, { ...makeMe().shop, theme: { primary: "#1f5f99", background: "#fdf6ee" } })));
    expect(field(document.body, "Main colour").value).toBe("#2e6b3a");
  });
});

describe("ThemeCard types in every field", () => {
  it("erases each colour and restores it without a crash", () => {
    renderCard();
    const original = field(document.body, "Main colour").value;
    act(() => typeInto(field(document.body, "Main colour"), ""));
    act(() => typeInto(field(document.body, "Main colour"), original));
    expect(field(document.body, "Main colour").value).toBe("#7c4a1e");
  });
});

describe("ThemeCard has one colour", () => {
  it("offers no background colour", () => {
    renderCard();
    expect(document.body.textContent).not.toContain("Background colour");
    expect(document.querySelectorAll('input[type="color"]')).toHaveLength(1);
  });

  it("a preset picks only the main colour, and is marked by it whatever background is stored", async () => {
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => json(200, { ...makeMe().shop }));
    vi.stubGlobal("fetch", fetchMock);
    mounted = mount(<SessionProvider me={makeMe({ theme: { primary: "#7c4a1e", background: "#202020" } })}><ThemeCard /></SessionProvider>);
    expect(button(document.body, "Walnut").getAttribute("aria-pressed")).toBe("true");
    act(() => button(document.body, "Ocean").click());
    await act(async () => button(document.body, "Save theme").click());
    expect(JSON.parse(fetchMock.mock.calls[0]![1]!.body as string)).toEqual({ theme: { primary: "#1f5f99", background: "#202020" } });
  });
});

describe("ThemeCard save", () => {
  it("sends the theme and nothing else", async () => {
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => json(200, { ...makeMe().shop }));
    vi.stubGlobal("fetch", fetchMock);
    renderCard();
    typeInto(field(document.body, "Main colour"), "#1f5f99");
    await act(async () => button(document.body, "Save theme").click());
    expect(JSON.parse(fetchMock.mock.calls[0]![1]!.body as string)).toEqual({ theme: { primary: "#1f5f99", background: makeMe().shop.theme.background } });
  });
});
