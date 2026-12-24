// @vitest-environment jsdom
import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SessionProvider } from "@/components/system/SessionProvider.tsx";
import { apiError, button, errorFor, field, json, makeMe, mount, typeInto } from "@/test/dom.tsx";
import { BACKGROUND_PROBLEM, FAR_FROM_BACKGROUND_PROBLEM, ThemeCard } from "./ThemeCard.tsx";
import { themeProblem } from "@/shared/theme.ts";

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

  it("disables Save, and says why, for a theme that is hard to read", () => {
    renderCard();
    typeInto(field(document.body, "Background colour"), "#202020");
    expect(button(document.body, "Save theme").disabled).toBe(true);
    expect(document.body.textContent).toContain("Choose a lighter background.");
  });

  it("a refused save puts the saved colour back on the page and keeps the picks", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => apiError(400, "THEME_UNREADABLE", "These colours are hard to read together.")));
    renderCard();
    typeInto(field(document.body, "Main colour"), "#1f5f99");
    await act(async () => button(document.body, "Save theme").click());
    expect(primary()).toBe("");
    expect(field(document.body, "Main colour").value).toBe("#1f5f99");
    expect(document.body.textContent).toContain("These colours are hard to read together.");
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
    expect(field(document.body, "Background colour").value).toBe("#f5f0e6");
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

describe("ThemeCard error wiring", () => {
  it("points both inputs at the error that is shown, and marks only the input at fault", () => {
    renderCard();
    typeInto(field(document.body, "Background colour"), "#202020");
    const background = field(document.body, "Background colour");
    const main = field(document.body, "Main colour");
    expect(errorFor(background)).toBe(BACKGROUND_PROBLEM);
    expect(errorFor(main)).toBe(BACKGROUND_PROBLEM);
    expect(background.getAttribute("aria-invalid")).toBe("true");
    expect(main.getAttribute("aria-invalid")).toBeNull();
  });

  it("uses the exact messages the shared check gives, so a change there is caught", () => {
    expect(themeProblem({ primary: "#7c4a1e", background: "#202020" })).toBe(BACKGROUND_PROBLEM);
    expect(themeProblem({ primary: "#fdf6ee", background: "#fdf6ee" })).toBe(FAR_FROM_BACKGROUND_PROBLEM);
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
    for (const label of ["Main colour", "Background colour"]) {
      const original = field(document.body, label).value;
      act(() => typeInto(field(document.body, label), ""));
      act(() => typeInto(field(document.body, label), original));
    }
    expect(field(document.body, "Main colour").value).toBe("#7c4a1e");
    expect(field(document.body, "Background colour").value).toBe("#fdf6ee");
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
