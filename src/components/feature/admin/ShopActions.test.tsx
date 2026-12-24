// @vitest-environment jsdom
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { apiError, button, errorFor, field, json, mount, typeInto } from "@/test/dom.tsx";
import type { PlatformShopDetail } from "@/shared/schemas.ts";
import { ShopActions } from "./ShopActions.tsx";

const SHOP = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const ORIGIN = window.location.origin;
const detail = (o: Partial<PlatformShopDetail> = {}): PlatformShopDetail => ({
  id: SHOP,
  name: "Bakers Theory",
  slug: "bakers-theory",
  status: "active",
  branchCount: 1,
  createdAt: "2026-12-01T10:00:00.000Z",
  owner: { name: "Asha Rao", userId: "asha" },
  ...o,
});

let mounted: ReturnType<typeof mount> | undefined;
let fetchMock: ReturnType<typeof vi.fn>;

// A small stand-in for the API: reads return the shop as the writes left it. A refused write (`write` not 204) changes nothing.
function serve(start: PlatformShopDetail = detail(), write: Response = new Response(null, { status: 204 })) {
  const state: PlatformShopDetail = { ...start, owner: { ...start.owner } };
  fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if ((init?.method ?? "GET") === "GET") return json(200, state);
    if (!write.ok) return write.clone();
    const body = JSON.parse(String(init?.body ?? "{}"));
    if (url.endsWith("/owner")) state.owner = { ...state.owner, ...body };
    else if (!url.endsWith("/password")) Object.assign(state, body);
    return write.clone();
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

const sent = () =>
  fetchMock.mock.calls
    .filter(([, init]) => (init as RequestInit | undefined)?.method && (init as RequestInit).method !== "GET")
    .map(([url, init]) => ({
      url: String(url),
      method: (init as RequestInit).method,
      body: JSON.parse(String((init as RequestInit).body)),
    }));

beforeEach(() => {
  vi.stubGlobal("location", { ...window.location, assign: vi.fn() });
});

afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const flush = () => act(async () => {});
const shopForm = (c: HTMLElement) => c.querySelector<HTMLElement>('form[aria-label="Shop details"]')!;
const ownerForm = (c: HTMLElement) => c.querySelector<HTMLElement>('form[aria-label="Owner"]')!;
const open = async (id = SHOP) => {
  mounted = mount(<ShopActions id={id} />);
  await flush();
  return mounted.container;
};
const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]');
const type = (c: HTMLElement, label: string, value: string) => act(() => typeInto(field(c, label), value));
const press = (name: string, scope: ParentNode = mounted!.container) => act(async () => button(scope as HTMLElement, name).click());

describe("the shop page", () => {
  it("shows the shop's status, its Owner, and the name and code to edit", async () => {
    serve();
    const c = await open();
    expect(c.querySelector("h1")?.textContent).toBe("Bakers Theory");
    expect(c.textContent).toContain("Asha Rao");
    expect(c.textContent).toContain("asha");
    expect((field(c, "Shop name") as HTMLInputElement).value).toBe("Bakers Theory");
    expect((field(c, "Shop code") as HTMLInputElement).value).toBe("bakers-theory");
  });

  it("says 'Shop not found' with a way back for an unknown or malformed id", async () => {
    fetchMock = vi.fn(async () => apiError(404, "NOT_FOUND", "We couldn't find that. It may have been removed."));
    vi.stubGlobal("fetch", fetchMock);
    const c = await open("not-a-uuid");
    expect(c.querySelector("h1")?.textContent).toBe("Shop not found");
    expect(c.querySelector<HTMLAnchorElement>('a[href="/admin"]')?.textContent).toContain("Back to shops");
  });

  it("sends an admin whose session has ended to the admin sign-in", async () => {
    fetchMock = vi.fn(async () => apiError(401, "UNAUTHENTICATED", "Please log in to continue."));
    vi.stubGlobal("fetch", fetchMock);
    await open();
    expect(window.location.assign).toHaveBeenCalledWith("/admin/login");
  });
});

describe("shop details", () => {
  it("sends only the field that changed", async () => {
    serve();
    const c = await open();
    type(c, "Shop name", "Bakers Theory Two");
    await press("Save changes", shopForm(c));
    expect(sent()).toEqual([{ url: `/api/platform/shops/${SHOP}`, method: "PATCH", body: { name: "Bakers Theory Two" } }]);
  });

  it("does not save when nothing has changed", async () => {
    serve();
    const c = await open();
    expect(button(c, "Save changes").disabled).toBe(true);
  });

  it("warns that old login links stop working when the code changes, and shows the new link afterwards", async () => {
    serve();
    const c = await open();
    type(c, "Shop code", "bakers-two");
    expect(c.textContent).toContain("Saving this stops old login links from working");
    await press("Save changes", shopForm(c));
    expect(sent()[0].body).toEqual({ slug: "bakers-two" });
    expect((c.querySelector("#login-link") as HTMLInputElement).value).toBe(`${ORIGIN}/login/bakers-two`);
  });

  it("shows a taken shop code next to the code field and keeps what was typed", async () => {
    serve(detail(), apiError(409, "SLUG_TAKEN", "That shop code can't be used. Try another."));
    const c = await open();
    type(c, "Shop code", "cafe-mocha");
    await press("Save changes", shopForm(c));
    expect(errorFor(field(c, "Shop code"))).toBe("That shop code can't be used. Try another.");
    expect((field(c, "Shop code") as HTMLInputElement).value).toBe("cafe-mocha");
  });

  it("can be typed, erased and retyped", async () => {
    serve();
    const c = await open();
    type(c, "Shop name", "");
    await press("Save changes", shopForm(c));
    expect(errorFor(field(c, "Shop name"))).toBe("Please enter a name.");
    type(c, "Shop name", "Bakers Two");
    expect(errorFor(field(c, "Shop name"))).toBeUndefined();
    expect((field(c, "Shop name") as HTMLInputElement).value).toBe("Bakers Two");
    type(c, "Shop code", "");
    type(c, "Shop code", "bakers-two");
    expect((field(c, "Shop code") as HTMLInputElement).value).toBe("bakers-two");
  });
});

describe("suspending and reactivating", () => {
  it("asks first, names the shop, and starts focus on Cancel; nothing is sent until the confirm", async () => {
    serve();
    const c = await open();
    await press("Suspend shop");
    expect(dialog()?.textContent).toContain("Suspend Bakers Theory?");
    expect(dialog()?.textContent).toContain("Everyone in Bakers Theory loses access straight away");
    expect(document.activeElement).toBe(button(dialog()!, "Cancel"));
    expect(sent()).toEqual([]);
    await press("Cancel", dialog()!);
    expect(dialog()).toBeNull();
    expect(sent()).toEqual([]);
    expect(c.textContent).toContain("Active");
  });

  it("suspends after the confirm and shows the shop as suspended", async () => {
    serve();
    const c = await open();
    await press("Suspend shop");
    await press("Suspend", dialog()!);
    expect(sent()).toEqual([{ url: `/api/platform/shops/${SHOP}`, method: "PATCH", body: { status: "suspended" } }]);
    expect(c.textContent).toContain("Suspended");
    expect(button(c, "Reactivate shop")).toBeDefined();
  });

  it("reactivates at once", async () => {
    serve(detail({ status: "suspended" }));
    const c = await open();
    await press("Reactivate shop");
    expect(dialog()).toBeNull();
    expect(sent()).toEqual([{ url: `/api/platform/shops/${SHOP}`, method: "PATCH", body: { status: "active" } }]);
    expect(c.textContent).toContain("Active");
  });
});

describe("the Owner", () => {
  it("sends only the Owner's name when only the name changed", async () => {
    serve();
    const c = await open();
    type(c, "Owner name", "Asha R.");
    await press("Save changes", ownerForm(c));
    expect(sent()).toEqual([{ url: `/api/platform/shops/${SHOP}/owner`, method: "PATCH", body: { name: "Asha R." } }]);
  });

  it("warns that a new User ID signs the Owner out now and must be used from then on", async () => {
    serve();
    const c = await open();
    type(c, "Owner User ID", "asha-rao");
    expect(c.textContent).toContain("signs the Owner out now");
    expect(c.textContent).toContain("must use the new User ID from now on");
  });

  it("shows a taken User ID next to its field", async () => {
    serve(detail(), apiError(409, "USER_ID_TAKEN", "That user ID can't be used in this shop. Try another."));
    const c = await open();
    type(c, "Owner User ID", "ravi");
    await press("Save changes", ownerForm(c));
    expect(errorFor(field(c, "Owner User ID"))).toBe("That user ID can't be used in this shop. Try another.");
  });

  it("can be typed, erased and retyped", async () => {
    serve();
    const c = await open();
    type(c, "Owner name", "");
    type(c, "Owner User ID", "");
    await press("Save changes", ownerForm(c));
    expect(errorFor(field(c, "Owner name"))).toBe("Please enter a name.");
    expect(errorFor(field(c, "Owner User ID"))).toBeDefined();
    type(c, "Owner name", "Asha Rao");
    expect(errorFor(field(c, "Owner name"))).toBeUndefined();
    type(c, "Owner User ID", "asha");
    expect((field(c, "Owner User ID") as HTMLInputElement).value).toBe("asha");
  });
});

describe("resetting the Owner's password", () => {
  it("asks first, names the Owner, and says who is signed out; focus starts on Cancel", async () => {
    serve();
    const c = await open();
    type(c, "New temporary password", "Reset-pass-2");
    await press("Reset password…");
    expect(dialog()?.textContent).toContain("Reset password for Asha Rao?");
    expect(dialog()?.textContent).toContain("Asha Rao is signed out everywhere");
    expect(dialog()?.textContent).toContain("Other staff are not affected");
    expect(document.activeElement).toBe(button(dialog()!, "Cancel"));
    expect(sent()).toEqual([]);
  });

  it("sends the new password after the confirm, then clears the field", async () => {
    serve();
    const c = await open();
    type(c, "New temporary password", "Reset-pass-2");
    await press("Reset password…");
    await press("Reset password", dialog()!);
    expect(sent()).toEqual([{ url: `/api/platform/shops/${SHOP}/owner/password`, method: "POST", body: { password: "Reset-pass-2" } }]);
    expect((field(c, "New temporary password") as HTMLInputElement).value).toBe("");
    expect(c.textContent).toContain("must choose a new password at their next login");
  });

  it("checks the password before asking for the confirm", async () => {
    serve();
    const c = await open();
    type(c, "New temporary password", "short");
    await press("Reset password…");
    expect(dialog()).toBeNull();
    expect(errorFor(field(c, "New temporary password"))).toBe("Passwords need at least 8 characters.");
    expect(sent()).toEqual([]);
  });

  it("can be typed, erased and retyped", async () => {
    serve();
    const c = await open();
    type(c, "New temporary password", "Reset-pass-2");
    type(c, "New temporary password", "");
    type(c, "New temporary password", "Reset-pass-3");
    expect((field(c, "New temporary password") as HTMLInputElement).value).toBe("Reset-pass-3");
  });
});

describe("fix round 1", () => {
  it("clears 'Copied.' when the code changes again and the box shows a new link", async () => {
    serve();
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    const c = await open();
    type(c, "Shop code", "bakers-two");
    await press("Save changes", shopForm(c));
    await press("Copy link");
    expect(c.textContent).toContain("Copied.");
    type(c, "Shop code", "bakers-three");
    await press("Save changes", shopForm(c));
    expect((c.querySelector("#login-link") as HTMLInputElement).value).toBe(`${ORIGIN}/login/bakers-three`);
    expect(c.textContent).not.toContain("Copied.");
  });

  it("reads the shop again after a save, so other admins' changes show", async () => {
    serve();
    const c = await open();
    type(c, "Shop name", "Bakers Two");
    await press("Save changes", shopForm(c));
    const reads = fetchMock.mock.calls.filter(([, init]) => ((init as RequestInit | undefined)?.method ?? "GET") === "GET");
    expect(reads.length).toBe(2);
    expect((field(c, "Shop name") as HTMLInputElement).value).toBe("Bakers Two");
  });

  it("warns about a shop code change only for a valid, changed code", async () => {
    serve();
    const c = await open();
    type(c, "Shop code", "Bad Code!");
    expect(c.textContent).not.toContain("Saving this stops old login links");
    type(c, "Shop code", "");
    expect(c.textContent).not.toContain("Saving this stops old login links");
    type(c, "Shop code", "bakers-theory");
    expect(c.textContent).not.toContain("Saving this stops old login links");
    type(c, "Shop code", "bakers-two");
    expect(c.textContent).toContain("Saving this stops old login links from working");
  });

  it("warns about a User ID change only for a valid, changed User ID", async () => {
    serve();
    const c = await open();
    type(c, "Owner User ID", "a b");
    expect(c.textContent).not.toContain("Saving this signs the Owner out now");
    type(c, "Owner User ID", "asha");
    expect(c.textContent).not.toContain("Saving this signs the Owner out now");
    type(c, "Owner User ID", "asha-rao");
    expect(c.textContent).toContain("Saving this signs the Owner out now");
  });

  it("words the suspend and reactivate texts as what happens, with no sessions ending", async () => {
    serve();
    const c = await open();
    expect(c.textContent).toContain("Suspending cuts off everyone in this shop at once. Nobody can sign in until it is reactivated. Devices that are already signed in work again then.");
    await press("Suspend shop");
    expect(dialog()?.textContent).toContain("Devices that are already signed in work again then");
    await press("Cancel", dialog()!);
    await press("Suspend shop");
    await press("Suspend", dialog()!);
    expect(c.textContent).toContain("Devices that are already signed in work again");
  });

  it("moves focus to the Status heading after a confirmed suspend and after a reactivate", async () => {
    serve();
    const c = await open();
    await press("Suspend shop");
    await press("Suspend", dialog()!);
    expect(document.activeElement?.textContent).toBe("Status");
    await press("Reactivate shop");
    expect(document.activeElement?.textContent).toBe("Status");
  });

  it("moves focus to the password heading after a confirmed reset", async () => {
    serve();
    const c = await open();
    type(c, "New temporary password", "Reset-pass-2");
    await press("Reset password…");
    await press("Reset password", dialog()!);
    expect(document.activeElement?.textContent).toBe("Reset the Owner's password");
  });

  it("sends one suspend when the button is clicked twice in the same tick", async () => {
    serve();
    await open();
    await press("Suspend shop");
    const suspend = button(dialog()!, "Suspend");
    await act(async () => {
      suspend.click();
      suspend.click();
    });
    expect(sent()).toHaveLength(1);
  });

  it("sends one reactivate when the button is clicked twice in the same tick", async () => {
    serve(detail({ status: "suspended" }));
    await open();
    const reactivate = button(mounted!.container, "Reactivate shop");
    await act(async () => {
      reactivate.click();
      reactivate.click();
    });
    expect(sent()).toHaveLength(1);
  });

  it("sends one reset when the button is clicked twice in the same tick", async () => {
    serve();
    await open();
    type(mounted!.container, "New temporary password", "Reset-pass-2");
    await press("Reset password…");
    const reset = button(dialog()!, "Reset password");
    await act(async () => {
      reset.click();
      reset.click();
    });
    expect(sent()).toHaveLength(1);
  });
});

describe("fix round 1: focus from the keyboard", () => {
  it("moves focus to the Status heading after a confirmed suspend opened from a focused button", async () => {
    serve();
    await open();
    const opener = button(mounted!.container, "Suspend shop");
    act(() => opener.focus());
    await press("Suspend shop");
    await press("Suspend", dialog()!);
    expect(document.activeElement?.id).toBe("shop-status");
  });
});
