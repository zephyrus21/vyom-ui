// @vitest-environment jsdom
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useBills } from "@/lib/held-bills.ts";
import { parseMoney } from "@/shared/decimal.ts";
import type { BillingProduct } from "@/shared/billing-schemas.ts";
import type { PermissionKey } from "@/shared/permissions.ts";
import { bp, vid } from "@/test/billing.ts";
import { apiError, branchRow, button, field, json, makeMe, typeInto } from "@/test/dom.tsx";
import type { Reply } from "@/test/products.tsx";
import { B1, B2, choice, down, held, key, keys, renderStock, scan, server, settle, switchBranch } from "@/test/stock.tsx";
import { Billing } from "./Billing.tsx";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }), usePathname: () => "/billing" }));

const SETTINGS = { usesOptions: true, usesExpiry: true, usesPacks: true, pricesIncludeGst: true, lowStockLevel: "5", expiringSoonDays: 7, sellWithoutStock: true, showTiles: true, roundBills: true, receiptFooter: "" };
const LISTS = {
  categories: [{ id: "99999999-9999-4999-8999-999999999999", name: "Fasteners", productCount: 1 }],
  units: [{ id: "u1", name: "box", allowsDecimals: false, productCount: 1 }, { id: "u2", name: "pcs", allowsDecimals: false, productCount: 1 }, { id: "u3", name: "kg", allowsDecimals: true, productCount: 1 }],
  reasons: [],
};
const screw = bp(1, { name: "Wood screw", unitName: "box", pieceUnitName: "pcs", packSize: "100" }, { price: "180.00", piecePrice: "2.00", packs: "2", barcode: "SCREW" });
const hinge = bp(2, { name: "Hinge" }, { price: "45.00", packs: "1", barcode: "HINGE" });
const shoe = bp(3, { name: "Shoe", optionNames: ["Size"] }, { price: "900.00", optionValues: ["6"] }, { price: "950.00", optionValues: ["7"] });
const repair = bp(4, { name: "Repair", countsStock: false, asksPrice: true }, { barcode: "FIX", packs: "0" });
const ALL = [screw, hinge, shoe, repair];
const BRANCHES = [branchRow({ id: B1, name: "Main", code: "MN" }), branchRow({ id: B2, name: "Annex", code: "AN" })];

const scanRoute: Reply = (_init, url) => {
  const code = url.searchParams.get("barcode");
  const product = ALL.find((p) => p.variants.some((v) => v.barcode === code));
  return product ? json(200, { product, variantId: product.variants.find((v) => v.barcode === code)!.id }) : apiError(404, "NOT_FOUND", "No product has this barcode.");
};

function routes(extra: Record<string, Reply> = {}, o: { settings?: Partial<typeof SETTINGS>; branches?: unknown } = {}): Record<string, Reply> {
  return {
    "GET /shop/settings": json(200, { ...SETTINGS, ...o.settings }),
    "GET /branches": json(200, o.branches ?? BRANCHES),
    "GET /lists": json(200, LISTS),
    "GET /billing/products": json(200, { total: ALL.length, items: ALL }),
    "GET /billing/scan": scanRoute,
    "POST /billing/lines": (init) => {
      const ids = (JSON.parse(String(init.body)) as { variantIds: string[] }).variantIds;
      return json(200, { items: ALL.filter((p) => p.variants.some((v) => ids.includes(v.id))) });
    },
    ...extra,
  };
}

let view: ReturnType<typeof renderStock> | undefined;
let beeps = 0;
class Audio {
  currentTime = 0;
  destination = {};
  createOscillator() {
    return { frequency: { value: 0 }, connect() {}, start: () => void beeps++, stop() {} };
  }
  close() {
    return Promise.resolve();
  }
}

beforeEach(() => {
  localStorage.clear();
  useBills.setState({ bills: {}, unsaved: false });
  beeps = 0;
  vi.stubGlobal("AudioContext", Audio);
});
afterEach(() => {
  view?.unmount();
  view = undefined;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function open(o: { extra?: Record<string, Reply>; settings?: Partial<typeof SETTINGS>; branches?: unknown; permissions?: PermissionKey[] } = {}) {
  const api = server(routes(o.extra, o));
  vi.stubGlobal("fetch", api.fetchMock);
  const me = o.permissions ? makeMe({ role: "Staff", permissions: o.permissions }) : makeMe();
  view = renderStock(<Billing />, me);
  await settle();
  return { ...api, me };
}
const text = () => view!.container.textContent ?? "";
const click = async (name: string) => {
  act(() => button(view!.container, name).click());
  await settle();
};
const box = (label: string) => field(view!.container, label) as HTMLInputElement;
const qty = (name: string) => box(`Quantity of ${name}`).value;
const lines = () => [...view!.container.querySelectorAll("li[data-line]")].map((li) => li.getAttribute("aria-label"));
const bar = () => view!.container.querySelector('[data-testid="bill-bar"]')!.textContent ?? "";
const total = () => view!.container.querySelector('[data-testid="total"]')!.textContent;
const scanned = async (code: string) => {
  scan(code);
  await settle();
};

describe("scanning", () => {
  it("adds one, and two when scanned twice", async () => {
    const { sent } = await open();
    await scanned("HINGE");
    expect(lines()).toEqual(["Hinge"]);
    await scanned("HINGE");
    expect(qty("Hinge")).toBe("2");
    expect(total()).toBe("₹90");
    expect(sent.filter((s) => s.path === "/billing/scan?barcode=HINGE")).toHaveLength(2);
    expect(box("Scan or search").value).toBe("");
  });

  it("adds nothing for an unknown code, says so and sounds", async () => {
    await open();
    await scanned("890100");
    expect(lines()).toEqual([]);
    expect(text()).toContain("No product has the barcode “890100”.");
    expect(beeps).toBe(1);
  });

  it("keeps naming an unknown code after the next one is added, until it is dismissed", async () => {
    await open();
    await scanned("890100");
    await scanned("HINGE");
    expect(text()).toContain("No product has the barcode “890100”.");
    await click("OK, seen");
    expect(text()).not.toContain("890100");
  });

  it("still says so where the browser has no sound", async () => {
    await open();
    vi.stubGlobal("AudioContext", undefined);
    await scanned("890100");
    expect(text()).toContain("No product has the barcode “890100”.");
  });

  it("loses no scan made while another is under way, and keeps their order", async () => {
    const slow = held();
    let n = 0;
    const { sent } = await open({ extra: { "GET /billing/scan": (init, url) => (n++ === 0 ? slow.answer : (scanRoute as Exclude<Reply, Response>)(init, url)) } });
    scan("HINGE");
    scan("SCREW");
    scan("HINGE");
    await settle();
    expect(sent.filter((s) => s.path.startsWith("/billing/scan"))).toHaveLength(1);
    await slow.release(json(200, { product: hinge, variantId: vid(2) }));
    await settle();
    expect(lines()).toEqual(["Hinge", "Wood screw"]);
    expect(qty("Hinge")).toBe("2");
  });

  it("keeps a code that could not be looked up, to try again", async () => {
    let offline = true;
    await open({ extra: { "GET /billing/scan": (init, url) => (offline ? down() : (scanRoute as Exclude<Reply, Response>)(init, url)) } });
    await scanned("HINGE");
    expect(text()).toContain("Couldn't look up “HINGE”.");
    offline = false;
    await click("Try again");
    expect(lines()).toEqual(["Hinge"]);
    expect(text()).not.toContain("Couldn't look up");
  });

  it("goes to the scan box from a focused button, without pressing it", async () => {
    await open();
    await scanned("HINGE");
    button(view!.container, "One more Hinge").focus();
    await scanned("HINGE");
    expect(qty("Hinge")).toBe("2");
  });

  it("is taken from a quantity box it landed in, and the quantity stays", async () => {
    await open();
    await scanned("HINGE");
    act(() => box("Quantity of Hinge").focus());
    await scanned("8901234567890");
    expect(qty("Hinge")).toBe("1");
    expect(text()).toContain("No product has the barcode “8901234567890”.");
  });

  it("is queued while a dialog is open, and never presses its button", async () => {
    await open();
    await scanned("HINGE");
    await click("Hold");
    await scanned("HINGE");
    await click("Held bills (1)");
    await scanned("HINGE");
    expect(view!.container.querySelector('[role="dialog"]')).not.toBeNull();
    expect(qty("Hinge")).toBe("2");
  });
});

describe("tiles", () => {
  it("adds a product with one variant at once and asks which option otherwise", async () => {
    await open();
    await click("Add Hinge, ₹45");
    expect(lines()).toEqual(["Hinge"]);
    await click("Add Shoe, ₹900 – ₹950");
    expect(view!.container.querySelector('[role="dialog"]')!.textContent).toContain("Shoe");
    await click("7, ₹950");
    expect(lines()).toEqual(["Hinge", "Shoe · 7"]);
    expect(view!.container.querySelector('[role="dialog"]')).toBeNull();
  });

  it("asks for 48 at a time, by category, and by what is typed", async () => {
    const many = Array.from({ length: 48 }, (_, i) => bp(100 + i));
    const { sent } = await open({ extra: { "GET /billing/products": (_i, url) => json(200, { total: 50, items: url.searchParams.get("offset") === "0" ? many : [bp(200), bp(201)] }) } });
    await click("Show more");
    expect(sent.at(-1)!.path).toBe("/billing/products?offset=48");
    expect(text()).toContain("Product 201");
    await click("Fasteners");
    expect(sent.at(-1)!.path).toBe("/billing/products?offset=0&categoryId=99999999-9999-4999-8999-999999999999");
    typeInto(box("Scan or search"), "scr");
    await settle(100);
    expect(sent.at(-1)!.path).toBe("/billing/products?offset=0&search=scr&categoryId=99999999-9999-4999-8999-999999999999");
  });

  it("are hidden by the shop's setting; typing still finds products", async () => {
    const { sent } = await open({ settings: { showTiles: false } });
    expect(sent.filter((s) => s.path.startsWith("/billing/products"))).toEqual([]);
    expect(text()).not.toContain("Fasteners");
    typeInto(box("Scan or search"), "hin");
    await settle(100);
    expect(button(view!.container, "Add Hinge, ₹45")).toBeDefined();
  });
});

// Keys with the time between them that a hand (or a slow scanner) leaves; `scan` sends them as fast as a scanner does.
let clock = 0;
const spaced = (text: string, gap: number) => {
  const spy = vi.spyOn(Event.prototype, "timeStamp", "get").mockImplementation(() => clock);
  for (const k of [...text]) {
    clock += gap;
    key(k);
  }
  spy.mockRestore();
};
// A number box as a person leaves it: tapped, so selected, then typed into by hand, without Enter.
const typed = (label: string, value: string) => {
  act(() => box(label).focus());
  spaced(value, 200);
};

describe("a scan while a number box on the bill has the focus", () => {
  const settled = async (code: string) => {
    spaced("", 0);
    const spy = vi.spyOn(Event.prototype, "timeStamp", "get").mockImplementation(() => clock);
    clock += 500;
    scan(code);
    spy.mockRestore();
    await settle();
  };
  const giver: PermissionKey[] = ["bill.create", "bill.discount"];

  it("keeps the typed quantity and adds the item", async () => {
    await open();
    await scanned("HINGE");
    typed("Quantity of Hinge", "3");
    await settled("SCREW");
    expect(qty("Hinge")).toBe("3");
    expect(lines()).toEqual(["Hinge", "Wood screw"]);
    expect(text()).not.toContain("No product has the barcode");
  });

  it("keeps a typed price and a typed discount", async () => {
    await open({ permissions: giver });
    await scanned("FIX");
    typed("Price of Repair", "900");
    await settled("HINGE");
    expect(box("Price of Repair").value).toBe("900");
    expect(lines()).toEqual(["Repair", "Hinge"]);
    await click("Discount on the bill");
    typed("Discount on the bill", "10");
    await settled("SCREW");
    expect(box("Discount on the bill").value).toBe("10");
    expect(lines()).toContain("Wood screw");
  });

  it("leaves a box scanned into as soon as it is selected, also for two scans and a short code", async () => {
    await open();
    await scanned("HINGE");
    act(() => box("Quantity of Hinge").focus());
    await settled("450123");
    await settled("SCREW");
    expect(qty("Hinge")).toBe("1");
    expect(lines()).toEqual(["Hinge", "Wood screw"]);
    expect(text()).toContain("No product has the barcode “450123”.");
    // What is typed next replaces the number, as after selecting the box.
    expect(box("Quantity of Hinge").selectionEnd! - box("Quantity of Hinge").selectionStart!).toBe(1);
  });

  it("takes a quantity typed by hand with Enter as a quantity", async () => {
    const { sent } = await open();
    await scanned("HINGE");
    typed("Quantity of Hinge", "12");
    spaced("", 0);
    const spy = vi.spyOn(Event.prototype, "timeStamp", "get").mockImplementation(() => (clock += 200));
    key("Enter");
    spy.mockRestore();
    await settle();
    expect(qty("Hinge")).toBe("12");
    expect(sent.filter((s) => s.path.startsWith("/billing/scan"))).toHaveLength(1);
  });

  it("still does not make a quantity of a barcode from a scanner slower than a fast one, and says so", async () => {
    await open();
    await scanned("HINGE");
    act(() => box("Quantity of Hinge").focus());
    const spy = vi.spyOn(Event.prototype, "timeStamp", "get").mockImplementation(() => (clock += 60));
    scan("8901234567890");
    spy.mockRestore();
    await settle();
    expect(qty("Hinge")).toBe("1");
    expect(text()).toContain("No product has the barcode “8901234567890”.");
  });

  it("is read whole from the search box, whatever was typed there, and from nowhere", async () => {
    await open();
    act(() => box("Scan or search").focus());
    spaced("hin", 200);
    await settled("SCREW");
    expect(lines()).toEqual(["Wood screw"]);
    act(() => (document.activeElement as HTMLElement).blur());
    await settled("HINGE");
    expect(lines()).toEqual(["Wood screw", "Hinge"]);
  });
});

describe("Enter in the search box", () => {
  const searched = (items: BillingProduct[]): Record<string, Reply> => ({
    "GET /billing/products": (_i, url) => {
      const found = url.searchParams.get("search") ? items : ALL;
      return json(200, { total: found.length, items: found });
    },
  });
  const byHand = async (words: string) => {
    act(() => box("Scan or search").focus());
    spaced(words, 200);
    const spy = vi.spyOn(Event.prototype, "timeStamp", "get").mockImplementation(() => (clock += 200));
    key("Enter");
    spy.mockRestore();
    await settle();
  };

  it("adds the one product that matches, and clears the box", async () => {
    await open({ extra: searched([hinge]) });
    await byHand("hin");
    expect(lines()).toEqual(["Hinge"]);
    expect(box("Scan or search").value).toBe("");
    expect(text()).not.toContain("No product has the barcode");
  });

  it.each([
    ["two products match", [hinge, screw]],
    ["the one has options", [shoe]],
    ["nothing matches", []],
  ])("adds nothing when %s, and keeps the words", async (_, items) => {
    await open({ extra: searched(items) });
    await byHand("hin");
    expect(lines()).toEqual([]);
    expect(text()).toContain("No product has the barcode “hin”.");
    expect(box("Scan or search").value).toBe("hin");
  });

  it("adds nothing by search for a long number, which is a barcode", async () => {
    await open({ extra: searched([hinge]) });
    await byHand("890123");
    expect(lines()).toEqual([]);
  });

  it("clears the search after a tile is tapped", async () => {
    await open({ extra: searched([hinge]) });
    typeInto(box("Scan or search"), "hin");
    await settle(300);
    await click("Add Hinge, ₹45");
    expect(lines()).toEqual(["Hinge"]);
    expect(box("Scan or search").value).toBe("");
  });
});

describe("a product whose price is typed", () => {
  const pointer = (fine: boolean) => vi.stubGlobal("matchMedia", (query: string) => ({ matches: fine && query === "(pointer: fine)", media: query, addEventListener: () => {}, removeEventListener: () => {} }));

  it("has the cursor in its price box once added, with a mouse", async () => {
    pointer(true);
    await open();
    await scanned("FIX");
    expect(document.activeElement).toBe(box("Price of Repair"));
  });

  it("leaves the focus alone on a touch screen", async () => {
    pointer(false);
    await open();
    await scanned("FIX");
    expect(document.activeElement).not.toBe(box("Price of Repair"));
  });
});

describe("the bill's lines", () => {
  it("counts packs or pieces, with their own price", async () => {
    await open();
    await scanned("SCREW");
    act(() => choice(view!.container, "pcs").click());
    typeInto(box("Quantity of Wood screw"), "30");
    expect(total()).toBe("₹60");
    typeInto(box("Quantity of Wood screw"), "1.5");
    expect(text()).toContain("Enter a whole number, such as 2. “pcs” can't be split.");
    await click("Take payment");
    expect(view!.container.querySelector('[role="dialog"]')).toBeNull();
    expect(text()).toContain("Check the quantity of Wood screw.");
  });

  it("steps by one, and a removed line can be brought back", async () => {
    await open();
    await scanned("HINGE");
    await click("One more Hinge");
    expect(qty("Hinge")).toBe("2");
    await click("One less Hinge");
    await click("One less Hinge");
    expect(qty("Hinge")).toBe("1");
    await click("Remove Hinge");
    expect(lines()).toEqual([]);
    expect(text()).toContain("Removed Hinge.");
    expect(document.activeElement).toBe(button(view!.container, "Undo"));
    await click("Undo");
    expect(lines()).toEqual(["Hinge"]);
  });

  it("warns when there is not enough, as the shop's setting will treat it", async () => {
    await open();
    await scanned("HINGE");
    await scanned("HINGE");
    expect(text()).toContain("Only 1 pcs in stock. 1 pcs will be sold without stock.");
  });

  it("takes a typed price for a product that asks for one", async () => {
    await open();
    await scanned("FIX");
    await click("Take payment");
    expect(text()).toContain("Enter the price of Repair.");
    typeInto(box("Price of Repair"), "150");
    expect(total()).toBe("₹150");
  });

  it("offers discounts only with bill.discount", async () => {
    await open({ permissions: ["bill.create"] });
    await scanned("HINGE");
    expect(text()).not.toContain("Discount");
    view!.unmount();
    useBills.setState({ bills: {} });
    localStorage.clear();
    await open({ permissions: ["bill.create", "bill.discount"] });
    await scanned("HINGE");
    await click("Discount on Hinge");
    typeInto(box("Discount on Hinge"), "10");
    expect(total()).toBe("₹41");
    await click("Discount on the bill");
    typeInto(box("Discount on the bill"), "101");
    expect(text()).toContain("A discount can be up to 100 percent.");
  });

  it("shows a line discount changed in another tab, and waits while its box is being typed in", async () => {
    await open({ permissions: ["bill.create", "bill.discount"] });
    await scanned("HINGE");
    await click("Discount on Hinge");
    typeInto(box("Discount on Hinge"), "10");
    act(() => box("Discount on Hinge").blur());
    const elsewhere = async (percent: string) => {
      const [key] = Object.keys(useBills.getState().bills);
      const cart = useBills.getState().bills[key]!;
      act(() => useBills.setState((s) => ({ bills: { ...s.bills, [key]: { ...cart, lines: cart.lines.map((l) => ({ ...l, discount: { kind: "percent", value: parseMoney(percent) } })) } } })));
      await settle();
    };
    await elsewhere("20");
    expect(box("Discount on Hinge").value).toBe("20");
    act(() => box("Discount on Hinge").focus());
    typeInto(box("Discount on Hinge"), "15");
    await elsewhere("30");
    expect(box("Discount on Hinge").value).toBe("15");
    act(() => box("Discount on Hinge").blur());
    await settle();
    expect(box("Discount on Hinge").value).toBe("30");
  });
});

describe("kinds of bill", () => {
  it("says nothing about GST for a shop without a GSTIN", async () => {
    await open();
    await scanned("HINGE");
    await click("Take payment");
    expect(text()).not.toMatch(/GST|HSN|Tax/i);
  });

  it("starts a regular branch on a GST invoice, with a choice", async () => {
    await open({ branches: [branchRow({ id: B1, name: "Main", code: "MN", gstin: "29ABCDE1234F1Z5", gstStateCode: "29" })] });
    await scanned("HINGE");
    expect(choice(view!.container, "GST invoice").checked).toBe(true);
    act(() => choice(view!.container, "Normal bill").click());
    expect(choice(view!.container, "Normal bill").checked).toBe(true);
    expect(text()).not.toContain("incl. GST");
  });

  it("gives a composition branch a bill of supply only", async () => {
    await open({ branches: [branchRow({ id: B1, name: "Main", code: "MN", gstin: "29ABCDE1234F1Z5", gstStateCode: "29", gstScheme: "composition" })] });
    expect(text()).toContain("Bill of supply");
    expect(text()).not.toContain("GST invoice");
  });
});

describe("keeping the bill", () => {
  it("shows the number of items and the total in the phone's bar", async () => {
    await open();
    await scanned("HINGE");
    await scanned("SCREW");
    expect(bar()).toContain("2 items");
    expect(bar()).toContain("₹225");
  });

  it("survives a reload, with prices read again and changes named", async () => {
    await open();
    await scanned("HINGE");
    view!.unmount();
    useBills.setState({ bills: {} });
    await open({ extra: { "POST /billing/lines": json(200, { items: [bp(2, { name: "Hinge" }, { price: "50.00" })] }) } });
    expect(lines()).toEqual(["Hinge"]);
    expect(total()).toBe("₹50");
    expect(text()).toContain("Hinge: the price was ₹45, now ₹50.");
  });

  it("keeps each branch's own bill", async () => {
    const { me } = await open();
    await scanned("HINGE");
    switchBranch(B2, me.shop.id);
    await settle();
    expect(lines()).toEqual([]);
    await scanned("SCREW");
    switchBranch(B1, me.shop.id);
    await settle();
    expect(lines()).toEqual(["Hinge"]);
  });

  it("holds a bill and takes it back, holding the one on screen instead", async () => {
    await open();
    await scanned("HINGE");
    await click("Hold");
    expect(lines()).toEqual([]);
    await scanned("SCREW");
    await click("Held bills (1)");
    await click("Take back");
    expect(lines()).toEqual(["Hinge"]);
    expect(button(view!.container, "Held bills (1)")).toBeDefined();
  });

  it("shows a held list another tab has changed", async () => {
    await open();
    await scanned("HINGE");
    await click("Hold");
    await click("Held bills (1)");
    const key = Object.keys(localStorage).find((k) => k.startsWith("vyom-bill:"))!;
    const data = JSON.parse(localStorage.getItem(key)!);
    data.held = [];
    localStorage.setItem(key, JSON.stringify(data));
    act(() => void window.dispatchEvent(new StorageEvent("storage", { key })));
    expect(document.body.textContent).toContain("No bills are held.");
  });

  it("deletes a held bill only after a second press", async () => {
    await open();
    await scanned("HINGE");
    await click("Hold");
    await click("Held bills (1)");
    await click("Delete");
    expect(button(view!.container, "Held bills (1)")).toBeDefined();
    await click("Delete for good");
    expect(text()).toContain("No bills are held.");
  });

  it("keeps the bill on screen and says once when the storage is full", async () => {
    await open();
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("full", "QuotaExceededError");
    });
    await scanned("HINGE");
    await scanned("SCREW");
    expect(lines()).toEqual(["Hinge", "Wood screw"]);
    expect(text()).toContain("This device can't save the bill.");
    await click("Hold");
    expect(lines()).toEqual(["Hinge", "Wood screw"]);
    expect(text()).toContain("The bill couldn't be held on this device.");
  });
});

describe("payment", () => {
  it("opens the payment dialog for a bill with items, and gives the focus back", async () => {
    await open();
    expect(button(view!.container, "Take payment").getAttribute("aria-disabled")).toBe("true");
    await scanned("HINGE");
    const pay = button(view!.container, "Take payment");
    act(() => pay.focus());
    await click("Take payment");
    expect(view!.container.querySelector('[role="dialog"]')!.textContent).toContain("How is it paid?");
    key("Escape");
    await settle();
    expect(document.activeElement).toBe(pay);
  });

  it("is not offered in a branch closed to this person", async () => {
    const me = makeMe({ role: "Staff", permissions: ["bill.create"], branches: [{ id: B1, name: "Main", code: "MN", isOpen: false }] });
    const api = server(routes());
    vi.stubGlobal("fetch", api.fetchMock);
    view = renderStock(<Billing />, me);
    await settle();
    expect(text()).toContain("This branch is closed. Ask the owner to open it before you make a bill.");
    await scanned("HINGE");
    await click("Take payment");
    expect(view!.container.querySelector('[role="dialog"]')).toBeNull();
  });
});
