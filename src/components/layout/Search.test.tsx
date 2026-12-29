// @vitest-environment jsdom
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SessionProvider } from "@/components/system/SessionProvider.tsx";
import { json, makeMe, mount, typeInto } from "@/test/dom.tsx";
import type { PermissionKey } from "@/shared/permissions.ts";
import { FindField } from "./Search.tsx";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }), usePathname: () => "/dashboard" }));

const ALL: PermissionKey[] = ["bill.history", "customers.view", "stock.view"];
const BILL = "11111111-1111-4111-8111-111111111111";
const CUST = "22222222-2222-4222-8222-222222222222";
const PROD = "33333333-3333-4333-8333-333333333333";

const bill = (n: number) => ({
  id: BILL,
  number: `BK-${n}`,
  kind: "normal",
  date: "2026-12-29",
  at: "2026-12-29T10:00:00Z",
  branchId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  branchName: "Main",
  customerName: "Asha",
  customerPhone: "",
  total: "120.00",
  udhaar: "0.00",
  cancelled: false,
  staffName: "Owner",
  paidBy: ["cash"],
});
const customer = { id: CUST, name: "Asha Rao", phone: "9876543210", balance: "50.00", spend: "900.00", visits: 3, lastVisit: null };
const product = {
  id: PROD,
  name: "Brown bread",
  categoryName: null,
  unitName: "pcs",
  pieceUnitName: null,
  packSize: null,
  tracksExpiry: false,
  countsStock: true,
  asksPrice: false,
  ownUse: false,
  photoVersion: null,
  optionNames: [],
  lowCount: 0,
  outCount: 0,
  earliestExpiry: null,
  expiry: "none",
  matchedBarcode: false,
  variants: [{ id: "44444444-4444-4444-8444-444444444444", optionValues: [], price: "40.00", piecePrice: null, barcode: "", stock: { packs: "3", loose: "0" }, status: "ok", short: { packs: "0", loose: "0" } }],
};

type Route = (url: string, body: unknown) => Response | Promise<Response>;
let mounted: ReturnType<typeof mount> | undefined;
let onDone: ReturnType<typeof vi.fn<() => void>>;

function setup(permissions: PermissionKey[], routes: Record<string, Route>) {
  const fetchMock = vi.fn(async (url: string, init: RequestInit) => {
    const key = `${init.method} ${url.replace(/\?.*$/, "")}`;
    const route = routes[key];
    if (!route) throw new Error(`unexpected ${key}`);
    return route(url, init.body ? JSON.parse(init.body as string) : undefined);
  });
  vi.stubGlobal("fetch", fetchMock);
  onDone = vi.fn<() => void>();
  mounted = mount(
    <SessionProvider me={makeMe({ role: "Staff", permissions })}>
      <FindField onDone={onDone} />
    </SessionProvider>,
  );
  return fetchMock;
}

const input = () => document.querySelector<HTMLInputElement>('input[role="combobox"]')!;
const list = () => document.querySelector<HTMLElement>('[role="listbox"]');
const shown = () => list() !== null && !list()!.hidden;
const wait = (ms: number) => act(() => new Promise((resolve) => setTimeout(resolve, ms)));
const type = async (text: string) => {
  act(() => typeInto(input(), text));
  await wait(300);
};
const key = (k: string) => act(() => input().dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true })));

const answers = {
  "POST /api/bills/search": () => json(200, { items: [bill(1)], next: null, staff: [] }),
  "POST /api/customers/search": () => json(200, { total: 1, items: [customer] }),
  "GET /api/products": () => json(200, { total: 1, items: [product] }),
};

beforeEach(() => {
  vi.useRealTimers();
});
afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
  vi.unstubAllGlobals();
});

describe("FindField asks only what the person may see", () => {
  it("asks the three lists when it has all three rights", async () => {
    const fetchMock = setup(ALL, answers);
    await type("ab");
    const urls = fetchMock.mock.calls.map(([url]) => url);
    expect(urls).toEqual(expect.arrayContaining(["/api/bills/search", "/api/customers/search", "/api/products?search=ab&sort=added&offset=0"]));
    expect(JSON.parse(fetchMock.mock.calls.find(([url]) => url === "/api/customers/search")![1].body as string)).toEqual({ search: "ab", sort: "name", offset: 0 });
  });

  it("asks only the list of the one right it has", async () => {
    const fetchMock = setup(["customers.view"], answers);
    await type("ab");
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual(["/api/customers/search"]);
  });
});

describe("FindField timing", () => {
  it("needs two characters, and waits 250 ms after the last key", async () => {
    const fetchMock = setup(ALL, answers);
    await type("a");
    expect(fetchMock).not.toHaveBeenCalled();
    act(() => typeInto(input(), "ab"));
    await wait(150);
    expect(fetchMock).not.toHaveBeenCalled();
    await wait(200);
    expect(fetchMock).toHaveBeenCalled();
  });
});

describe("FindField results", () => {
  it("shows the groups with their rows as links to the records", async () => {
    setup(ALL, answers);
    await type("ab");
    const links = [...document.querySelectorAll<HTMLAnchorElement>('[role="option"]')].map((a) => a.getAttribute("href"));
    expect(links).toEqual([`/bills?id=${BILL}`, `/customers?id=${CUST}`, `/stock?id=${PROD}`]);
    const text = list()!.textContent!;
    expect(text).toContain("BK-1");
    expect(text).toContain("Asha Rao");
    expect(text).toContain("Owes ₹50");
    expect(text).toContain("Brown bread");
  });

  it("says which group could not load and lets the others stand", async () => {
    setup(ALL, {
      ...answers,
      "POST /api/bills/search": () => json(500, { error: { code: "INTERNAL", message: "x" }, requestId: "t" }),
    });
    await type("ab");
    expect(list()!.textContent).toContain("Bills could not be loaded.");
    expect(list()!.textContent).toContain("Asha Rao");
  });

  it("leaves out a group that has nothing", async () => {
    setup(ALL, { ...answers, "GET /api/products": () => json(200, { total: 0, items: [] }) });
    await type("ab");
    expect([...document.querySelectorAll('[role="group"]')].map((g) => g.getAttribute("aria-label"))).toEqual(["Bills", "Customers"]);
  });

  it("says when nothing is found", async () => {
    setup(ALL, {
      "POST /api/bills/search": () => json(200, { items: [], next: null, staff: [] }),
      "POST /api/customers/search": () => json(200, { total: 0, items: [] }),
      "GET /api/products": () => json(200, { total: 0, items: [] }),
    });
    await type("zz");
    expect(document.querySelector('[role="status"]')!.textContent).toBe("Nothing found for “zz”.");
  });

  it("drops an answer to words that are no longer typed", async () => {
    let answerOld: (() => void) | undefined;
    setup(ALL, {
      "POST /api/bills/search": (_url, body) =>
        (body as { search: string }).search === "ab"
          ? new Promise<Response>((resolve) => {
              answerOld = () => resolve(json(200, { items: [bill(1)], next: null, staff: [] }));
            })
          : json(200, { items: [bill(2)], next: null, staff: [] }),
      "POST /api/customers/search": () => json(200, { total: 0, items: [] }),
      "GET /api/products": () => json(200, { total: 0, items: [] }),
    });
    await type("ab");
    await type("abc");
    expect(list()!.textContent).toContain("BK-2");
    await act(async () => answerOld?.());
    await wait(10);
    expect(list()!.textContent).not.toContain("BK-1");
    expect(list()!.textContent).toContain("BK-2");
  });
});

describe("FindField keys", () => {
  it("Escape closes the list first, then empties the field", async () => {
    setup(ALL, answers);
    await type("ab");
    expect(shown()).toBe(true);
    key("Escape");
    expect(shown()).toBe(false);
    expect(input().value).toBe("ab");
    key("Escape");
    expect(input().value).toBe("");
  });

  it("arrows move the highlight and Enter leaves for the highlighted result", async () => {
    setup(ALL, answers);
    await type("ab");
    key("ArrowDown");
    key("ArrowDown");
    const active = document.getElementById(input().getAttribute("aria-activedescendant")!);
    expect(active?.getAttribute("href")).toBe(`/customers?id=${CUST}`);
    key("Enter");
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it("Enter with nothing highlighted does nothing, as after a scanner's keys", async () => {
    setup(ALL, answers);
    await type("ab");
    key("Enter");
    expect(onDone).not.toHaveBeenCalled();
    expect(shown()).toBe(true);
  });
});

describe("FindField while the words change, and the keys", () => {
  const status = () => document.querySelector('[role="status"]')!;

  it("says Searching… while the typed words differ from the words searched", async () => {
    setup(ALL, answers);
    await type("ab");
    expect(list()!.textContent).toContain("Asha Rao");
    act(() => typeInto(input(), "abc"));
    expect(status().textContent).toBe("Searching…");
    expect(list()!.querySelector('[role="option"]')).toBeNull();
  });

  it("announces Searching… and Nothing found in a status outside the listbox", async () => {
    setup(ALL, {
      "POST /api/bills/search": () => json(200, { items: [], next: null, staff: [] }),
      "POST /api/customers/search": () => json(200, { total: 0, items: [] }),
      "GET /api/products": () => json(200, { total: 0, items: [] }),
    });
    act(() => typeInto(input(), "zz"));
    expect(status().textContent).toBe("Searching…");
    expect(list()!.contains(status())).toBe(false);
    await wait(300);
    expect(status().textContent).toBe("Nothing found for “zz”.");
    expect(list()!.contains(status())).toBe(false);
  });

  it("scrolls the highlighted result into view with the arrows", async () => {
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    setup(ALL, answers);
    await type("ab");
    key("ArrowDown");
    expect(scroll).toHaveBeenLastCalledWith({ block: "nearest" });
    delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
  });

  it("closes the list when focus leaves the field", async () => {
    setup(ALL, answers);
    await type("ab");
    expect(shown()).toBe(true);
    act(() => input().dispatchEvent(new FocusEvent("focusout", { bubbles: true, relatedTarget: null })));
    expect(shown()).toBe(false);
  });

  it("keeps the list open on a press on a result, so its click still works", async () => {
    setup(ALL, answers);
    await type("ab");
    const option = document.querySelector('[role="option"]')!;
    const press = new MouseEvent("mousedown", { bubbles: true, cancelable: true });
    act(() => option.dispatchEvent(press));
    expect(press.defaultPrevented).toBe(true);
  });
});
