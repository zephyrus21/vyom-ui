// @vitest-environment jsdom
import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SessionProvider } from "@/components/system/SessionProvider.tsx";
import { apiError, button, errorFor, field, json, makeMe, mount, typeInto } from "@/test/dom.tsx";
import { useUIStore } from "@/lib/ui-store.ts";
import { ShopProfileCard } from "./ShopProfileCard.tsx";

const refresh = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

const shopReply = { id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd", slug: "bakers", name: "Bakers Lane", tagline: "Fresh", currency: "₹", theme: { primary: "#7c4a1e", background: "#fdf6ee" }, logoUrl: null };

let mounted: ReturnType<typeof mount> | undefined;
afterEach(() => {
  refresh.mockClear();
  mounted?.unmount();
  mounted = undefined;
  vi.unstubAllGlobals();
});

const renderCard = () => {
  mounted = mount(<SessionProvider me={makeMe()}><ShopProfileCard /></SessionProvider>);
  return mounted.container;
};

describe("ShopProfileCard save", () => {
  it("sends only the field that changed", async () => {
    const fetchMock = vi.fn(async () => json(200, shopReply));
    vi.stubGlobal("fetch", fetchMock);
    renderCard();
    typeInto(field(document.body, "Shop name"), "Bakers Lane");
    await act(async () => button(document.body, "Save shop details").click());
    expect(fetchMock).toHaveBeenCalledOnce();
    expect((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body).toBe(JSON.stringify({ name: "Bakers Lane" }));
  });

  it("does not send anything, and disables Save, when nothing changed", () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    renderCard();
    expect(button(document.body, "Save shop details").disabled).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("disables Save while the request runs, so a second click sends nothing", async () => {
    const fetchMock = vi.fn(() => new Promise<Response>(() => {}));
    vi.stubGlobal("fetch", fetchMock);
    renderCard();
    typeInto(field(document.body, "Shop name"), "Bakers Lane");
    const save = button(document.body, "Save shop details");
    act(() => save.click());
    expect(save.disabled).toBe(true);
    act(() => save.click());
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("keeps what was typed when the save fails, and shows the API's message", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => apiError(400, "VALIDATION", "Please check the highlighted fields and try again.")));
    renderCard();
    typeInto(field(document.body, "Shop name"), "Bakers Lane");
    await act(async () => button(document.body, "Save shop details").click());
    expect(field(document.body, "Shop name").value).toBe("Bakers Lane");
    expect(document.body.textContent).toContain("Please check the highlighted fields and try again.");
  });

  it("checks the name with the shared schema before sending", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    renderCard();
    typeInto(field(document.body, "Shop name"), "   ");
    await act(async () => button(document.body, "Save shop details").click());
    expect(fetchMock).not.toHaveBeenCalled();
    const name = field(document.body, "Shop name");
    expect(name.getAttribute("aria-invalid")).toBe("true");
    expect(errorFor(name)).toBe("Please enter a name.");
  });
});

describe("ShopProfileCard logo", () => {
  it("refuses a file that is not a picture, without sending anything", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const container = renderCard();
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    Object.defineProperty(input, "files", { value: [new File(["%PDF"], "menu.pdf", { type: "application/pdf" })], configurable: true });
    await act(async () => input.dispatchEvent(new Event("change", { bubbles: true })));
    expect(fetchMock).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain("Please choose a PNG, JPEG or WebP picture.");
  });
});

describe("ShopProfileCard follows the saved shop", () => {
  it("an untouched field takes the saved value, a typed one keeps the typed text, and only the typed one is sent", async () => {
    const fetchMock = vi.fn(async () => json(200, shopReply));
    vi.stubGlobal("fetch", fetchMock);
    mounted = mount(<SessionProvider me={makeMe()}><ShopProfileCard /></SessionProvider>);
    typeInto(field(document.body, "Tagline"), "My tagline");
    const changed = makeMe();
    changed.shop = { ...changed.shop, name: "Renamed by Ravi", tagline: "Their tagline" };
    mounted.rerender(<SessionProvider me={changed}><ShopProfileCard /></SessionProvider>);
    expect(field(document.body, "Shop name").value).toBe("Renamed by Ravi");
    expect(field(document.body, "Tagline").value).toBe("My tagline");
    await act(async () => button(document.body, "Save shop details").click());
    expect((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body).toBe(JSON.stringify({ tagline: "My tagline" }));
  });
});

describe("ShopProfileCard after a refused save", () => {
  it("asks the server for the session again and keeps the message on screen", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => apiError(403, "FORBIDDEN", "You don't have permission to do that.")));
    renderCard();
    typeInto(field(document.body, "Shop name"), "Bakers Lane");
    await act(async () => button(document.body, "Save shop details").click());
    expect(refresh).toHaveBeenCalled();
    expect(document.body.textContent).toContain("You don't have permission to do that.");
  });
});

describe("ShopProfileCard round 2", () => {
  it("shows a refused save's message as a toast too, since the refresh can remove this card", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => apiError(403, "FORBIDDEN", "You don't have permission to do that.")));
    renderCard();
    typeInto(field(document.body, "Shop name"), "Bakers Lane");
    await act(async () => button(document.body, "Save shop details").click());
    expect(useUIStore.getState().message).toBe("You don't have permission to do that.");
  });

  it("keeps what is typed while a save runs, when the save then succeeds", async () => {
    let finish!: (response: Response) => void;
    vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>((resolve) => (finish = resolve))));
    renderCard();
    typeInto(field(document.body, "Shop name"), "Saved name");
    await act(async () => button(document.body, "Save shop details").click());
    typeInto(field(document.body, "Shop name"), "Typed later");
    await act(async () => finish(json(200, { ...shopReply, name: "Saved name" })));
    expect(field(document.body, "Shop name").value).toBe("Typed later");
  });

  it("a field typed back to its saved value follows the next saved value", () => {
    mounted = mount(<SessionProvider me={makeMe()}><ShopProfileCard /></SessionProvider>);
    const saved = field(document.body, "Shop name").value;
    typeInto(field(document.body, "Shop name"), "Something else");
    typeInto(field(document.body, "Shop name"), saved);
    const changed = makeMe();
    changed.shop = { ...changed.shop, name: "Server name" };
    mounted.rerender(<SessionProvider me={changed}><ShopProfileCard /></SessionProvider>);
    expect(field(document.body, "Shop name").value).toBe("Server name");
  });
});

describe("ShopProfileCard types in every field", () => {
  it("erases each field and restores it without a crash", () => {
    renderCard();
    for (const label of ["Shop name", "Tagline"]) {
      const original = field(document.body, label).value;
      act(() => typeInto(field(document.body, label), ""));
      act(() => typeInto(field(document.body, label), original));
    }
    expect(field(document.body, "Shop name").value).toBe("Bakers");
    expect(field(document.body, "Tagline").value).toBe("Fresh");
  });
});
