// @vitest-environment jsdom
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { apiError, button, errorFor, field, json, mount, typeInto } from "@/test/dom.tsx";
import { STARTER_KEYS, STARTER_LISTS } from "@/shared/starter-lists.ts";
import { NewShopModal } from "./NewShopModal.tsx";

const SHOP_ID = "11111111-1111-4111-8111-111111111111";
const ORIGIN = window.location.origin;

const onCreated = vi.fn();
const onClose = vi.fn();
let mounted: ReturnType<typeof mount> | undefined;
let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  onCreated.mockReset();
  onClose.mockReset();
  fetchMock = vi.fn(async () => json(201, { id: SHOP_ID }));
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
  vi.unstubAllGlobals();
});

const sent = () =>
  fetchMock.mock.calls.map(([url, init]) => ({
    url: String(url),
    method: (init as RequestInit | undefined)?.method ?? "GET",
    body: (init as RequestInit | undefined)?.body ? JSON.parse(String((init as RequestInit).body)) : undefined,
  }));

const VALID: Record<string, string> = {
  "Shop name": "Bakers Theory",
  "Shop code": "bakers-theory",
  "First branch name": "Main",
  "Branch code": "MN",
  "Owner name": "Asha Rao",
  "Owner User ID": "asha",
  "Temporary password": "Temp-pass-1",
};

function open(props: Partial<{ onClose: () => void; onCreated: () => void }> = {}) {
  mounted = mount(<NewShopModal onClose={props.onClose ?? onClose} onCreated={props.onCreated ?? onCreated} />);
  return mounted.container;
}

const type = (c: HTMLElement, label: string, value: string) => act(() => typeInto(field(c, label), value));
const fillAll = (c: HTMLElement, overrides: Record<string, string> = {}) => {
  for (const [label, value] of Object.entries({ ...VALID, ...overrides })) type(c, label, value);
};
const submit = async (c: HTMLElement) => act(async () => button(c, "Create shop").click());
const text = (c: HTMLElement) => c.textContent ?? "";

describe("suggested shop code", () => {
  it("follows the name until the code is edited by hand", () => {
    const c = open();
    type(c, "Shop name", "Café Mocha & Co.");
    expect((field(c, "Shop code") as HTMLInputElement).value).toBe("cafe-mocha-co");
    type(c, "Shop name", "Cafe Mocha Two");
    expect((field(c, "Shop code") as HTMLInputElement).value).toBe("cafe-mocha-two");
  });

  it("stops following the name once the code has been edited", () => {
    const c = open();
    type(c, "Shop name", "Mocha");
    type(c, "Shop code", "my-own-code");
    type(c, "Shop name", "Mocha Two");
    expect((field(c, "Shop code") as HTMLInputElement).value).toBe("my-own-code");
  });

  it("stays edited when the code is erased, so a new name does not refill it", () => {
    const c = open();
    type(c, "Shop name", "Mocha");
    type(c, "Shop code", "");
    type(c, "Shop name", "Mocha Two");
    expect((field(c, "Shop code") as HTMLInputElement).value).toBe("");
  });
});

describe("validation", () => {
  it("puts the schema's message next to each empty field and sends nothing", async () => {
    const c = open();
    await submit(c);
    expect(errorFor(field(c, "Shop name"))).toBe("Please enter a name.");
    expect(errorFor(field(c, "Shop code"))).toContain("lowercase letters");
    expect(errorFor(field(c, "First branch name"))).toBe("Please enter a name.");
    expect(errorFor(field(c, "Branch code"))).toBe("Use 2 to 4 letters or numbers for the branch code.");
    expect(errorFor(field(c, "Owner name"))).toBe("Please enter a name.");
    expect(errorFor(field(c, "Owner User ID"))).toContain("3 to 32 letters or numbers");
    expect(errorFor(field(c, "Temporary password"))).toBe("Passwords need at least 8 characters.");
    expect(field(c, "Shop name").getAttribute("aria-invalid")).toBe("true");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("drops a field's message as soon as that field is typed in again", async () => {
    const c = open();
    await submit(c);
    type(c, "Shop name", "Bakers");
    expect(errorFor(field(c, "Shop name"))).toBeUndefined();
    expect(errorFor(field(c, "Owner name"))).toBe("Please enter a name.");
  });

  it("sends the values the shared schema produces: trimmed, upper-case branch code, lower-case User ID", async () => {
    const c = open();
    fillAll(c, { "Branch code": " mn ", "Owner User ID": " Asha " });
    await submit(c);
    expect(sent()).toEqual([
      {
        url: "/api/platform/shops",
        method: "POST",
        body: {
          name: "Bakers Theory",
          slug: "bakers-theory",
          branch: { name: "Main", code: "MN" },
          owner: { name: "Asha Rao", userId: "asha", password: "Temp-pass-1" },
          starter: "any",
        },
      },
    ]);
  });
});

describe("the API's answers", () => {
  it("shows a taken shop code next to the code field, and keeps everything that was typed", async () => {
    fetchMock.mockImplementation(async () => apiError(409, "SLUG_TAKEN", "That shop code can't be used. Try another."));
    const c = open();
    fillAll(c);
    await submit(c);
    expect(errorFor(field(c, "Shop code"))).toBe("That shop code can't be used. Try another.");
    expect((field(c, "Shop name") as HTMLInputElement).value).toBe("Bakers Theory");
    expect((field(c, "Owner name") as HTMLInputElement).value).toBe("Asha Rao");
    expect((field(c, "Temporary password") as HTMLInputElement).value).toBe("Temp-pass-1");
    expect(onCreated).not.toHaveBeenCalled();
  });

  it("shows any other failure above the form, with the API's message", async () => {
    fetchMock.mockImplementation(async () => apiError(500, "INTERNAL", "Something went wrong. Please try again."));
    const c = open();
    fillAll(c);
    await submit(c);
    expect(c.querySelector('[role="alert"]')?.textContent).toBe("Something went wrong. Please try again.");
  });

  it("sends one request per submit, even when the form is submitted twice at once", async () => {
    const c = open();
    fillAll(c);
    const form = c.querySelector("form")!;
    await act(async () => {
      form.requestSubmit();
      form.requestSubmit();
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe("after the shop is created", () => {
  it("shows the full login link on this site, the Owner's User ID and a reminder about the temporary password", async () => {
    const c = open();
    fillAll(c);
    await submit(c);
    const link = `${ORIGIN}/login/bakers-theory`;
    expect((c.querySelector("#login-link") as HTMLInputElement).value).toBe(link);
    expect(text(c)).toContain("asha");
    expect(text(c)).toMatch(/pass on the temporary password/i);
    expect(onCreated).toHaveBeenCalledTimes(1);
  });

  it("says when the copy worked", async () => {
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    try {
      const c = open();
      fillAll(c);
      await submit(c);
      await act(async () => button(c, "Copy link").click());
      expect(writeText).toHaveBeenCalledWith(`${ORIGIN}/login/bakers-theory`);
      expect(text(c)).toContain("Copied.");
    } finally {
      Object.defineProperty(navigator, "clipboard", { value: undefined, configurable: true });
    }
  });

  it("still helps when the clipboard is not available", async () => {
    Object.defineProperty(navigator, "clipboard", { value: undefined, configurable: true });
    const c = open();
    fillAll(c);
    await submit(c);
    await act(async () => button(c, "Copy link").click());
    expect(text(c)).toContain("Copying isn't available here");
    expect((c.querySelector("#login-link") as HTMLInputElement).value).toBe(`${ORIGIN}/login/bakers-theory`);
  });

  it("drops the temporary password once it is saved, so a closed dialog keeps nothing", async () => {
    const c = open();
    fillAll(c);
    await submit(c);
    expect(c.querySelector('input[type="password"]')).toBeNull();
    mounted!.unmount();
    mounted = undefined;
    const reopened = open();
    expect((field(reopened, "Temporary password") as HTMLInputElement).value).toBe("");
  });
});

describe("the temporary password field", () => {
  it("is masked, asks the browser not to save it, and can be shown and hidden", async () => {
    const c = open();
    const input = field(c, "Temporary password") as HTMLInputElement;
    expect(input.type).toBe("password");
    expect(input.autocomplete).toBe("new-password");
    await act(async () => button(c, "Show password").click());
    expect(input.type).toBe("text");
    await act(async () => button(c, "Hide password").click());
    expect(input.type).toBe("password");
  });

  it("can be typed, erased and retyped", () => {
    const c = open();
    type(c, "Temporary password", "Temp-pass-1");
    type(c, "Temporary password", "");
    type(c, "Temporary password", "Temp-pass-2");
    expect((field(c, "Temporary password") as HTMLInputElement).value).toBe("Temp-pass-2");
  });
});

describe("every field", () => {
  it.each(Object.keys(VALID))("%s can be typed, erased and retyped", (label) => {
    const c = open();
    type(c, label, VALID[label]);
    type(c, label, "");
    type(c, label, VALID[label]);
    expect((field(c, label) as HTMLInputElement).value).toBe(VALID[label]);
  });
});

describe("fix round 1: focus", () => {
  it("moves focus into the 'Shop created' content, so a screen reader and keyboard start there", async () => {
    const c = open();
    fillAll(c);
    await submit(c);
    expect(document.activeElement?.tagName).toBe("P");
    expect(document.activeElement?.textContent).toMatch(/ is set up\. /);
  });
});

describe("starter list", () => {
  const starter = (c: HTMLElement) => c.querySelector("select") as HTMLSelectElement;

  it("is a select labelled Starter list, offering the shared lists with Any shop first and chosen", () => {
    const c = open();
    expect(field(c, "Starter list")).toBe(starter(c));
    expect([...starter(c).options].map((o) => o.textContent)).toEqual(STARTER_KEYS.map((key) => STARTER_LISTS[key].label));
    expect(starter(c).options[0].textContent).toBe("Any shop");
    expect(starter(c).value).toBe("any");
  });

  it("explains what the list fills in and that the Owner can change it", () => {
    const c = open();
    expect(text(c)).toContain("Only fills in the first categories and units. The Owner can change them.");
    expect(starter(c).getAttribute("aria-describedby")).toContain("shop-starter-hint");
  });

  it("sends the list that was chosen", async () => {
    const c = open();
    act(() => {
      starter(c).value = "grocery";
      starter(c).dispatchEvent(new Event("change", { bubbles: true }));
    });
    fillAll(c);
    await submit(c);
    expect(sent()[0].body.starter).toBe("grocery");
  });
});
