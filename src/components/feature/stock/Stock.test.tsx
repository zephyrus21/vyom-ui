// @vitest-environment jsdom
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { z } from "zod";
import { Topbar } from "@/components/layout/Topbar.tsx";
import { SessionProvider } from "@/components/system/SessionProvider.tsx";
import { useBranch } from "@/lib/branch-store.ts";
import type { PermissionKey } from "@/shared/permissions.ts";
import type { productRow } from "@/shared/product-schemas.ts";
import type { Me } from "@/shared/schemas.ts";
import { B1, B2, apiError, button, field, json, makeMe, mount, typeInto } from "@/test/dom.tsx";
import { P, STOCK_LISTS, V, key, scan, screwDetail, shoeDetail } from "@/test/stock.tsx";
import { Stock } from "./Stock.tsx";

type Row = z.infer<typeof productRow>;

const nav = vi.hoisted(() => ({ replace: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), replace: nav.replace }), usePathname: () => "/stock" }));

const uid = (n: number, base = 0) => `00000000-0000-4000-8000-${String(base + n).padStart(12, "0")}`;
const CAT_MEN = uid(1, 900_000);
const SUMMARY = { products: 2, stockValue: "840200.00", lowOrOut: 1, expiring: 1, short: 0 };
const SETTINGS = { usesOptions: true, usesExpiry: true, usesPacks: true, pricesIncludeGst: true, lowStockLevel: "5", expiringSoonDays: 7 };
const LISTS = { categories: [{ id: CAT_MEN, name: "Men", productCount: 1 }], units: [], reasons: [] };

// A product with no options: one variant, its stock in packs.
function plain(n: number, o: Partial<Row> = {}): Row {
  return {
    id: uid(n),
    name: `Product ${n}`,
    categoryName: "Men",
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
    variants: [{ id: uid(n, 500_000), optionValues: [], price: "180.00", piecePrice: null, barcode: "", short: { packs: "0", loose: "0" }, stock: { packs: "5", loose: "0" }, status: "ok" }],
    ...o,
  };
}

// A product with two sizes, one of them low and one out.
const shoe = (n: number, o: Partial<Row> = {}): Row => ({
  ...plain(n),
  name: "Running shoe",
  unitName: "pair",
  optionNames: ["Size", "Colour"],
  lowCount: 1,
  outCount: 1,
  variants: [
    { id: uid(n, 500_000), optionValues: ["6", "Black"], price: "1999.00", piecePrice: null, barcode: "", short: { packs: "0", loose: "0" }, stock: { packs: "4", loose: "0" }, status: "low" },
    { id: uid(n + 1, 500_000), optionValues: ["6", "White"], price: "2499.00", piecePrice: null, barcode: "", short: { packs: "0", loose: "0" }, stock: { packs: "0", loose: "0" }, status: "out" },
  ],
  ...o,
});

const page = (items: Row[], total = items.length) => json(200, { total, items });

type Handler = (params: URLSearchParams, init: RequestInit) => Response | Promise<Response>;

// Serves the screen's reads. Overrides in `extra` win; any other call throws, so a stray request fails the test.
function fakeApi({ list = () => page([]), extra = {} }: { list?: Handler; extra?: Record<string, () => Response | Promise<Response>> } = {}) {
  return vi.fn(async (url: string, init: RequestInit = {}) => {
    const u = new URL(url, "http://localhost");
    const key = `${init.method ?? "GET"} ${u.pathname}`;
    if (extra[key]) return extra[key]();
    if (key === "GET /api/products") return list(u.searchParams, init);
    if (key === "GET /api/products/summary") return json(200, SUMMARY);
    if (key === "GET /api/lists") return json(200, LISTS);
    if (key === "GET /api/shop/settings") return json(200, SETTINGS);
    throw new Error(`unexpected call ${key}`);
  });
}

const callsTo = (fetchMock: ReturnType<typeof fakeApi>, path: string) =>
  fetchMock.mock.calls
    .filter(([url]) => new URL(url as string, "http://localhost").pathname === path)
    .map(([url, init]) => ({ url: url as string, init: init as RequestInit }));

const settle = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
const settleFake = () =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
const advance = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });

const OWNER = () => makeMe({ role: "Owner" });
const staff = (permissions: PermissionKey[], branches: Me["branches"] = [{ id: B1, name: "Main", code: "MN", isOpen: true }]) =>
  makeMe({ role: "Staff", permissions, branches });

let mounted: ReturnType<typeof mount> | undefined;
const unmountAll = () => {
  mounted?.unmount();
  mounted = undefined;
};
beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(() => {
  unmountAll();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function renderStock(me: Me, top = false) {
  mounted = mount(
    <SessionProvider me={me}>
      {top && <Topbar />}
      <Stock />
    </SessionProvider>,
  );
  return mounted.container;
}

const searchBox = (c: ParentNode) => field(c, "Search or scan") as HTMLInputElement;
const rows = (c: ParentNode) => [...c.querySelectorAll<HTMLElement>('li[id^="product-"]')];
const tile = (c: ParentNode, label: string) => [...c.querySelectorAll("button")].find((b) => b.textContent?.includes(label)) ?? null;
const hasButton = (c: ParentNode, text: string) =>
  [...c.querySelectorAll("button")].some((b) => b.textContent?.trim() === text || b.getAttribute("aria-label") === text);
const dialog = (c: ParentNode) => c.querySelector<HTMLElement>('[role="dialog"]')!;
const statusText = (c: ParentNode) => c.querySelector("#stock-status")?.textContent;
// What a screen reader is told: the one live region, which changes only when an answer lands or a scan is made.
const liveText = (c: ParentNode) => c.querySelector('[role="status"]')?.textContent;
// Sets a select's value the way a user does, so React's onChange sees it.
const choose = (el: HTMLSelectElement, value: string) => {
  el.value = value;
  el.dispatchEvent(new Event("change", { bubbles: true }));
};
const openActions = async (c: ParentNode, name: string) => {
  button(c, `Actions for ${name}`).click();
  await settle();
};
const pressEnter = (input: HTMLInputElement) =>
  act(() => {
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  });

describe("Stock screen: summary and tiles", () => {
  it("shows the product count and the stock value in whole rupees", async () => {
    vi.stubGlobal("fetch", fakeApi({ list: () => page([plain(1), plain(2)], 2) }));
    const c = renderStock(OWNER(), true); // the page's name is in the top
    await settle();
    expect(c.querySelector("h1")?.firstChild?.textContent).toBe("Stock"); // the branch stands beside it
    expect(c.textContent).toContain("₹8,40,200");
    expect(c.textContent).not.toContain("₹8,40,200.00");
  });

  it("filters by the Low tile, and a second press clears the filter", async () => {
    const fetchMock = fakeApi({ list: () => page([plain(1)]) });
    vi.stubGlobal("fetch", fetchMock);
    const c = renderStock(OWNER());
    await settle();
    tile(c, "Low or out")!.click();
    await settle();
    expect(callsTo(fetchMock, "/api/products").at(-1)!.url).toContain("status=low");
    expect(tile(c, "Low or out")!.getAttribute("aria-pressed")).toBe("true");
    tile(c, "Low or out")!.click();
    await settle();
    expect(callsTo(fetchMock, "/api/products").at(-1)!.url).not.toContain("status=");
    expect(tile(c, "Low or out")!.getAttribute("aria-pressed")).toBe("false");
  });

  it("keeps the rows and tiles on screen, marked busy, while the same branch reloads", async () => {
    let finish: (value: Response) => void = () => {};
    const slow = new Promise<Response>((resolve) => {
      finish = resolve;
    });
    vi.stubGlobal("fetch", fakeApi({ list: (params) => (params.get("status") ? slow : page([plain(1, { name: "Copper wire" })])) }));
    const c = renderStock(OWNER());
    await settle();
    tile(c, "Low or out")!.click();
    await settle();
    expect(c.textContent).toContain("Copper wire");
    expect(c.querySelector('[aria-busy="true"]')).not.toBeNull();
    expect(tile(c, "Low or out")!.getAttribute("aria-pressed")).toBe("true");
    await act(async () => {
      finish(page([]));
    });
    await settle();
    expect(c.querySelector('[aria-busy="true"]')).toBeNull();
  });

  it("shows the Expiring tile when the shop uses expiry", async () => {
    vi.stubGlobal("fetch", fakeApi());
    const c = renderStock(OWNER());
    await settle();
    expect(tile(c, "Expiring")).not.toBeNull();
  });

  it("hides the Expiring tile when the shop does not use expiry", async () => {
    vi.stubGlobal("fetch", fakeApi({ extra: { "GET /api/shop/settings": () => json(200, { ...SETTINGS, usesExpiry: false }) } }));
    const c = renderStock(OWNER());
    await settle();
    expect(tile(c, "Low or out")).not.toBeNull();
    expect(tile(c, "Expiring")).toBeNull();
  });

  it("sends the chosen category and sort", async () => {
    const fetchMock = fakeApi({ list: () => page([plain(1)]) });
    vi.stubGlobal("fetch", fetchMock);
    const c = renderStock(OWNER());
    await settle();
    choose(c.querySelector("#stock-category") as HTMLSelectElement, CAT_MEN);
    await settle();
    expect(callsTo(fetchMock, "/api/products").at(-1)!.url).toContain(`categoryId=${CAT_MEN}`);
    choose(c.querySelector("#stock-sort") as HTMLSelectElement, "name");
    await settle();
    expect(callsTo(fetchMock, "/api/products").at(-1)!.url).toContain("sort=name");
    expect((c.querySelector("#stock-category") as HTMLSelectElement).value).toBe(CAT_MEN);
  });

  it("names the default sort so it explains itself", async () => {
    vi.stubGlobal("fetch", fakeApi());
    const c = renderStock(OWNER());
    await settle();
    const options = [...(c.querySelector("#stock-sort") as HTMLSelectElement).options].map((o) => o.textContent);
    expect(options).toEqual(["Newest first", "Name (A–Z)", "Stock (low first)", "Expiry (soonest)"]);
  });

  it("loads categories and settings once per branch, not on each search", async () => {
    const fetchMock = fakeApi({ list: () => page([plain(1)]) });
    vi.stubGlobal("fetch", fetchMock);
    const c = renderStock(OWNER());
    await settle();
    tile(c, "Low or out")!.click();
    await settle();
    tile(c, "Low or out")!.click();
    await settle();
    expect(callsTo(fetchMock, "/api/lists").length).toBe(1);
    expect(callsTo(fetchMock, "/api/shop/settings").length).toBe(1);
  });
});

describe("Stock screen: search and Enter", () => {
  it("waits 250 ms after typing before searching", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const fetchMock = fakeApi();
    vi.stubGlobal("fetch", fetchMock);
    const c = renderStock(OWNER());
    await settleFake();
    const before = callsTo(fetchMock, "/api/products").length;
    typeInto(searchBox(c), "sh");
    await settleFake();
    await advance(249);
    expect(callsTo(fetchMock, "/api/products").length).toBe(before);
    await advance(1);
    expect(callsTo(fetchMock, "/api/products").at(-1)!.url).toContain("search=sh");
  });

  it("never lets an older slow answer replace a newer one", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    let finishSlow: (value: Response) => void = () => {};
    const slow = new Promise<Response>((resolve) => {
      finishSlow = resolve;
    });
    vi.stubGlobal("fetch", fakeApi({ list: (params) => (params.get("search") === "a" ? slow : page([plain(2, { name: "Ab washer" })])) }));
    const c = renderStock(OWNER());
    await settleFake();
    typeInto(searchBox(c), "a");
    await advance(250);
    typeInto(searchBox(c), "ab");
    await advance(250);
    await settleFake();
    expect(c.textContent).toContain("Ab washer");
    await act(async () => {
      finishSlow(page([plain(3, { name: "Old answer" })]));
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(c.textContent).toContain("Ab washer");
    expect(c.textContent).not.toContain("Old answer");
  });

  it("ignores an old failure once a newer search has answered", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    let failSlow: (value: Response) => void = () => {};
    const slow = new Promise<Response>((resolve) => {
      failSlow = resolve;
    });
    vi.stubGlobal("fetch", fakeApi({ list: (params) => (params.get("search") === "a" ? slow : page([plain(2, { name: "Ab washer" })])) }));
    const c = renderStock(OWNER());
    await settleFake();
    typeInto(searchBox(c), "a");
    await advance(250);
    typeInto(searchBox(c), "ab");
    await advance(250);
    await settleFake();
    await act(async () => {
      failSlow(apiError(500, "INTERNAL", "Something went wrong. Please try again."));
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(c.querySelector('[role="alert"]')).toBeNull();
    expect(c.textContent).toContain("Ab washer");
  });

  it("ignores a Show more answer that arrives after the search changed", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    let finishMore: (value: Response) => void = () => {};
    const more = new Promise<Response>((resolve) => {
      finishMore = resolve;
    });
    vi.stubGlobal(
      "fetch",
      fakeApi({
        list: (params) => {
          if (params.get("search")) return page([plain(900, { name: "Fresh search" })]);
          if (Number(params.get("offset")) > 0) return more;
          return page(Array.from({ length: 50 }, (_, i) => plain(i + 1)), 60);
        },
      }),
    );
    const c = renderStock(OWNER());
    await settleFake();
    button(c, "Show more").click();
    typeInto(searchBox(c), "fresh");
    await advance(250);
    await settleFake();
    expect(c.textContent).toContain("Fresh search");
    await act(async () => {
      finishMore(page([plain(777, { name: "Old tail" })]));
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(c.textContent).not.toContain("Old tail");
    expect(rows(c).length).toBe(1);
  });

  it("searches at once on Enter, opens the one matching product, scrolls to it and keeps focus in the box with its text selected", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const fetchMock = fakeApi({ list: (params) => (params.get("search") === "8901234" ? page([shoe(7, { matchedBarcode: true })]) : page([plain(1)])) });
    vi.stubGlobal("fetch", fetchMock);
    const c = renderStock(OWNER());
    await settleFake();
    const input = searchBox(c);
    input.focus();
    typeInto(input, "8901234");
    pressEnter(input);
    expect(callsTo(fetchMock, "/api/products").at(-1)!.url).toContain("search=8901234");
    await settleFake();
    expect(button(c, "Running shoe").getAttribute("aria-expanded")).toBe("true");
    expect(c.querySelector('li[data-found="true"]')?.id).toBe(`product-${uid(7)}`);
    expect(Element.prototype.scrollIntoView).toHaveBeenCalled();
    expect(document.activeElement).toBe(input);
    expect(input.selectionStart).toBe(0);
    expect(input.selectionEnd).toBe("8901234".length);
  });

  it("marks the scanned size, brings it into view and says it", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const [black, white] = shoe(7).variants;
    const hit = shoe(7, { matchedBarcode: true, variants: [{ ...black, barcode: "8901111" }, { ...white, barcode: "8901234" }] });
    vi.stubGlobal("fetch", fakeApi({ list: (params) => (params.get("search") === "8901234" ? page([hit]) : page([plain(1)])) }));
    const c = renderStock(OWNER());
    await settleFake();
    typeInto(searchBox(c), "8901234");
    pressEnter(searchBox(c));
    await settleFake();
    const marked = [...c.querySelectorAll('[data-scanned="true"]')];
    expect(marked).toHaveLength(1);
    expect(marked[0].textContent).toContain("6 / White");
    expect(vi.mocked(Element.prototype.scrollIntoView).mock.contexts.at(-1)).toBe(marked[0]);
    expect(liveText(c)).toBe("Found Running shoe, 6 / White");
  });

  it("takes two scans in a row: the second scan replaces the first and opens its own product", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    vi.stubGlobal(
      "fetch",
      fakeApi({
        list: (params) => {
          const s = params.get("search");
          if (s === "8901234") return page([shoe(7, { matchedBarcode: true })]);
          if (s === "8905555") return page([shoe(8, { matchedBarcode: true })]);
          return page([plain(1)]);
        },
      }),
    );
    const c = renderStock(OWNER());
    await settleFake();
    const input = searchBox(c);
    input.focus();
    typeInto(input, "8901234");
    pressEnter(input);
    await settleFake();
    typeInto(input, "8905555");
    pressEnter(input);
    await settleFake();
    expect(input.value).toBe("8905555");
    expect(c.querySelector('li[data-found="true"]')?.id).toBe(`product-${uid(8)}`);
    expect(document.activeElement).toBe(input);
  });

  it("on an unchanged search, keeps the loaded pages and still opens the match", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const fetchMock = fakeApi({
      list: (params) => {
        if (params.get("search") !== "8901") return page([plain(1)]);
        if (Number(params.get("offset")) === 0) return page([shoe(200, { matchedBarcode: true }), ...Array.from({ length: 49 }, (_, i) => plain(i + 2))], 100);
        return page(Array.from({ length: 50 }, (_, i) => plain(i + 51)), 100);
      },
    });
    vi.stubGlobal("fetch", fetchMock);
    const c = renderStock(OWNER());
    await settleFake();
    const input = searchBox(c);
    typeInto(input, "8901");
    pressEnter(input);
    await settleFake();
    button(c, "Show more").click();
    await settleFake();
    expect(rows(c).length).toBe(100);
    button(c, "Running shoe").click();
    await settleFake();
    expect(button(c, "Running shoe").getAttribute("aria-expanded")).toBe("false");
    const before = callsTo(fetchMock, "/api/products").length;
    pressEnter(input);
    await settleFake();
    expect(callsTo(fetchMock, "/api/products").length).toBe(before);
    expect(rows(c).length).toBe(100);
    expect(button(c, "Running shoe").getAttribute("aria-expanded")).toBe("true");
  });

  it("clears the Enter request once used, so a later reload opens nothing", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    vi.stubGlobal(
      "fetch",
      fakeApi({
        list: (params) => {
          if (params.get("status") === "low") return page([shoe(9, { matchedBarcode: true })]);
          return page([shoe(7, { matchedBarcode: true }), shoe(8, { matchedBarcode: true })]);
        },
      }),
    );
    const c = renderStock(OWNER());
    await settleFake();
    const input = searchBox(c);
    typeInto(input, "8901");
    pressEnter(input);
    await settleFake();
    expect(c.querySelectorAll('[aria-expanded="true"]').length).toBe(0);
    tile(c, "Low or out")!.click();
    await settleFake();
    expect(c.querySelectorAll('[aria-expanded="true"]').length).toBe(0);
    expect(c.querySelector('li[data-found="true"]')).toBeNull();
  });

  it("opens nothing on Enter when more than one product matches the barcode", async () => {
    vi.stubGlobal("fetch", fakeApi({ list: () => page([shoe(7, { matchedBarcode: true }), shoe(8, { matchedBarcode: true })]) }));
    const c = renderStock(OWNER());
    await settle();
    const input = searchBox(c);
    typeInto(input, "890");
    pressEnter(input);
    await settle();
    expect(c.querySelectorAll('[aria-expanded="true"]').length).toBe(0);
  });

  it("does not open a row for a search that was only typed, even with one barcode match", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    vi.stubGlobal("fetch", fakeApi({ list: (params) => (params.get("search") ? page([shoe(7, { matchedBarcode: true })]) : page([plain(1)])) }));
    const c = renderStock(OWNER());
    await settleFake();
    typeInto(searchBox(c), "8901234");
    await advance(250);
    await settleFake();
    expect(c.textContent).toContain("Running shoe");
    expect(c.querySelectorAll('[aria-expanded="true"]').length).toBe(0);
  });

  it("shows the no-match state, and Clear filters empties the box and brings the list back", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    vi.stubGlobal("fetch", fakeApi({ list: (params) => (params.get("search") ? page([]) : page([plain(1)])) }));
    const c = renderStock(OWNER());
    await settleFake();
    typeInto(searchBox(c), "zzz");
    await advance(250);
    await settleFake();
    expect(statusText(c)).toBe("No products match");
    button(c, "Clear filters").click();
    await settleFake();
    expect(searchBox(c).value).toBe("");
    expect(rows(c).length).toBe(1);
  });

  it("limits the search box to 120 characters", async () => {
    vi.stubGlobal("fetch", fakeApi());
    const c = renderStock(OWNER());
    await settle();
    expect(searchBox(c).maxLength).toBe(120);
  });
});

describe("Stock screen: list", () => {
  it("adds the next 50 on Show more, without repeating a product", async () => {
    const fetchMock = fakeApi({
      list: (params) => {
        const offset = Number(params.get("offset"));
        const from = offset === 0 ? 1 : 50;
        const to = offset === 0 ? 50 : 99;
        return page(Array.from({ length: to - from + 1 }, (_, i) => plain(from + i)), 120);
      },
    });
    vi.stubGlobal("fetch", fetchMock);
    const c = renderStock(OWNER());
    await settle();
    expect(rows(c).length).toBe(50);
    button(c, "Show more").click();
    await settle();
    expect(callsTo(fetchMock, "/api/products").at(-1)!.url).toContain("offset=50");
    const ids = rows(c).map((r) => r.id);
    expect(ids.length).toBe(99);
    expect(new Set(ids).size).toBe(99);
  });

  it("sends one Show more request for repeated presses", async () => {
    let finish: (value: Response) => void = () => {};
    const more = new Promise<Response>((resolve) => {
      finish = resolve;
    });
    const fetchMock = fakeApi({
      list: (params) => (Number(params.get("offset")) > 0 ? more : page(Array.from({ length: 50 }, (_, i) => plain(i + 1)), 60)),
    });
    vi.stubGlobal("fetch", fetchMock);
    const c = renderStock(OWNER());
    await settle();
    button(c, "Show more").click();
    button(c, "Show more").click();
    await settle();
    expect(callsTo(fetchMock, "/api/products").filter((x) => x.url.includes("offset=50")).length).toBe(1);
    expect(button(c, "Show more").getAttribute("aria-disabled")).toBe("true");
    await act(async () => {
      finish(page([plain(77)], 60));
    });
    await settle();
  });

  it("keeps the products already shown when Show more fails, and offers it again", async () => {
    let calls = 0;
    vi.stubGlobal(
      "fetch",
      fakeApi({
        list: (params) => {
          calls += 1;
          if (Number(params.get("offset")) > 0) return apiError(500, "INTERNAL", "Something went wrong. Please try again.");
          return page(Array.from({ length: 50 }, (_, i) => plain(i + 1)), 60);
        },
      }),
    );
    const c = renderStock(OWNER());
    await settle();
    button(c, "Show more").click();
    await settle();
    expect(rows(c).length).toBe(50);
    expect(c.querySelector('[role="alert"]')?.textContent).toBe("Something went wrong. Please try again.");
    expect(calls).toBe(2);
    expect(button(c, "Show more")).not.toBeNull();
  });

  it("reloads as many pages as are shown, side by side, and keeps all the rows", async () => {
    const fetchMock = fakeApi({
      list: (params) => {
        const offset = Number(params.get("offset"));
        return page(Array.from({ length: 50 }, (_, i) => plain(offset + i + 1)), 100);
      },
      extra: { [`DELETE /api/products/${uid(1)}`]: () => new Response(null, { status: 204 }) },
    });
    vi.stubGlobal("fetch", fetchMock);
    const c = renderStock(OWNER());
    await settle();
    button(c, "Show more").click();
    await settle();
    expect(rows(c).length).toBe(100);
    await openActions(c, "Product 1");
    button(dialog(c), "Delete").click();
    await settle();
    button(dialog(c), "Delete").click();
    await settle();
    const lists = callsTo(fetchMock, "/api/products").slice(-2).map((x) => new URL(x.url, "http://localhost").searchParams.get("offset"));
    expect(lists).toEqual(["0", "50"]);
    expect(rows(c).length).toBe(100);
    expect(statusText(c)).toBe("100 products");
  });

  it("shows nothing from the old branch while the new branch loads", async () => {
    const fetchMock = fakeApi({
      list: (_params, init) => {
        const branch = (init.headers as Record<string, string>)["x-branch-id"];
        return branch === B2 ? page([plain(9, { name: "Annex product" })]) : page([plain(1, { name: "Main product" })]);
      },
    });
    vi.stubGlobal("fetch", fetchMock);
    const c = renderStock(OWNER());
    await settle();
    expect(c.textContent).toContain("Main product");
    act(() => useBranch.getState().setActive(OWNER().shop.id, B2));
    expect(c.textContent).not.toContain("Main product");
    expect(statusText(c)).toBe("Loading products");
    await settle();
    expect(c.textContent).toContain("Annex product");
    expect(c.textContent).not.toContain("Main product");
  });

  it("keeps the old rows with the error and Try again above them when a reload fails", async () => {
    let attempts = 0;
    vi.stubGlobal(
      "fetch",
      fakeApi({
        list: (params) => {
          if (params.get("status") !== "low") return page([plain(1, { name: "Copper wire" })]);
          attempts += 1;
          return attempts === 1 ? apiError(500, "INTERNAL", "Something went wrong. Please try again.") : page([plain(2, { name: "Pipe" })]);
        },
      }),
    );
    const c = renderStock(OWNER());
    await settle();
    tile(c, "Low or out")!.click();
    await settle();
    expect(c.querySelector('[role="alert"]')?.textContent).toBe("Something went wrong. Please try again.");
    expect(c.textContent).toContain("Copper wire");
    button(c, "Try again").click();
    await settle();
    expect(c.querySelector('[role="alert"]')).toBeNull();
    expect(c.textContent).toContain("Pipe");
  });

  it("shows a loading note first, then a failed load with Try again that loads again", async () => {
    let attempts = 0;
    vi.stubGlobal(
      "fetch",
      fakeApi({
        list: () => {
          attempts += 1;
          return attempts === 1 ? apiError(500, "INTERNAL", "Something went wrong. Please try again.") : page([plain(1)]);
        },
      }),
    );
    const c = renderStock(OWNER());
    expect(statusText(c)).toBe("Loading products");
    await settle();
    expect(c.querySelector('[role="alert"]')?.textContent).toBe("Something went wrong. Please try again.");
    button(c, "Try again").click();
    await settle();
    expect(rows(c).length).toBe(1);
  });

  it("announces the count, or the empty state, in one polite status line", async () => {
    vi.stubGlobal("fetch", fakeApi({ list: (params) => (params.get("status") ? page([]) : page([plain(1)])) }));
    const c = renderStock(OWNER());
    await settle();
    expect(statusText(c)).toBe("1 product");
    tile(c, "Low or out")!.click();
    await settle();
    expect(statusText(c)).toBe("No products match");
  });

  it("says there are no products yet when the shop has none", async () => {
    vi.stubGlobal("fetch", fakeApi());
    const c = renderStock(OWNER());
    await settle();
    expect(statusText(c)).toBe("No products yet");
  });

  it("shows a product with a low variant as '1 low, 1 out', and opens its variants with aria-expanded", async () => {
    vi.stubGlobal("fetch", fakeApi({ list: () => page([shoe(1)]) }));
    const c = renderStock(OWNER());
    await settle();
    expect(c.textContent).toContain("1 low, 1 out");
    expect(button(c, "Running shoe").getAttribute("aria-expanded")).toBe("false");
    button(c, "Running shoe").click();
    await settle();
    expect(button(c, "Running shoe").getAttribute("aria-expanded")).toBe("true");
    expect(c.textContent).toContain("6 / Black");
    expect(c.textContent).toContain("6 / White");
    button(c, "Running shoe").click();
    await settle();
    expect(button(c, "Running shoe").getAttribute("aria-expanded")).toBe("false");
    expect(c.textContent).not.toContain("6 / Black");
  });

  it("shows the letter in the shop's colours when a product has no photo, and the photo when it has one", async () => {
    vi.stubGlobal("fetch", fakeApi({ list: () => page([plain(1, { name: "Copper wire" }), plain(2, { name: "Pipe", photoVersion: "4" })]) }));
    const c = renderStock(OWNER());
    await settle();
    const img = c.querySelector("img");
    expect(img?.getAttribute("src")).toBe(`/api/products/${uid(2)}/photo?v=4`);
    expect(c.textContent).toContain("C");
  });
});

describe("Stock screen: permissions and the branch", () => {
  it("shows the actions button only with a permission that opens something, Details included", async () => {
    vi.stubGlobal("fetch", fakeApi({ list: () => page([plain(1)]) }));
    const c = renderStock(staff(["stock.view"]));
    await settle();
    expect(hasButton(c, "Actions for Product 1")).toBe(true);
    expect(hasButton(c, "Stock in")).toBe(false);
    unmountAll();
    const none = renderStock(staff([]));
    await settle();
    expect(hasButton(none, "Actions for Product 1")).toBe(false);
    unmountAll();
    const again = renderStock(staff(["stock.view", "stock.in"]));
    await settle();
    expect(hasButton(again, "Actions for Product 1")).toBe(true);
    expect(hasButton(again, "Add product")).toBe(false);
    expect(hasButton(again, "Import")).toBe(false);
  });

  it("hides the stock actions of a closed branch from staff in the menu, but not from the Owner", async () => {
    const closedBranch = [{ id: B1, name: "Main", code: "MN", isOpen: false }];
    vi.stubGlobal("fetch", fakeApi({ list: () => page([plain(1)]) }));
    const c = renderStock(staff(["stock.view", "stock.in", "stock.out"], closedBranch));
    await settle();
    await openActions(c, "Product 1");
    expect(hasButton(dialog(c), "Details")).toBe(true);
    expect(hasButton(dialog(c), "Stock in")).toBe(false);
    expect(hasButton(dialog(c), "Stock out")).toBe(false);
    unmountAll();
    const owner = renderStock(OWNER());
    await settle();
    await openActions(owner, "Product 1");
    expect(hasButton(dialog(owner), "Stock in")).toBe(true);
  });

  it("Stock in from a product's menu opens the form for that product, without the product search", async () => {
    vi.stubGlobal("fetch", fakeApi({ list: () => page([plain(1)]), extra: { [`GET /api/products/${uid(1)}`]: () => json(200, shoeDetail({ id: uid(1) })) } }));
    const c = renderStock(OWNER());
    await settle();
    await openActions(c, "Product 1");
    act(() => button(dialog(c), "Stock in").click());
    await settle();
    expect(c.querySelector("#stock-variant, #stock-qty")).not.toBeNull();
    expect(hasButton(c, "Change product")).toBe(false);
    expect(c.textContent).not.toContain("Product or barcode");
  });

  it("a scan made while a line from a row is saving ends up in the stock search, searched", async () => {
    let release!: (r: Response) => void;
    const searched: string[] = [];
    vi.stubGlobal(
      "fetch",
      fakeApi({
        list: (params) => {
          searched.push(params.get("search") ?? "");
          return page([plain(1)]);
        },
        extra: {
          [`GET /api/products/${uid(1)}`]: () => json(200, screwDetail({ id: uid(1) })),
          "GET /api/lists": () => json(200, STOCK_LISTS),
          "POST /api/stock/in": () => new Promise<Response>((r) => (release = r)),
        },
      }),
    );
    const c = renderStock(OWNER());
    await settle();
    await openActions(c, "Product 1");
    act(() => button(dialog(c), "Stock in").click());
    await settle();
    scan("2");
    key("Enter");
    scan("NEXT-1");
    expect(searched).not.toContain("NEXT-1");
    await act(async () => release(json(200, { variantId: V.screw, stock: { packs: "4", loose: "40" }, status: "ok" })));
    await settle();
    expect(dialog(c)).toBeNull();
    expect(searchBox(c).value).toBe("NEXT-1");
    expect(searched).toContain("NEXT-1");
    expect(document.activeElement).toBe(searchBox(c));
    expect(searchBox(c).selectionEnd! - searchBox(c).selectionStart!).toBe("NEXT-1".length);
  });

  it("opens the actions menu for someone whose only stock permission is stock in", async () => {
    vi.stubGlobal("fetch", fakeApi({ list: () => page([plain(1)]) }));
    const c = renderStock(staff(["stock.in"]));
    await settle();
    expect(hasButton(c, "Actions for Product 1")).toBe(true);
  });

  it("never truncates the stock value, so it wraps instead", async () => {
    vi.stubGlobal("fetch", fakeApi());
    const c = renderStock(OWNER());
    await settle();
    const value = [...c.querySelectorAll("p")].find((p) => p.textContent === "₹8,40,200");
    expect(value).toBeDefined();
    expect(value!.className).not.toMatch(/truncate|overflow-hidden/);
  });

  it("gives the Owner every action in the menu", async () => {
    vi.stubGlobal("fetch", fakeApi({ list: () => page([plain(1)]) }));
    const c = renderStock(OWNER());
    await settle();
    for (const text of ["Add product", "Import", "Stock in", "Stock out"]) expect(hasButton(c, text)).toBe(true);
    await openActions(c, "Product 1");
    for (const text of ["Edit", "Details", "Stock in", "Stock out", "Delete"]) expect(hasButton(dialog(c), text)).toBe(true);
  });

  it("opens the import dialog from the Import button", async () => {
    vi.stubGlobal("fetch", fakeApi());
    const c = renderStock(OWNER());
    await settle();
    button(c, "Import").click();
    await settle();
    expect(dialog(c).textContent).toContain("Import products");
    expect(button(c, "Download the template")).toBeTruthy();
  });

  it("offers Edit only with items.edit, and Stock in or out only with their own permissions", async () => {
    vi.stubGlobal("fetch", fakeApi({ list: () => page([plain(1)]) }));
    const c = renderStock(staff(["stock.view", "items.edit", "stock.in"]));
    await settle();
    await openActions(c, "Product 1");
    expect(hasButton(dialog(c), "Edit")).toBe(true);
    expect(hasButton(dialog(c), "Details")).toBe(true);
    expect(hasButton(dialog(c), "Stock in")).toBe(true);
    expect(hasButton(dialog(c), "Stock out")).toBe(false);
    expect(hasButton(dialog(c), "Delete")).toBe(false);
  });

  it("offers Details to someone with only stock.view, not History as a separate activity entry", async () => {
    vi.stubGlobal("fetch", fakeApi({ list: () => page([plain(1)]) }));
    const c = renderStock(staff(["stock.view"]));
    await settle();
    await openActions(c, "Product 1");
    expect(hasButton(dialog(c), "Details")).toBe(true);
    expect(hasButton(dialog(c), "Edit")).toBe(false);
    expect(hasButton(dialog(c), "Stock in")).toBe(false);
  });

  it("returns focus to the actions button when the menu closes", async () => {
    vi.stubGlobal("fetch", fakeApi({ list: () => page([plain(1)]) }));
    const c = renderStock(OWNER());
    await settle();
    const opener = button(c, "Actions for Product 1");
    opener.focus();
    opener.click();
    await settle();
    expect(dialog(c)).not.toBeNull();
    act(() => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    await settle();
    expect(document.activeElement).toBe(opener);
  });

  it("on a closed branch, hides stock buttons from staff with a note, but keeps catalogue changes", async () => {
    vi.stubGlobal("fetch", fakeApi({ list: () => page([plain(1)]) }));
    const c = renderStock(staff(["stock.view", "stock.in", "stock.out", "items.edit"], [{ id: B2, name: "Annex", code: "AN", isOpen: false }]));
    await settle();
    expect(c.textContent).toContain("This branch is closed. Its stock can't be changed.");
    expect(hasButton(c, "Stock in")).toBe(false);
    expect(hasButton(c, "Stock out")).toBe(false);
    await openActions(c, "Product 1");
    expect(hasButton(dialog(c), "Edit")).toBe(true);
  });

  it("on a closed branch, still gives the Owner the stock buttons, with no note", async () => {
    vi.stubGlobal("fetch", fakeApi({ list: () => page([plain(1)]) }));
    const c = renderStock(makeMe({ role: "Owner", branches: [{ id: B2, name: "Annex", code: "AN", isOpen: false }] }));
    await settle();
    expect(hasButton(c, "Stock in")).toBe(true);
    expect(c.textContent).not.toContain("This branch is closed");
  });
});

describe("Stock screen: delete", () => {
  it("shows the API's reason when a product with stock cannot be deleted, and keeps the dialog open", async () => {
    vi.stubGlobal(
      "fetch",
      fakeApi({
        list: () => page([plain(1)]),
        extra: { [`DELETE /api/products/${uid(1)}`]: () => apiError(409, "HAS_STOCK", "This still has stock in one or more branches. Take it out with Stock out first.") },
      }),
    );
    const c = renderStock(OWNER());
    await settle();
    await openActions(c, "Product 1");
    button(dialog(c), "Delete").click();
    await settle();
    button(dialog(c), "Delete").click();
    await settle();
    expect(dialog(c).textContent).toContain("This still has stock in one or more branches.");
  });

  it("does not show an old delete error in the next dialog", async () => {
    vi.stubGlobal(
      "fetch",
      fakeApi({
        list: () => page([plain(1), plain(2)]),
        extra: { [`DELETE /api/products/${uid(1)}`]: () => apiError(409, "HAS_STOCK", "This still has stock in one or more branches.") },
      }),
    );
    const c = renderStock(OWNER());
    await settle();
    await openActions(c, "Product 1");
    button(dialog(c), "Delete").click();
    await settle();
    button(dialog(c), "Delete").click();
    await settle();
    button(dialog(c), "Cancel").click();
    await settle();
    await openActions(c, "Product 2");
    button(dialog(c), "Delete").click();
    await settle();
    expect(dialog(c).querySelector('[role="alert"]')).toBeNull();
  });

  it("deletes after confirming, reloads the list, and puts focus back in the search box", async () => {
    let deleted = false;
    const fetchMock = fakeApi({
      list: () => page(deleted ? [] : [plain(1)]),
      extra: {
        [`DELETE /api/products/${uid(1)}`]: () => {
          deleted = true;
          return new Response(null, { status: 204 });
        },
      },
    });
    vi.stubGlobal("fetch", fetchMock);
    const c = renderStock(OWNER());
    await settle();
    await openActions(c, "Product 1");
    button(dialog(c), "Delete").click();
    await settle();
    button(dialog(c), "Delete").click();
    await settle();
    expect(callsTo(fetchMock, `/api/products/${uid(1)}`).map((x) => x.init.method)).toEqual(["DELETE"]);
    expect(callsTo(fetchMock, "/api/products").length).toBe(2);
    expect(c.querySelector('[role="dialog"]')).toBeNull();
    expect(document.activeElement).toBe(searchBox(c));
  });

  it("says someone else already deleted it, closes the dialog and reloads when the API says NOT_FOUND", async () => {
    const fetchMock = fakeApi({
      list: () => page([plain(1)]),
      extra: { [`DELETE /api/products/${uid(1)}`]: () => apiError(404, "NOT_FOUND", "We couldn't find that. It may have been removed.") },
    });
    vi.stubGlobal("fetch", fetchMock);
    const c = renderStock(OWNER());
    await settle();
    await openActions(c, "Product 1");
    button(dialog(c), "Delete").click();
    await settle();
    button(dialog(c), "Delete").click();
    await settle();
    expect(c.querySelector('[role="dialog"]')).toBeNull();
    expect(callsTo(fetchMock, "/api/products").length).toBe(2);
  });
});

describe("Stock screen: round 3", () => {
  const fineWith = (fine: boolean) =>
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: fine && query === "(pointer: fine)", media: query, addEventListener: () => {}, removeEventListener: () => {} }));

  it("selects the box text on every Enter, even when the scan misses, and the next scan opens its product", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    vi.stubGlobal(
      "fetch",
      fakeApi({
        list: (params) => {
          const s = params.get("search");
          if (s === "8901234") return page([shoe(7, { matchedBarcode: true })]);
          if (s === "0000") return page([]);
          return page([plain(1)]);
        },
      }),
    );
    const c = renderStock(OWNER());
    await settleFake();
    const input = searchBox(c);
    typeInto(input, "0000");
    pressEnter(input);
    await settleFake();
    expect(input.selectionStart).toBe(0);
    expect(input.selectionEnd).toBe(4);
    typeInto(input, "8901234");
    pressEnter(input);
    await settleFake();
    expect(c.querySelector('li[data-found="true"]')?.id).toBe(`product-${uid(7)}`);
    expect(input.value).toBe("8901234");
    expect(input.selectionEnd).toBe(7);
  });

  it("keeps the second scan's text and selection when the first answer arrives late", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    let releaseFirst: (value: Response) => void = () => {};
    const first = new Promise<Response>((resolve) => {
      releaseFirst = resolve;
    });
    vi.stubGlobal(
      "fetch",
      fakeApi({
        list: (params) => (params.get("search") === "8901234" ? first : params.get("search") === "8905555" ? page([shoe(8, { matchedBarcode: true })]) : page([plain(1)])),
      }),
    );
    const c = renderStock(OWNER());
    await settleFake();
    const input = searchBox(c);
    typeInto(input, "8901234");
    pressEnter(input);
    typeInto(input, "8905555");
    pressEnter(input);
    await settleFake();
    expect(c.querySelector('li[data-found="true"]')?.id).toBe(`product-${uid(8)}`);
    await act(async () => {
      releaseFirst(page([shoe(7, { matchedBarcode: true })]));
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(input.value).toBe("8905555");
    expect(input.selectionEnd).toBe(7);
    expect(c.querySelector('li[data-found="true"]')?.id).toBe(`product-${uid(8)}`);
  });

  it("does not let an answer that lands in the middle of the next code change the box", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    let release: (value: Response) => void = () => {};
    const slow = new Promise<Response>((resolve) => {
      release = resolve;
    });
    vi.stubGlobal("fetch", fakeApi({ list: (params) => (params.get("search") === "8901234" ? slow : page([plain(1)])) }));
    const c = renderStock(OWNER());
    await settleFake();
    const input = searchBox(c);
    typeInto(input, "8901234");
    pressEnter(input);
    typeInto(input, "89");
    await act(async () => {
      release(page([shoe(7, { matchedBarcode: true })]));
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(input.value).toBe("89");
    expect(input.selectionStart).toBe(input.selectionEnd);
  });

  it("keeps the category filter and opens the match when a scan is made with a category set", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const fetchMock = fakeApi({
      list: (params) => (params.get("categoryId") === CAT_MEN && params.get("search") === "8901234" ? page([shoe(7, { matchedBarcode: true })]) : page([plain(1)])),
    });
    vi.stubGlobal("fetch", fetchMock);
    const c = renderStock(OWNER());
    await settleFake();
    choose(c.querySelector("#stock-category") as HTMLSelectElement, CAT_MEN);
    await settleFake();
    const input = searchBox(c);
    typeInto(input, "8901234");
    pressEnter(input);
    await settleFake();
    expect(callsTo(fetchMock, "/api/products").at(-1)!.url).toContain(`categoryId=${CAT_MEN}`);
    expect(c.querySelector('li[data-found="true"]')?.id).toBe(`product-${uid(7)}`);
  });

  it("announces a result once when the answer lands, not on every letter typed", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    vi.stubGlobal("fetch", fakeApi({ list: (params) => (params.get("search") ? page([plain(1), plain(2)]) : page([plain(1)])) }));
    const c = renderStock(OWNER());
    await settleFake();
    expect(liveText(c)).toBe("1 product");
    const input = searchBox(c);
    typeInto(input, "r");
    await advance(100);
    typeInto(input, "ru");
    await advance(100);
    typeInto(input, "run");
    expect(liveText(c)).toBe("1 product");
    expect(statusText(c)).toBe("1 product");
    await advance(250);
    await settleFake();
    expect(liveText(c)).toBe("2 products");
  });

  it("announces the product again when the same code is scanned again", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    vi.stubGlobal("fetch", fakeApi({ list: (params) => (params.get("search") === "8901234" ? page([shoe(7, { matchedBarcode: true })]) : page([plain(1)])) }));
    const c = renderStock(OWNER());
    await settleFake();
    const input = searchBox(c);
    typeInto(input, "8901234");
    pressEnter(input);
    await settleFake();
    expect(liveText(c)).toBe("Found Running shoe");
    pressEnter(input);
    expect(liveText(c)).toBe("");
    await settleFake();
    expect(liveText(c)).toBe("Found Running shoe");
  });

  it("puts focus in the search box on a fine pointer when the page opens", async () => {
    fineWith(true);
    vi.stubGlobal("fetch", fakeApi());
    const c = renderStock(OWNER());
    await settle();
    expect(document.activeElement).toBe(searchBox(c));
  });

  it("does not move focus to the search box on a touch screen", async () => {
    fineWith(false);
    vi.stubGlobal("fetch", fakeApi());
    const c = renderStock(OWNER());
    await settle();
    expect(document.activeElement).not.toBe(searchBox(c));
  });

  it("does not take focus from something already focused", async () => {
    fineWith(true);
    vi.stubGlobal("fetch", fakeApi());
    const other = document.createElement("button");
    document.body.appendChild(other);
    other.focus();
    const c = renderStock(OWNER());
    await settle();
    expect(document.activeElement).toBe(other);
    other.remove();
    expect(c).toBeDefined();
  });

  it("after a delete, focuses the next row's actions button, without scrolling", async () => {
    let deleted = false;
    vi.stubGlobal(
      "fetch",
      fakeApi({
        list: () => page(deleted ? [plain(2), plain(3)] : [plain(1), plain(2), plain(3)]),
        extra: {
          [`DELETE /api/products/${uid(1)}`]: () => {
            deleted = true;
            return new Response(null, { status: 204 });
          },
        },
      }),
    );
    const c = renderStock(OWNER());
    await settle();
    await openActions(c, "Product 1");
    const focusSpy = vi.spyOn(HTMLElement.prototype, "focus");
    button(dialog(c), "Delete").click();
    await settle();
    button(dialog(c), "Delete").click();
    await settle();
    expect(document.activeElement).toBe(button(c, "Actions for Product 2"));
    expect(focusSpy).toHaveBeenCalledWith({ preventScroll: true });
    focusSpy.mockRestore();
  });

  it("an answer that lands after the user moved on does not move focus", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    let release: (value: Response) => void = () => {};
    const slow = new Promise<Response>((resolve) => {
      release = resolve;
    });
    vi.stubGlobal("fetch", fakeApi({ list: (params) => (params.get("search") === "8901234" ? slow : page([plain(1)])) }));
    const c = renderStock(OWNER());
    await settleFake();
    const input = searchBox(c);
    input.focus();
    typeInto(input, "8901234");
    pressEnter(input);
    const category = c.querySelector("#stock-category") as HTMLSelectElement;
    category.focus();
    await act(async () => {
      release(page([shoe(7, { matchedBarcode: true })]));
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(c.querySelector('li[data-found="true"]')?.id).toBe(`product-${uid(7)}`);
    expect(document.activeElement).toBe(category);
  });

  it("after deleting the last row, focuses the previous row's actions button", async () => {
    let deleted = false;
    vi.stubGlobal(
      "fetch",
      fakeApi({
        list: () => page(deleted ? [plain(1)] : [plain(1), plain(2)]),
        extra: {
          [`DELETE /api/products/${uid(2)}`]: () => {
            deleted = true;
            return new Response(null, { status: 204 });
          },
        },
      }),
    );
    const c = renderStock(OWNER());
    await settle();
    await openActions(c, "Product 2");
    button(dialog(c), "Delete").click();
    await settle();
    button(dialog(c), "Delete").click();
    await settle();
    expect(document.activeElement).toBe(button(c, "Actions for Product 1"));
  });

  it("after deleting the only row, focuses the search box", async () => {
    let deleted = false;
    vi.stubGlobal(
      "fetch",
      fakeApi({
        list: () => page(deleted ? [] : [plain(1)]),
        extra: {
          [`DELETE /api/products/${uid(1)}`]: () => {
            deleted = true;
            return new Response(null, { status: 204 });
          },
        },
      }),
    );
    const c = renderStock(OWNER());
    await settle();
    await openActions(c, "Product 1");
    button(dialog(c), "Delete").click();
    await settle();
    button(dialog(c), "Delete").click();
    await settle();
    expect(document.activeElement).toBe(searchBox(c));
  });

  it("when Show more loads the last page, focuses the first new row's actions button", async () => {
    vi.stubGlobal(
      "fetch",
      fakeApi({
        list: (params) => {
          const offset = Number(params.get("offset"));
          return offset === 0 ? page(Array.from({ length: 50 }, (_, i) => plain(i + 1)), 51) : page([plain(51)], 51);
        },
      }),
    );
    const c = renderStock(OWNER());
    await settle();
    button(c, "Show more").click();
    await settle();
    expect(hasButton(c, "Show more")).toBe(false);
    expect(document.activeElement).toBe(button(c, "Actions for Product 51"));
  });

  it("hides Show more and keeps the old rows dimmed, uncounted, when the new filter fails", async () => {
    vi.stubGlobal(
      "fetch",
      fakeApi({
        list: (params) => (params.get("status") === "low" ? apiError(500, "INTERNAL", "Something went wrong. Please try again.") : page(Array.from({ length: 50 }, (_, i) => plain(i + 1)), 60)),
      }),
    );
    const c = renderStock(OWNER());
    await settle();
    expect(hasButton(c, "Show more")).toBe(true);
    tile(c, "Low or out")!.click();
    await settle();
    expect(hasButton(c, "Show more")).toBe(false);
    expect(statusText(c)).toBe("Products could not be loaded");
    expect(rows(c).length).toBe(50);
    const dimmed = [...c.querySelectorAll("[aria-busy]")];
    expect(dimmed.length).toBeGreaterThanOrEqual(2);
    expect(dimmed.every((el) => el.className.includes("opacity-60"))).toBe(true);
  });

  it("keeps the newer error when an older failure arrives after it", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    let failOlder: (value: Response) => void = () => {};
    let failNewer: (value: Response) => void = () => {};
    const older = new Promise<Response>((resolve) => {
      failOlder = resolve;
    });
    const newer = new Promise<Response>((resolve) => {
      failNewer = resolve;
    });
    vi.stubGlobal("fetch", fakeApi({ list: (params) => (params.get("search") === "a" ? older : params.get("search") === "ab" ? newer : page([plain(1)])) }));
    const c = renderStock(OWNER());
    await settleFake();
    typeInto(searchBox(c), "a");
    await advance(250);
    typeInto(searchBox(c), "ab");
    await advance(250);
    await act(async () => {
      failNewer(apiError(500, "INTERNAL", "Something went wrong. Please try again."));
      await vi.advanceTimersByTimeAsync(0);
    });
    await act(async () => {
      failOlder(apiError(404, "NOT_FOUND", "We couldn't find that. It may have been removed."));
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(c.querySelector('[role="alert"]')?.textContent).toBe("Something went wrong. Please try again.");
    expect(statusText(c)).toBe("Products could not be loaded");
  });

  it("reads one page when a reload has loaded two and the search changes after it", async () => {
    let deleted = false;
    const fetchMock = fakeApi({
      list: (params) => {
        const offset = Number(params.get("offset"));
        return page(Array.from({ length: 50 }, (_, i) => plain(offset + i + 1)), 120);
      },
      extra: {
        [`DELETE /api/products/${uid(1)}`]: () => {
          deleted = true;
          return new Response(null, { status: 204 });
        },
      },
    });
    vi.stubGlobal("fetch", fetchMock);
    const c = renderStock(OWNER());
    await settle();
    button(c, "Show more").click();
    await settle();
    await openActions(c, "Product 1");
    button(dialog(c), "Delete").click();
    await settle();
    button(dialog(c), "Delete").click();
    await settle();
    expect(deleted).toBe(true);
    const before = callsTo(fetchMock, "/api/products").length;
    typeInto(searchBox(c), "zz");
    pressEnter(searchBox(c));
    await settle();
    const fresh = callsTo(fetchMock, "/api/products").slice(before);
    expect(fresh.map((x) => new URL(x.url, "http://localhost").searchParams.get("offset"))).toEqual(["0"]);
  });

  it("does not show the old branch's categories under the new branch while it loads", async () => {
    act(() => useBranch.getState().setActive(OWNER().shop.id, B1));
    let releaseNew: (value: Response) => void = () => {};
    const newLists = new Promise<Response>((resolve) => {
      releaseNew = resolve;
    });
    vi.stubGlobal(
      "fetch",
      fakeApi({
        list: () => page([plain(1)]),
        extra: {
          "GET /api/lists": () => (useBranch.getState().activeBranchId === B2 ? newLists : json(200, LISTS)),
        },
      }),
    );
    const c = renderStock(OWNER());
    await settle();
    expect([...(c.querySelector("#stock-category") as HTMLSelectElement).options].map((o) => o.textContent)).toContain("Men");
    act(() => useBranch.getState().setActive(OWNER().shop.id, B2));
    await settle();
    expect([...(c.querySelector("#stock-category") as HTMLSelectElement).options].map((o) => o.textContent)).toEqual(["All categories"]);
    await act(async () => {
      releaseNew(json(200, { categories: [{ id: uid(9, 800_000), name: "Hardware", productCount: 1 }], units: [], reasons: [] }));
    });
    await settle();
    expect([...(c.querySelector("#stock-category") as HTMLSelectElement).options].map((o) => o.textContent)).toEqual(["All categories", "Hardware"]);
  });
});

describe("Stock screen: ruling S44 and round 4", () => {
  const keyOn = (target: EventTarget, init: KeyboardEventInit) => target.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, ...init }));
  const fromBody = () => {
    (document.activeElement as HTMLElement | null)?.blur();
    expect(document.activeElement === null || document.activeElement === document.body).toBe(true);
  };
  const selectedAll = (input: HTMLInputElement) => input.selectionStart === 0 && input.selectionEnd === input.value.length;

  it("a printable key from the body puts focus in the search box with its text selected", async () => {
    vi.stubGlobal("fetch", fakeApi({ list: () => page([plain(1)]) }));
    const c = renderStock(OWNER());
    await settle();
    const input = searchBox(c);
    input.value = "abc";
    fromBody();
    keyOn(document.body, { key: "8" });
    expect(document.activeElement).toBe(input);
    expect(selectedAll(input)).toBe(true);
  });

  it("Space from the body keeps its normal meaning and does not move focus", async () => {
    vi.stubGlobal("fetch", fakeApi({ list: () => page([plain(1)]) }));
    const c = renderStock(OWNER());
    await settle();
    fromBody();
    keyOn(document.body, { key: " " });
    expect(document.activeElement).toBe(document.body);
    expect(c).toBeDefined();
  });

  it("a key with Ctrl or Meta does not move focus", async () => {
    vi.stubGlobal("fetch", fakeApi({ list: () => page([plain(1)]) }));
    renderStock(OWNER());
    await settle();
    fromBody();
    keyOn(document.body, { key: "s", ctrlKey: true });
    expect(document.activeElement).toBe(document.body);
    keyOn(document.body, { key: "s", metaKey: true });
    expect(document.activeElement).toBe(document.body);
  });

  it("nothing is taken while a dialog is open", async () => {
    vi.stubGlobal("fetch", fakeApi({ list: () => page([plain(1)]) }));
    const c = renderStock(OWNER());
    await settle();
    await openActions(c, "Product 1");
    expect(dialog(c)).not.toBeNull();
    keyOn(document.body, { key: "8" });
    expect(document.activeElement).not.toBe(searchBox(c));
  });

  it("a key typed into a focused select is left to the select", async () => {
    vi.stubGlobal("fetch", fakeApi({ list: () => page([plain(1)]) }));
    const c = renderStock(OWNER());
    await settle();
    const select = c.querySelector("#stock-sort") as HTMLSelectElement;
    select.focus();
    keyOn(select, { key: "8" });
    expect(document.activeElement).toBe(select);
  });

  it("two scans in a row from the body each take focus, with the box text selected", async () => {
    vi.stubGlobal("fetch", fakeApi({ list: (params) => (params.get("search") === "8901234" ? page([shoe(7, { matchedBarcode: true })]) : page([plain(1)])) }));
    const c = renderStock(OWNER());
    await settle();
    const input = searchBox(c);
    typeInto(input, "8901234");
    fromBody();
    keyOn(document.body, { key: "8" });
    expect(document.activeElement).toBe(input);
    expect(selectedAll(input)).toBe(true);
    pressEnter(input);
    await settle();
    expect(c.querySelector('li[data-found="true"]')?.id).toBe(`product-${uid(7)}`);
    fromBody();
    typeInto(input, "8901234");
    keyOn(document.body, { key: "8" });
    expect(document.activeElement).toBe(input);
    expect(selectedAll(input)).toBe(true);
  });

  it("a scan after the actions dialog closes takes focus back", async () => {
    vi.stubGlobal("fetch", fakeApi({ list: () => page([plain(1)]) }));
    const c = renderStock(OWNER());
    await settle();
    const opener = button(c, "Actions for Product 1");
    opener.focus();
    opener.click();
    await settle();
    act(() => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    await settle();
    expect(dialog(c)).toBeNull();
    expect(document.activeElement).toBe(opener);
    fromBody();
    keyOn(document.body, { key: "8" });
    expect(document.activeElement).toBe(searchBox(c));
  });

  it("removes its key listener when the screen closes", async () => {
    vi.stubGlobal("fetch", fakeApi({ list: () => page([plain(1)]) }));
    const spy = vi.spyOn(document, "removeEventListener");
    renderStock(OWNER());
    await settle();
    unmountAll();
    expect(spy).toHaveBeenCalledWith("keydown", expect.any(Function));
    spy.mockRestore();
  });

  it("after a delete, does not move focus if the person has gone somewhere else meanwhile", async () => {
    let deleted = false;
    let release: (value: Response) => void = () => {};
    const later = new Promise<Response>((resolve) => {
      release = resolve;
    });
    vi.stubGlobal(
      "fetch",
      fakeApi({
        list: () => (deleted ? later : page([plain(1), plain(2)])),
        extra: {
          [`DELETE /api/products/${uid(1)}`]: () => {
            deleted = true;
            return new Response(null, { status: 204 });
          },
        },
      }),
    );
    const c = renderStock(OWNER());
    await settle();
    await openActions(c, "Product 1");
    button(dialog(c), "Delete").click();
    await settle();
    button(dialog(c), "Delete").click();
    await settle();
    const category = c.querySelector("#stock-category") as HTMLSelectElement;
    category.focus();
    await act(async () => {
      release(page([plain(2)]));
    });
    await settle();
    expect(document.activeElement).toBe(category);
  });

  it("after deleting the only row, focuses the search box with its text selected", async () => {
    let deleted = false;
    vi.stubGlobal(
      "fetch",
      fakeApi({
        list: () => page(deleted ? [] : [plain(1)]),
        extra: {
          [`DELETE /api/products/${uid(1)}`]: () => {
            deleted = true;
            return new Response(null, { status: 204 });
          },
        },
      }),
    );
    const c = renderStock(OWNER());
    await settle();
    const input = searchBox(c);
    typeInto(input, "Product");
    pressEnter(input);
    await settle();
    await openActions(c, "Product 1");
    input.setSelectionRange(7, 7);
    button(dialog(c), "Delete").click();
    await settle();
    button(dialog(c), "Delete").click();
    await settle();
    expect(document.activeElement).toBe(input);
    expect(selectedAll(input)).toBe(true);
    expect(input.value).toBe("Product");
  });

  it("Try again after a failed filter keeps the pages on screen", async () => {
    let failing = true;
    const fetchMock = fakeApi({
      list: (params) => {
        if (params.get("status") === "low") {
          if (failing) return apiError(500, "INTERNAL", "Something went wrong. Please try again.");
          return page(Array.from({ length: 50 }, (_, i) => plain(Number(params.get("offset")) + i + 1)), 120);
        }
        return page(Array.from({ length: 50 }, (_, i) => plain(Number(params.get("offset")) + i + 1)), 120);
      },
    });
    vi.stubGlobal("fetch", fetchMock);
    const c = renderStock(OWNER());
    await settle();
    button(c, "Show more").click();
    await settle();
    expect(rows(c).length).toBe(100);
    tile(c, "Low or out")!.click();
    await settle();
    failing = false;
    const before = callsTo(fetchMock, "/api/products").length;
    button(c, "Try again").click();
    await settle();
    const fresh = callsTo(fetchMock, "/api/products").slice(before);
    expect(fresh.map((x) => new URL(x.url, "http://localhost").searchParams.get("offset")).sort()).toEqual(["0", "50"]);
    expect(rows(c).length).toBe(100);
  });

  it("Show more announces the new count", async () => {
    vi.stubGlobal("fetch", fakeApi({ list: (params) => (Number(params.get("offset")) > 0 ? page(Array.from({ length: 50 }, (_, i) => plain(51 + i)), 120) : page(Array.from({ length: 50 }, (_, i) => plain(i + 1)), 120)) }));
    const c = renderStock(OWNER());
    await settle();
    expect(liveText(c)).toBe("Showing 50 of 120 products");
    button(c, "Show more").click();
    await settle();
    expect(liveText(c)).toBe("Showing 100 of 120 products");
  });
});

describe("Stock screen: focus after a dialog opened from the actions menu", () => {
  it("Cancel in a Stock in dialog opened from the menu returns focus to that row's actions button", async () => {
    vi.stubGlobal("fetch", fakeApi({ list: () => page([plain(1)]), extra: { [`GET /api/products/${uid(1)}`]: () => json(200, shoeDetail({ id: uid(1) })) } }));
    const c = renderStock(OWNER());
    await settle();
    await openActions(c, "Product 1");
    act(() => button(dialog(c), "Stock in").click());
    await settle();
    act(() => button(dialog(c), "Cancel").click());
    await settle();
    expect(document.activeElement).toBe(button(c, "Actions for Product 1"));
  });
});

describe("Stock screen: the new look", () => {
  it("shows two letters in the category's tone for a product without a photo", async () => {
    vi.stubGlobal("fetch", fakeApi({ list: () => page([plain(1, { name: "Copper wire" }), plain(2, { categoryName: null })]) }));
    const c = renderStock(OWNER());
    await settle();
    expect(rows(c)[0].querySelector(".tone-0")?.textContent).toBe("Co");
    expect(rows(c)[1].querySelector(".tone-none")?.textContent).toBe("Pr");
  });

  it("names All and Low or out with their counts, and All clears the choice", async () => {
    const fetchMock = fakeApi({ list: () => page([plain(1)]) });
    vi.stubGlobal("fetch", fetchMock);
    const c = renderStock(OWNER());
    await settle();
    expect(tile(c, "All")!.textContent).toBe("All 2");
    expect(tile(c, "Low or out")!.textContent).toBe("Low or out 1");
    expect(tile(c, "All")!.getAttribute("aria-pressed")).toBe("true");
    tile(c, "Low or out")!.click();
    await settle();
    expect(tile(c, "All")!.getAttribute("aria-pressed")).toBe("false");
    tile(c, "All")!.click();
    await settle();
    expect(callsTo(fetchMock, "/api/products").at(-1)!.url).not.toContain("status=");
  });

  it("opens a row's detail beside the list on a wide screen, and keeps the list usable", async () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} }));
    vi.stubGlobal(
      "fetch",
      fakeApi({
        list: () => page([plain(1)]),
        extra: {
          [`GET /api/products/${uid(1)}`]: () => json(200, shoeDetail({ countsStock: false })),
          [`GET /api/products/00000000-0000-4000-8000-000000000200/history`]: () => json(200, { items: [], next: null }),
        },
      }),
    );
    const c = renderStock(OWNER());
    await settle();
    await act(async () => rows(c)[0].click());
    await settle();
    expect(c.querySelector('[role="region"]')?.textContent).toContain("Stock isn't counted");
    expect(c.querySelector('[role="dialog"]')).toBeNull();
    expect(rows(c)).toHaveLength(1);
  });
});

describe("Stock screen: the detail beside the list", () => {
  const wide = () => vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} }));
  const detailUrl = `/api/products/${P.shoe}`;
  const one = shoeDetail({ optionNames: [], variants: [{ ...shoeDetail().variants[0], optionValues: [] }] });
  const api = (list: Handler = () => page([plain(1, { id: P.shoe })])) =>
    fakeApi({
      list,
      extra: {
        [`GET ${detailUrl}`]: () => json(200, one),
        [`GET ${detailUrl}/batches`]: () => json(200, { items: [] }),
        [`GET ${detailUrl}/history`]: () => json(200, { items: [], next: null }),
        [`DELETE ${detailUrl}`]: () => json(200, null),
        "POST /api/stock/in": () => json(200, { variantId: V.black6, stock: { packs: "9", loose: "0" }, status: "ok" }),
      },
    });
  const region = (c: ParentNode) => c.querySelector<HTMLElement>('[role="region"]');
  const heading = (c: ParentNode) => region(c)!.querySelector("h2");
  const open = async () => {
    wide();
    const fetchMock = api();
    vi.stubGlobal("fetch", fetchMock);
    const c = renderStock(OWNER());
    await settle();
    await act(async () => rows(c)[0].click());
    await settle();
    await settle();
    return { c, fetchMock };
  };

  it("reads batches and history again after a stock line saved from the list", async () => {
    const { c, fetchMock } = await open();
    const before = [callsTo(fetchMock, `${detailUrl}/batches`).length, callsTo(fetchMock, `${detailUrl}/history`).length];
    await act(async () => button(c, "Stock in Product 1").click());
    await settle();
    await settle();
    act(() => typeInto(field(dialog(c), "Quantity") as HTMLInputElement, "2"));
    await act(async () => button(dialog(c), "Save stock in").click());
    await settle();
    await settle();
    await settle();
    expect(callsTo(fetchMock, `${detailUrl}/batches`).length).toBeGreaterThan(before[0]);
    expect(callsTo(fetchMock, `${detailUrl}/history`).length).toBeGreaterThan(before[1]);
  });

  it("moves the focus to the heading when the open product is pressed again", async () => {
    const { c } = await open();
    searchBox(c).focus();
    await act(async () => rows(c)[0].click());
    expect(document.activeElement).toBe(heading(c));
    searchBox(c).focus();
    await openActions(c, "Product 1");
    await act(async () => button(dialog(c), "Details").click());
    await settle();
    expect(document.activeElement).toBe(heading(c));
  });

  it("focuses the search box when it closes and its row is gone", async () => {
    wide();
    vi.stubGlobal("fetch", api((params) => page(params.get("status") ? [] : [plain(1, { id: P.shoe })])));
    const c = renderStock(OWNER());
    await settle();
    await act(async () => rows(c)[0].click());
    await settle();
    await act(async () => tile(c, "Low or out")!.click());
    await settle();
    await act(async () => button(region(c)!, "Close").click());
    expect(region(c)).toBeNull();
    expect(document.activeElement).toBe(searchBox(c));
  });

  it("closes on a branch change and takes no focus", async () => {
    act(() => useBranch.getState().setActive(OWNER().shop.id, B1));
    const { c } = await open();
    (document.activeElement as HTMLElement).blur();
    await act(async () => useBranch.getState().setActive(OWNER().shop.id, B2));
    await settle();
    expect(region(c)).toBeNull();
    expect(document.activeElement).toBe(document.body);
  });

  it("closes when its product is deleted", async () => {
    const { c } = await open();
    await openActions(c, "Product 1");
    await act(async () => button(dialog(c), "Delete").click());
    await act(async () => button(dialog(c), "Delete").click());
    await settle();
    expect(region(c)).toBeNull();
  });
});

describe("Stock screen: what stands where", () => {
  const behind = (el: Element | null) => el!.closest("#stock-filters") !== null;

  it("keeps a warning with a count in view, and one at nothing behind Filters", async () => {
    vi.stubGlobal("fetch", fakeApi({ extra: { "GET /api/products/summary": () => json(200, { ...SUMMARY, expiring: 0, short: 2 }) } }));
    const c = renderStock(OWNER());
    await settle();
    expect(behind(tile(c, "Expiring"))).toBe(true);
    expect(behind(tile(c, "Sold without stock"))).toBe(false);
    await act(async () => tile(c, "Expiring")!.click());
    await settle();
    expect(behind(tile(c, "Expiring"))).toBe(false);
  });

  it("has one category box: behind Filters on a phone, in view from 640 px", async () => {
    vi.stubGlobal("fetch", fakeApi());
    const phone = renderStock(OWNER());
    await settle();
    expect(phone.querySelectorAll("#stock-category")).toHaveLength(1);
    expect(behind(phone.querySelector("#stock-category"))).toBe(true);
    unmountAll();
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: query === "(min-width: 640px)", addEventListener: () => {}, removeEventListener: () => {} }));
    const desk = renderStock(OWNER());
    await settle();
    expect(behind(desk.querySelector("#stock-category"))).toBe(false);
  });

  it("keeps every dialog outside the list's container", async () => {
    vi.stubGlobal("fetch", fakeApi({ list: () => page([plain(1)]) }));
    const c = renderStock(OWNER());
    await settle();
    expect(rows(c)[0].closest('[class*="@container"]')).not.toBeNull();
    await openActions(c, "Product 1");
    expect(dialog(c).closest('[class*="@container"]')).toBeNull();
  });
});

describe("Stock screen: the address opens a product", () => {
  const detailUrl = `/api/products/${P.shoe}`;
  const one = shoeDetail({ optionNames: [], variants: [{ ...shoeDetail().variants[0], optionValues: [] }] });
  const open = (routes: Record<string, () => Response | Promise<Response>> = {}) => {
    vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} }));
    const fetchMock = fakeApi({
      list: () => page([plain(1, { id: P.shoe })]),
      extra: { [`GET ${detailUrl}`]: () => json(200, one), [`GET ${detailUrl}/batches`]: () => json(200, { items: [] }), [`GET ${detailUrl}/history`]: () => json(200, { items: [], next: null }), ...routes },
    });
    vi.stubGlobal("fetch", fetchMock);
    mounted = mount(
      <SessionProvider me={OWNER()}>
        <Stock openId={P.shoe} />
      </SessionProvider>,
    );
    return { c: mounted.container, fetchMock };
  };

  it("opens that product beside the list", async () => {
    const { c, fetchMock } = open();
    await settle();
    await settle();
    expect(callsTo(fetchMock, detailUrl).length).toBe(1);
    expect(c.querySelector('[role="region"]')?.textContent).toContain(one.name);
  });

  it("takes the id out of the address when its detail closes", async () => {
    const { c } = open();
    await settle();
    await settle();
    await act(async () => button(c.querySelector<HTMLElement>('[role="region"]')!, "Close").click());
    expect(nav.replace).toHaveBeenCalledWith("/stock", { scroll: false });
  });

  it("says when the product is not found, and the list stays usable", async () => {
    const { c } = open({ [`GET ${detailUrl}`]: () => apiError(404, "NOT_FOUND", "That product is gone.") });
    await settle();
    await settle();
    expect(c.querySelector('[role="region"]')?.textContent).toContain("That product is gone.");
    expect(rows(c).length).toBe(1);
  });
});

describe("Stock: the address, a row tap and the branch", () => {
  const shoeUrl = `/api/products/${P.shoe}`;
  const screwUrl = `/api/products/${P.screw}`;
  const shoe = shoeDetail({ optionNames: [], variants: [{ ...shoeDetail().variants[0], optionValues: [] }] });
  const screw = screwDetail({ optionNames: [], variants: [{ ...screwDetail().variants[0], optionValues: [] }] });
  const mountAt = (openId: string | null, branch: string | null) => {
    vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} }));
    const fetchMock = fakeApi({
      list: () => page([plain(1, { id: P.shoe }), plain(2, { id: P.screw })]),
      extra: {
        [`GET ${shoeUrl}`]: () => json(200, shoe),
        [`GET ${shoeUrl}/batches`]: () => json(200, { items: [] }),
        [`GET ${shoeUrl}/history`]: () => json(200, { items: [], next: null }),
        [`GET ${screwUrl}`]: () => json(200, screw),
        [`GET ${screwUrl}/batches`]: () => json(200, { items: [] }),
        [`GET ${screwUrl}/history`]: () => json(200, { items: [], next: null }),
      },
    });
    vi.stubGlobal("fetch", fetchMock);
    useBranch.setState({ byShop: {}, activeBranchId: null });
    if (branch !== null) useBranch.getState().setActive(OWNER().shop.id, branch);
    const view = (id: string | null) => (
      <SessionProvider me={OWNER()}>
        <Stock openId={id} />
      </SessionProvider>
    );
    mounted = mount(view(openId));
    return { c: mounted.container, fetchMock, view };
  };
  const regionText = (c: ParentNode) => c.querySelector('[role="region"]')?.textContent ?? "";

  beforeEach(() => nav.replace.mockClear());

  it("opens the addressed product when the branch is chosen late, and keeps it open", async () => {
    const { c } = mountAt(P.shoe, null);
    await settle();
    act(() => useBranch.getState().setActive(OWNER().shop.id, B1));
    await settle();
    await settle();
    expect(regionText(c)).toContain(shoe.name);
  });

  it("opens the addressed product again when the same id is chosen after a row tap", async () => {
    const { c, fetchMock, view } = mountAt(P.shoe, B1);
    await settle();
    await settle();
    await act(async () => rows(c)[1].click());
    await settle();
    expect(nav.replace).toHaveBeenCalledWith("/stock", { scroll: false });
    expect(regionText(c)).toContain(screw.name);
    // The address is left: the row's product stays open, and the id can be chosen again.
    mounted!.rerender(view(null));
    await settle();
    mounted!.rerender(view(P.shoe));
    await settle();
    await settle();
    expect(regionText(c)).toContain(shoe.name);
    expect(callsTo(fetchMock, shoeUrl).length).toBe(2);
  });

  it("closes the product when the address loses its id by Back", async () => {
    const { c, view } = mountAt(P.shoe, B1);
    await settle();
    await settle();
    expect(regionText(c)).toContain(shoe.name);
    mounted!.rerender(view(null));
    await settle();
    expect(c.querySelector('[role="region"]')).toBeNull();
  });

  it("takes the id out of the address on a branch switch, and does not open the product again", async () => {
    const { c } = mountAt(P.shoe, B1);
    await settle();
    await settle();
    act(() => useBranch.getState().setActive(OWNER().shop.id, B2));
    await settle();
    await settle();
    expect(nav.replace).toHaveBeenCalledWith("/stock", { scroll: false });
    expect(c.querySelector('[role="region"]')).toBeNull();
  });
});
