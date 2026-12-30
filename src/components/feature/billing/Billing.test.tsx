// @vitest-environment jsdom
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useBills } from "@/lib/held-bills.ts";
import { useCamera } from "./camera.ts";
import { parseMoney } from "@/shared/decimal.ts";
import type { BillingProduct } from "@/shared/billing-schemas.ts";
import type { PermissionKey } from "@/shared/permissions.ts";
import { bp, vid } from "@/test/billing.ts";
import { makeBill } from "@/test/bill-detail.ts";
import { apiError, branchRow, button, field, json, makeMe, mount, typeInto } from "@/test/dom.tsx";
import type { Reply } from "@/test/products.tsx";
import { B1, B2, choice, down, held, key, keys, renderStock, scan, server, settle, switchBranch } from "@/test/stock.tsx";
import { Billing } from "./Billing.tsx";
import { useCounted } from "./Cart.tsx";
import { Tiles } from "./Tiles.tsx";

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

// The camera itself has its own tests: here it is a screen that hands over what it saw.
const onCamera = vi.hoisted(() => ({ scan: undefined as ((code: string) => void) | undefined }));
vi.mock("./CameraScan.tsx", () => ({
  CameraScan: ({ onScan, onClose, done, children }: { onScan: (code: string) => void; onClose: () => void; done: string; children: React.ReactNode }) => {
    onCamera.scan = onScan;
    return (
      <div role="dialog" aria-label="Scan barcodes">
        {children}
        <button onClick={onClose}>{done}</button>
      </div>
    );
  },
}));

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
  // A payment step on top is where its buttons are: the bill's buttons behind it have the same names.
  act(() => button(view!.container.querySelector('[role="dialog"]') ?? view!.container, name).click());
  await settle();
};
const box = (label: string) => field(view!.container, label) as HTMLInputElement;
const qty = (name: string) => box(`Quantity of ${name}`).value;
const lines = () => [...view!.container.querySelectorAll("li[data-line]")].map((li) => li.getAttribute("aria-label"));
const bar = () => view!.container.querySelector('[data-testid="bill-bar"]')!.textContent ?? "";
// What the button in the phone's bar is called.
const barName = () => view!.container.querySelector('[data-testid="bill-bar"] button[aria-expanded]')!.getAttribute("aria-label");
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

  it("says that a scanned product is for own use, not that there is none", async () => {
    const said = "Till roll is for own use and can't be sold.";
    await open({ extra: { "GET /billing/scan": () => json(400, { error: { code: "VALIDATION", message: said, details: { ownUse: true } } }) } });
    await scanned("890100");
    expect(lines()).toEqual([]);
    expect(text()).toContain(said);
    expect(text()).not.toContain("No product has the barcode");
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
    await click("1 held bill");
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
const spaced = keys;
// A number box as a person leaves it: tapped, so selected, then typed into by hand, without Enter.
const typed = (label: string, value: string) => {
  act(() => box(label).focus());
  spaced(value, 200);
};

describe("the bill on a phone", () => {
  const sheet = () => view!.container.querySelector<HTMLElement>(".bill-panel")!;
  const isOpen = () => !sheet().className.split(" ").includes("hidden");
  const tapBar = () => act(() => view!.container.querySelector<HTMLButtonElement>('[data-testid="bill-bar"] button')!.click());

  it("has no bar while nothing is on the bill, then the count, View bill and the amount", async () => {
    await open();
    expect(bar()).toBe("");
    await scanned("HINGE");
    await scanned("SCREW");
    expect(barName()).toBe("2 items, view bill, ₹225");
    expect(bar()).toContain("2View bill₹225");
    // What was added is read out, and not shown.
    const added = [...view!.container.querySelectorAll('[role="status"]')].find((e) => e.textContent === "Added Wood screw.")!;
    expect(added.classList).toContain("sr-only");
    await click("Hold");
    await scanned("HINGE");
    expect(barName()).toBe("1 item, view bill, ₹45, 1 held");
  });

  it("counts units in items, and lines where a quantity is not whole", async () => {
    const sugar = bp(7, { name: "Sugar", unitName: "kg" }, { price: "40.00", packs: "10", barcode: "SUGAR" });
    await open({ extra: { "GET /billing/scan": (init, url) => (url.searchParams.get("barcode") === "SUGAR" ? json(200, { product: sugar, variantId: sugar.variants[0]!.id }) : (scanRoute as Exclude<Reply, Response>)(init, url)) } });
    await scanned("HINGE");
    await scanned("SUGAR");
    typeInto(box("Quantity of Sugar"), "6");
    expect(barName()).toContain("7 items, view bill");
    typeInto(box("Quantity of Sugar"), "1.5");
    expect(barName()).toContain("2 items, view bill");
    expect(view!.container.querySelector(".bill-panel .dark-panel")!.textContent).toContain("2 items");
  });

  it("floats over the products, which stay there but take no press", async () => {
    await open();
    await scanned("HINGE");
    expect(isOpen()).toBe(false);
    tapBar();
    expect(isOpen()).toBe(true);
    expect(sheet().className).toContain("max-lg:fixed");
    expect(view!.container.querySelector("[inert]")?.querySelector('button[aria-label^="Add Hinge"]')).not.toBeNull();
    await click("Close the bill");
    expect(isOpen()).toBe(false);
    expect(view!.container.querySelector("[inert]")).toBeNull();
  });

  it("closes with a press beside it and with Escape, and still takes a scan while open", async () => {
    await open();
    await scanned("HINGE");
    tapBar();
    await scanned("SCREW");
    expect(isOpen()).toBe(true);
    expect(lines()).toEqual(["Hinge", "Wood screw"]);
    act(() => view!.container.querySelector<HTMLElement>("[data-bill-behind]")!.click());
    expect(isOpen()).toBe(false);
    tapBar();
    act(() => void document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
    expect(isOpen()).toBe(false);
  });
});

describe("one tap, the bill's refusals and Undo", () => {
  const paid = (sent: { method: string; path: string }[]) => sent.filter((s) => s.method === "POST" && s.path === "/bills");
  // The bill's Cash button, whatever the total is.
  const cashTap = () => act(() => view!.container.querySelector<HTMLButtonElement>('button[aria-label^="Cash, take"]')!.click());

  it("an unreadable bill discount refuses every way of paying, and names what to mend", async () => {
    const { sent } = await open({ permissions: ["bill.create", "bill.discount"] });
    await scanned("HINGE");
    await click("Add discount on the bill");
    typeInto(box("Discount on the bill"), "10x");
    await settle();
    cashTap();
    await settle();
    expect(text()).toContain("Check the discount on the bill:");
    expect(paid(sent)).toHaveLength(0);
    typeInto(box("Discount on the bill"), "");
    await settle();
    await settle();
    cashTap();
    await settle();
    expect(paid(sent)).toHaveLength(1);
  });

  it("an unreadable line discount refuses, and goes when its line is removed", async () => {
    const { sent } = await open({ permissions: ["bill.create", "bill.discount"] });
    await scanned("HINGE");
    await click("Discount on Hinge");
    typeInto(box("Discount on Hinge"), "abc");
    await settle();
    cashTap();
    await settle();
    expect(text()).toContain("Check the discount on Hinge:");
    expect(paid(sent)).toHaveLength(0);
    await click("Remove Hinge");
    await scanned("SCREW");
    expect(text()).not.toContain("Check the discount on Hinge:");
    cashTap();
    await settle();
    expect(paid(sent)).toHaveLength(1);
  });

  it("a bad quantity refuses a one-tap payment, and sends nothing", async () => {
    const { sent } = await open();
    await scanned("SCREW");
    act(() => choice(view!.container, "pcs").click());
    typeInto(box("Quantity of Wood screw"), "1.5");
    cashTap();
    await settle();
    expect(text()).toContain("Check the quantity of Wood screw.");
    expect(paid(sent)).toHaveLength(0);
  });

  it("a missing price refuses a one-tap payment, and sends nothing", async () => {
    const { sent } = await open();
    await scanned("FIX");
    cashTap();
    await settle();
    expect(text()).toContain("Enter the price of Repair.");
    expect(paid(sent)).toHaveLength(0);
  });

  it("Undo brings the bill's discount back only with the only line, and says when it cannot", async () => {
    await open({ permissions: ["bill.create", "bill.discount"] });
    await scanned("HINGE");
    await click("Add discount on the bill");
    typeInto(box("Discount on the bill"), "10");
    await settle();
    await click("Remove Hinge");
    // Another item is added before Undo: the line comes back, and the discount that went with it is not back.
    await scanned("SCREW");
    await click("Undo");
    expect(lines()).toHaveLength(2);
    expect(text()).toContain("The bill's discount is not back: it went with the only line.");
  });

  it("a box that reads a valid discount again stops refusing, when another tab set the discount", async () => {
    const { sent } = await open({ permissions: ["bill.create", "bill.discount"] });
    await scanned("HINGE");
    await click("Add discount on the bill");
    typeInto(box("Discount on the bill"), "10x");
    await settle();
    cashTap();
    await settle();
    expect(paid(sent)).toHaveLength(0);
    // The box is left, then another tab gives the bill 5%: the box shows it, and the bill can be paid.
    act(() => box("Discount on the bill").blur());
    const [key] = Object.keys(useBills.getState().bills);
    const cart = useBills.getState().bills[key]!;
    act(() => useBills.setState((s) => ({ bills: { ...s.bills, [key]: { ...cart, discount: { kind: "percent", value: parseMoney("5") } } } })));
    await settle();
    cashTap();
    await settle();
    expect(paid(sent)).toHaveLength(1);
  });

  it("an unreadable bill discount is forgotten when its bill is emptied", async () => {
    const { sent } = await open({ permissions: ["bill.create", "bill.discount"] });
    await scanned("HINGE");
    await click("Add discount on the bill");
    typeInto(box("Discount on the bill"), "10x");
    await settle();
    await click("Remove Hinge");
    await scanned("SCREW");
    cashTap();
    await settle();
    expect(paid(sent)).toHaveLength(1);
  });

  it("an unreadable bill discount left with its box gone does not stop a held bill being taken back", async () => {
    await open({ permissions: ["bill.create", "bill.discount"] });
    await scanned("HINGE");
    await click("Hold");
    await scanned("SCREW");
    await click("Add discount on the bill");
    typeInto(box("Discount on the bill"), "10x");
    await settle();
    await click("Remove Wood screw");
    await click("1 held bill");
    await click("Take back");
    expect(lines()).toEqual(["Hinge"]);
    expect(text()).not.toContain("Check the discount on the bill");
  });

  it("an unreadable bill discount, typed as 10%, stays in its box when the first line is removed", async () => {
    const { sent } = await open({ permissions: ["bill.create", "bill.discount"] });
    await scanned("HINGE");
    await scanned("SCREW");
    await click("Add discount on the bill");
    typeInto(box("Discount on the bill"), "10%");
    await settle();
    await click("Remove Hinge");
    expect(box("Discount on the bill").value).toBe("10%");
    cashTap();
    await settle();
    expect(paid(sent)).toHaveLength(0);
    expect(text()).toContain("Check the discount on the bill:");
  });

  it("Hold refuses while the bill discount can't be read, and holds nothing", async () => {
    await open({ permissions: ["bill.create", "bill.discount"] });
    await scanned("HINGE");
    await click("Add discount on the bill");
    typeInto(box("Discount on the bill"), "10%");
    await settle();
    await click("Hold");
    expect(text()).toContain("Check the discount on the bill:");
    expect(lines()).toEqual(["Hinge"]);
  });

  it("Undo of a line on a discounted bill with other lines says nothing, and the discount still applies", async () => {
    await open({ permissions: ["bill.create", "bill.discount"] });
    await scanned("HINGE");
    await scanned("SCREW");
    await click("Add discount on the bill");
    typeInto(box("Discount on the bill"), "10");
    await settle();
    await click("Remove Wood screw");
    await click("Undo");
    expect(lines()).toHaveLength(2);
    expect(text()).not.toContain("is not back");
    expect(box("Discount on the bill").value).toBe("10");
  });

  it("Undo keeps the bill's discount as it is now when other lines are on the bill", async () => {
    await open({ permissions: ["bill.create", "bill.discount"] });
    await scanned("HINGE");
    await scanned("SCREW");
    await click("Add discount on the bill");
    typeInto(box("Discount on the bill"), "10");
    await settle();
    await click("Remove Wood screw");
    typeInto(box("Discount on the bill"), "5");
    await settle();
    await click("Undo");
    expect(lines()).toHaveLength(2);
    expect(box("Discount on the bill").value).toBe("5");
  });

  it("Undo goes when the bill is held, and when a held bill is taken back", async () => {
    await open();
    await scanned("HINGE");
    await scanned("SCREW");
    await click("Remove Wood screw");
    expect(button(view!.container, "Undo")).toBeDefined();
    await click("Hold");
    expect([...view!.container.querySelectorAll("button")].some((b) => b.textContent === "Undo")).toBe(false);
    await scanned("SCREW");
    await click("Remove Wood screw");
    await click("1 held bill");
    await click("Take back");
    expect([...view!.container.querySelectorAll("button")].some((b) => b.textContent === "Undo")).toBe(false);
  });
});

describe("clearing the bill", () => {
  const CLEAR = "Clear the bill";
  const has = (name: string) => [...view!.container.querySelectorAll("button")].some((b) => (b.getAttribute("aria-label") ?? b.textContent) === name);
  const undos = () => [...view!.container.querySelectorAll("button")].filter((b) => b.textContent === "Undo");

  it("empties the bill at once, and Undo brings all of it back", async () => {
    await open();
    expect(has(CLEAR)).toBe(false);
    await scanned("HINGE");
    await scanned("HINGE");
    await scanned("SCREW");
    await click("Add discount on the bill");
    typeInto(box("Discount on the bill"), "10");
    await settle();
    const before = total();
    await click(CLEAR);
    expect(lines()).toEqual([]);
    expect(total()).toBe("₹0");
    expect(text()).toContain("Bill cleared.");
    expect(has(CLEAR)).toBe(false);
    await click("Undo");
    expect(lines()).toEqual(["Hinge", "Wood screw"]);
    expect(qty("Hinge")).toBe("2");
    expect(total()).toBe(before);
    expect(text()).not.toContain("Bill cleared.");
  });

  it("offers Undo on a phone too, where the sheet closes", async () => {
    await open();
    await scanned("HINGE");
    act(() => view!.container.querySelector<HTMLButtonElement>('[data-testid="bill-bar"] button')!.click());
    await click(CLEAR);
    expect(bar()).toContain("Bill cleared.");
    expect(bar()).toContain("Undo");
  });

  it("offers no Undo once the next bill is begun, also when that one is emptied", async () => {
    await open();
    await scanned("HINGE");
    await click(CLEAR);
    await scanned("SCREW");
    expect(undos()).toHaveLength(0);
    await click("Remove Wood screw");
    expect(text()).not.toContain("Bill cleared.");
  });

  it("waits while a scan is still being looked up", async () => {
    const slow = held();
    let n = 0;
    await open({ extra: { "GET /billing/scan": (init, url) => (n++ === 1 ? slow.answer : (scanRoute as Exclude<Reply, Response>)(init, url)) } });
    await scanned("HINGE");
    scan("SCREW");
    await settle();
    await click(CLEAR);
    expect(lines()).toEqual(["Hinge"]);
    expect(text()).toContain("still being looked up");
    await slow.release(json(200, { product: screw, variantId: vid(1) }));
    await settle();
  });

  it("is not offered for a payment that got no answer", async () => {
    await open();
    await scanned("HINGE");
    const [at] = Object.keys(useBills.getState().bills);
    act(() => useBills.setState((s) => ({ bills: { ...s.bills, [at]: { ...s.bills[at]!, pending: { body: {}, at: Date.now(), userId: "u", userName: "U" } as never } } })));
    await settle();
    expect(has(CLEAR)).toBe(false);
  });
});

describe("the products' views and categories", () => {
  const tiles = () => view!.container.querySelector("ul.grid");
  const rows = () => view!.container.querySelector("ul.divide-y");

  it("lists the products when List is chosen, and keeps that on this device", async () => {
    await open();
    expect(tiles()).not.toBeNull();
    await click("List");
    expect(rows()).not.toBeNull();
    await click("Add Hinge, ₹45");
    expect(lines()).toEqual(["Hinge"]);
    view!.unmount();
    await open();
    expect(rows()).not.toBeNull();
  });

  it("changes how many are on the bill from the list, and gives Undo when the last one goes", async () => {
    await open();
    await click("List");
    expect(rows()!.querySelector('[aria-label^="Take one"]')).toBeNull();
    await click("Add Hinge, ₹45");
    await click("Put one more Hinge on");
    expect(qty("Hinge")).toBe("2");
    await click("Take one Hinge off");
    expect(qty("Hinge")).toBe("1");
    await click("Take one Hinge off");
    expect(lines()).toEqual([]);
    // On a phone the bill is closed: what happened, and the way back, are over its bar.
    expect(bar()).toContain("Removed Hinge.");
    await click("Undo");
    expect(lines()).toEqual(["Hinge"]);
  });

  it("has no plus and minus where a product is on the bill in two lines", async () => {
    await open();
    await click("List");
    await click("Add Shoe, ₹900 – ₹950");
    await click("6, ₹900");
    expect(rows()!.querySelector('[aria-label="Take one Shoe off"]')).not.toBeNull();
    await click("Add Shoe, ₹900 – ₹950, 1 on the bill");
    await click("7, ₹950");
    expect(lines()).toHaveLength(2);
    expect(rows()!.querySelector('[aria-label="Take one Shoe off"]')).toBeNull();
  });

  it("changes nothing from the list while a payment has no answer", async () => {
    await open();
    await click("List");
    await click("Add Hinge, ₹45");
    act(() => useBills.setState((s) => ({ bills: Object.fromEntries(Object.entries(s.bills).map(([k, b]) => [k, { ...b, pending: { body: {}, at: 0, userId: "u", userName: "Asha" } as never }])) })));
    await click("Put one more Hinge on");
    expect(qty("Hinge")).toBe("1");
    expect(text()).toContain("Hinge was not changed: the last payment got no answer.");
  });

  it("shows the list though this device keeps no memory of the choice", async () => {
    // Only the choice of view is refused: the rest of the screen keeps its own storage.
    const getItem = Storage.prototype.getItem;
    const setItem = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(function (this: Storage, key: string) {
      if (key === "vyom-products-view") throw new Error("denied");
      return getItem.call(this, key);
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, key: string, value: string) {
      if (key === "vyom-products-view") throw new Error("denied");
      return setItem.call(this, key, value);
    });
    await open();
    await click("List");
    expect(rows()).not.toBeNull();
    await click("Add Hinge, ₹45");
    expect(lines()).toEqual(["Hinge"]);
  });

  it("has the view and category buttons at least 44 px, and the view's names read out below a phone's width", async () => {
    await open({ extra: { "GET /lists": json(200, { ...LISTS, categories: [{ id: "c1", name: "Hinges", productCount: 1 }] }) } });
    const group = view!.container.querySelector('[role="group"][aria-label="View"]')!;
    for (const name of ["Tiles", "List"]) {
      const button_ = button(group, name);
      expect(button_.className).toContain("min-h-11");
      expect(button_.className).toContain("min-w-11");
      expect(button_.querySelector(".sr-only")?.textContent).toBe(name);
    }
    const categories = view!.container.querySelector('[role="group"][aria-label="Category"]')!;
    for (const chip of categories.querySelectorAll("button")) expect(chip.className).toContain("shrink-0");
  });

  it("has the categories under the search: white, the chosen one in the shop's colour", async () => {
    const { sent } = await open({
      extra: { "GET /lists": json(200, { ...LISTS, categories: [{ id: "c1", name: "Hinges", productCount: 1 }, { id: "c2", name: "Screws", productCount: 1 }] }) },
    });
    const group = () => view!.container.querySelector('[role="group"][aria-label="Category"]')!;
    expect(button(group(), "All").getAttribute("aria-pressed")).toBe("true");
    for (const name of ["All", "Hinges", "Screws"]) {
      expect(button(group(), name).classList).toContain("bg-panel");
      expect(button(group(), name).classList).toContain("aria-pressed:bg-primary");
    }
    await click("Screws");
    expect(button(group(), "Screws").getAttribute("aria-pressed")).toBe("true");
    expect(button(group(), "All").getAttribute("aria-pressed")).toBe("false");
    expect(sent.at(-1)!.path).toContain("categoryId=c2");
  });
});

describe("a scan while a number box on the bill has the focus", () => {
  const settled = async (code: string) => {
    scan(code);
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
    await click("Add discount on the bill");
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

  it.each(["the top bar", "its own dialog, as on a phone"])("goes to the bill also from the search in %s, which keeps what a hand typed there", async (place) => {
    await open();
    // The top bar stands outside this page: its field, as FindField makes it.
    const find = document.createElement("input");
    find.type = "search";
    find.setAttribute("role", "combobox");
    const around = document.createElement("div");
    if (place !== "the top bar") around.setAttribute("role", "dialog");
    around.append(find);
    document.body.append(around);
    act(() => find.focus());
    spaced("asha", 200);
    await settle(400);
    await settled("HINGE");
    expect(lines()).toEqual(["Hinge"]);
    expect(find.value).toBe("asha");
    around.remove();
  });

  it("takes a quantity typed by hand with Enter as a quantity", async () => {
    const { sent } = await open();
    await scanned("HINGE");
    typed("Quantity of Hinge", "12");
    key("Enter", 200);
    await settle();
    expect(qty("Hinge")).toBe("12");
    expect(sent.filter((s) => s.path.startsWith("/billing/scan"))).toHaveLength(1);
  });

  it("still does not make a quantity of a barcode from a scanner slower than a fast one, and says so", async () => {
    await open();
    await scanned("HINGE");
    act(() => box("Quantity of Hinge").focus());
    spaced("8901234567890", 60);
    key("Enter", 60);
    await settle();
    expect(qty("Hinge")).toBe("1");
    expect(text()).toContain("No product has the barcode “8901234567890”.");
  });

  it("is read whole from the search box and from nowhere", async () => {
    await open();
    act(() => box("Scan or search").focus());
    await settled("SCREW");
    expect(lines()).toEqual(["Wood screw"]);
    act(() => (document.activeElement as HTMLElement).blur());
    await settled("HINGE");
    expect(lines()).toEqual(["Wood screw", "Hinge"]);
  });

  it("joins words already in the search box, and adds nothing of it", async () => {
    // Nothing is named so.
    await open({ extra: { "GET /billing/products": (_i, url) => json(200, url.searchParams.get("search") ? { total: 0, items: [] } : { total: ALL.length, items: ALL }) } });
    act(() => box("Scan or search").focus());
    spaced("hin", 200);
    await settled("SCREW");
    expect(lines()).toEqual([]);
    expect(text()).toContain("No product has the barcode “hinSCREW”.");
  });

  it("does not take two keys and Enter for a scan", async () => {
    const { sent } = await open();
    await scanned("HINGE");
    act(() => box("Quantity of Hinge").focus());
    await settled("12");
    expect(qty("Hinge")).toBe("12");
    expect(sent.filter((s) => s.path.startsWith("/billing/scan"))).toHaveLength(1);
  });
});

const LONG = "8900000000035";
const BROKE = "The scan broke off. Scan it again.";
const CHECK = "The scan broke off. Check the number, then scan again.";
const longRoute: Record<string, Reply> = {
  "GET /billing/scan": (init, url) => (url.searchParams.get("barcode") === LONG ? json(200, { product: screw, variantId: screw.variants[0]!.id }) : (scanRoute as (i: RequestInit, u: URL) => Response)(init, url)),
  "POST /customers/lookup": json(200, { customer: null }),
};
const lookups = (sent: { path: string }[]) => sent.filter((s) => s.path.startsWith("/billing/scan")).map((s) => s.path.split("=")[1]);
// A scanner that stops for a moment after `gap` characters; after all of them, before its Enter.
const stumbling = async (gap: number, pause = 90) => {
  [...LONG].forEach((k, i) => key(k, i === 0 ? 1000 : i === gap ? pause : 5));
  key("Enter", gap === LONG.length ? pause : 5);
  await settle();
};

describe("a scan with a pause in it", () => {
  const onBill = async (scanFirst: string) => {
    const opened = await open({ extra: longRoute, permissions: ["bill.create", "bill.discount"] });
    await scanned(scanFirst);
    return opened;
  };
  const inPayment = async () => {
    const opened = await onBill("HINGE");
    await click("Split or give change");
    return opened;
  };
  const BOXES: Record<string, { value: string; ready: () => Promise<{ sent: { path: string }[] }>; label: string; paying?: boolean }> = {
    quantity: { value: "3", label: "Quantity of Hinge", ready: () => onBill("HINGE") },
    "typed price": { value: "900", label: "Price of Repair", ready: () => onBill("FIX") },
    discount: {
      value: "5",
      label: "Discount on the bill",
      ready: async () => {
        const opened = await onBill("HINGE");
        await click("Add discount on the bill");
        return opened;
      },
    },
    "customer phone": {
      value: "9876543210",
      label: "Phone number",
      paying: true,
      ready: async () => {
        const opened = await inPayment();
        await click("Add customer");
        return opened;
      },
    },
    "cash received": {
      value: "500",
      label: "Cash received",
      paying: true,
      ready: async () => {
        const opened = await inPayment();
        await click("Cash");
        return opened;
      },
    },
  };
  const rows = Object.keys(BOXES).flatMap((name) => [1, 2, 3, 5, 11, 12, 13].map((gap) => [name, gap] as const));

  it.each(rows)("leaves the %s as it was, with a pause after %i", async (name, gap) => {
    const { value, label, ready, paying } = BOXES[name]!;
    const { sent } = await ready();
    const before = lookups(sent).length;
    const input = () => box(label);
    act(() => input().focus());
    typeInto(input(), "");
    act(() => input().select());
    spaced(value, 200);
    beeps = 0;
    await stumbling(gap);
    expect(input().value).toBe(value);
    if (gap < 3) {
      // Only the end of the code was read: nothing is looked up, and it is said.
      expect(lookups(sent)).toHaveLength(before);
      expect(text()).toContain(CHECK);
      expect(beeps).toBe(1);
    } else {
      expect(text()).not.toContain("broke off");
      if (paying) expect(text()).toContain("A barcode was scanned and not added.");
      else expect(lookups(sent).slice(before)).toEqual([LONG]);
    }
  });

  it.each([0, 2, 5, 10])("is read whole by the search box, with a pause after %i", async (gap) => {
    const { sent } = await open({ extra: longRoute });
    act(() => box("Scan or search").focus());
    await stumbling(gap, 60);
    expect(lookups(sent)).toEqual([LONG]);
    expect(lines()).toEqual(["Wood screw"]);
  });

  it("says that a number typed just before the scan is gone", async () => {
    await onBill("HINGE");
    act(() => box("Quantity of Hinge").focus());
    spaced("12", 200);
    spaced("HIN", 250);
    spaced("GE", 250);
    expect(qty("Hinge")).not.toBe("1");
    key("Enter", 1000);
    act(() => box("Quantity of Hinge").focus());
    typeInto(box("Quantity of Hinge"), "1");
    spaced("12", 200);
    key("H", 250);
    keys("INGE");
    key("Enter");
    await settle();
    expect(qty("Hinge")).toBe("1");
    expect(text()).toContain(CHECK);
  });

  it("notices a jump from the search box to a number box in the middle of a scan", async () => {
    const { sent } = await open({ extra: longRoute });
    await scanned("FIX");
    act(() => box("Scan or search").focus());
    key("8", 1000);
    key("9");
    act(() => box("Price of Repair").focus());
    keys(LONG.slice(2));
    key("Enter");
    await settle();
    expect(box("Scan or search").value).toBe("");
    expect(box("Price of Repair").value).toBe("");
    expect(text()).toContain(BROKE);
    expect(lookups(sent)).toEqual(["FIX"]);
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
    key("Enter", 200);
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
    ["two products match a code", [hinge, screw], "hin5", "More than one product matches. Tap the one you want."],
    ["the one a code finds has options", [shoe], "hin5", "Choose the option."],
    ["nothing matches", [], "hin", "No product has the barcode “hin”."],
  ])("adds nothing when %s, and keeps the words", async (_, items, words, said) => {
    await open({ extra: searched(items) });
    await byHand(words);
    expect(lines()).toEqual([]);
    expect(text()).toContain(said);
    if (items.length > 0) expect(text()).not.toContain("No product has the barcode");
    expect(box("Scan or search").value).toBe(words);
  });

  it.each(["35", "00035", "890123"])("never searches for %s: digits are a barcode, whole or not at all", async (digits) => {
    await open({ extra: searched([hinge]) });
    await byHand(digits);
    expect(lines()).toEqual([]);
    expect(text()).toContain(`No product has the barcode “${digits}”.`);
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

  it("gives a repair scanned again its own line, and the cursor goes to the price box of the new line", async () => {
    pointer(true);
    await open();
    await scanned("FIX");
    typeInto(box("Price of Repair"), "900");
    await scanned("FIX");
    const prices = [...view!.container.querySelectorAll<HTMLInputElement>('input[id^="line-"][id$="-price"]')];
    expect(lines()).toEqual(["Repair", "Repair"]);
    expect(prices.map((p) => p.value)).toEqual(["900", ""]);
    expect(document.activeElement).toBe(prices[1]);
  });

  it("has the cursor in its price box once added, with a mouse", async () => {
    pointer(true);
    await open();
    await scanned("FIX");
    expect(document.activeElement).toBe(box("Price of Repair"));
  });

  it("does not take the cursor while the next scan is being read", async () => {
    pointer(true);
    // Stopped, so that the two keys below are "just now" however long this machine takes over the lookup.
    vi.spyOn(performance, "now").mockReturnValue(5_000);
    const slow = held();
    await open({ extra: { "GET /billing/scan": (init, url) => (url.searchParams.get("barcode") === "FIX" ? slow.answer : (scanRoute as (i: RequestInit, u: URL) => Response)(init, url)) } });
    scan("FIX");
    await settle();
    key("H", 1000);
    key("I");
    // The lookup of the typed-price item answers now, in the middle of the next scan.
    await slow.release(json(200, { product: repair, variantId: repair.variants[0]!.id }));
    await settle();
    expect(document.activeElement).not.toBe(box("Price of Repair"));
    keys("NGE");
    key("Enter");
    await settle();
    expect(lines()).toEqual(["Repair", "Hinge"]);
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
    await click("Split or give change");
    expect(view!.container.querySelector('[role="dialog"]')).toBeNull();
    expect(text()).toContain("Check the quantity of Wood screw.");
  });

  it("writes the unit only when it is not pcs", async () => {
    await open();
    await scanned("HINGE");
    await scanned("SCREW");
    const tile = (name: string) => view!.container.querySelector(`button[aria-label^="Add ${name},"]`)!.textContent;
    expect(tile("Wood screw")).toContain("/ box");
    expect(tile("Hinge")).not.toContain("pcs");
    const line = (name: string) => view!.container.querySelector(`li[data-line][aria-label="${name}"]`)!.textContent;
    expect(line("Wood screw")).toContain("₹180 / box");
    expect(line("Hinge")).not.toContain("/ pcs");
  });

  const nameOfLine = (name: string) => view!.container.querySelector<HTMLButtonElement>(`li[data-line][aria-label="${name}"] button[aria-expanded]`)!;
  const underHidden = (name: string) => button(view!.container, `Remove ${name}`).parentElement!.classList.contains("hidden");

  it("shows discount and remove once a line's name is pressed", async () => {
    await open();
    await scanned("HINGE");
    expect(nameOfLine("Hinge").getAttribute("aria-expanded")).toBe("false");
    expect(underHidden("Hinge")).toBe(true);
    act(() => nameOfLine("Hinge").click());
    expect(nameOfLine("Hinge").getAttribute("aria-expanded")).toBe("true");
    expect(underHidden("Hinge")).toBe(false);
    act(() => nameOfLine("Hinge").click());
    expect(underHidden("Hinge")).toBe(true);
  });

  it("has them open at once with a discount, a price to type, or packs", async () => {
    await open();
    await scanned("SCREW");
    await scanned("FIX");
    await scanned("HINGE");
    for (const name of ["Wood screw", "Repair"]) expect(underHidden(name), name).toBe(false);
    act(() => nameOfLine("Hinge").click());
    await click("Discount on Hinge");
    typeInto(box("Discount on Hinge"), "10");
    // Nothing to open or close by the name now, so it does not say that it does.
    expect(nameOfLine("Hinge")).toBeNull();
    expect(underHidden("Hinge")).toBe(false);
  });

  it("steps by one, and a removed line can be brought back", async () => {
    await open();
    await scanned("HINGE");
    await click("One more Hinge");
    expect(qty("Hinge")).toBe("2");
    await click("One less Hinge");
    expect(qty("Hinge")).toBe("1");
    // Minus at one takes the line off, and says so.
    await click("One less Hinge, which removes it");
    expect(lines()).toEqual([]);
    expect(text()).toContain("Removed Hinge.");
    expect(document.activeElement!.textContent).toBe("Undo");
    await click("Undo");
    expect(lines()).toEqual(["Hinge"]);
    await click("Remove Hinge");
    expect(lines()).toEqual([]);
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
    await click("Split or give change");
    expect(text()).toContain("Enter the price of Repair.");
    typeInto(box("Price of Repair"), "150");
    expect(total()).toBe("₹150");
  });

  it("a removed only line takes the bill's discount off, for the next bill", async () => {
    await open({ permissions: ["bill.create", "bill.discount"] });
    await scanned("HINGE");
    await click("Add discount on the bill");
    typeInto(box("Discount on the bill"), "10");
    await settle();
    expect(total()).toBe("₹41");
    await click("Remove Hinge");
    await scanned("HINGE");
    expect(total()).toBe("₹45");
  });

  it("Undo brings the bill's discount back with the only line", async () => {
    await open({ permissions: ["bill.create", "bill.discount"] });
    await scanned("HINGE");
    await click("Add discount on the bill");
    typeInto(box("Discount on the bill"), "10");
    await settle();
    await click("Remove Hinge");
    await click("Undo");
    expect(lines()).toEqual(["Hinge"]);
    expect(total()).toBe("₹41");
  });

  it("offers discounts only with bill.discount", async () => {
    await open({ permissions: ["bill.create"] });
    await scanned("HINGE");
    expect(text()).not.toContain("Discount");
    expect(text()).not.toContain("Add discount");
    view!.unmount();
    useBills.setState({ bills: {} });
    localStorage.clear();
    await open({ permissions: ["bill.create", "bill.discount"] });
    await scanned("HINGE");
    await click("Discount on Hinge");
    typeInto(box("Discount on Hinge"), "10");
    await settle();
    expect(total()).toBe("₹41");
    await click("Add discount on the bill");
    typeInto(box("Discount on the bill"), "101");
    await settle();
    expect(text()).toContain("A discount can be up to 100 percent.");
  });

  it("shows a line discount changed in another tab, and waits while its box is being typed in", async () => {
    await open({ permissions: ["bill.create", "bill.discount"] });
    await scanned("HINGE");
    await click("Discount on Hinge");
    typeInto(box("Discount on Hinge"), "10");
    await settle();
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
    await settle();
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
    await click("Split or give change");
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
    expect(barName()).toBe("2 items, view bill, ₹225");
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

  it("hold waits while a scan is still being looked up", async () => {
    const slow = held();
    let n = 0;
    await open({ extra: { "GET /billing/scan": (init, url) => (n++ === 1 ? slow.answer : (scanRoute as Exclude<Reply, Response>)(init, url)) } });
    await scanned("HINGE");
    scan("SCREW");
    await settle();
    await click("Hold");
    expect(text()).toContain("A scanned item is still being looked up. Try again in a moment.");
    expect(lines()).toEqual(["Hinge"]);
    await slow.release(json(200, { product: screw, variantId: vid(1) }));
    await settle();
    expect(lines()).toEqual(["Hinge", "Wood screw"]);
  });

  it("take waits while a scan is still being looked up", async () => {
    const slow = held();
    let n = 0;
    await open({ extra: { "GET /billing/scan": (init, url) => (n++ === 1 ? slow.answer : (scanRoute as Exclude<Reply, Response>)(init, url)) } });
    await scanned("HINGE");
    await click("Hold");
    scan("SCREW");
    await settle();
    await click("1 held bill");
    await click("Take back");
    expect(text()).toContain("A scanned item is still being looked up. Try again in a moment.");
    expect(lines()).toEqual([]);
    await slow.release(json(200, { product: screw, variantId: vid(1) }));
    await settle();
    expect(lines()).toEqual(["Wood screw"]);
  });

  it("holds a bill and takes it back, holding the one on screen instead", async () => {
    await open();
    await scanned("HINGE");
    await click("Hold");
    expect(lines()).toEqual([]);
    await scanned("SCREW");
    await click("1 held bill");
    await click("Take back");
    expect(lines()).toEqual(["Hinge"]);
    expect(button(view!.container, "1 held bill")).toBeDefined();
  });

  it("shows a held list another tab has changed", async () => {
    await open();
    await scanned("HINGE");
    await click("Hold");
    await click("1 held bill");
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
    await click("1 held bill");
    await click("Delete");
    expect(button(view!.container, "1 held bill")).toBeDefined();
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
    expect(button(view!.container, "Split or give change").getAttribute("aria-disabled")).toBe("true");
    await scanned("HINGE");
    const pay = button(view!.container, "Split or give change");
    act(() => pay.focus());
    await click("Split or give change");
    expect(view!.container.querySelector('[role="dialog"]')!.textContent).toContain("How is it paid?");
    key("Escape");
    await settle();
    expect(document.activeElement).toBe(pay);
  });

  it("takes no one-tap payment in a branch closed to this person, and says why", async () => {
    const me = makeMe({ role: "Staff", permissions: ["bill.create"], branches: [{ id: B1, name: "Main", code: "MN", isOpen: false }] });
    const api = server(routes());
    vi.stubGlobal("fetch", api.fetchMock);
    view = renderStock(<Billing />, me);
    await settle();
    await scanned("HINGE");
    act(() => button(view!.container, "Cash, take ₹45").click());
    await settle();
    expect(api.sent.filter((s) => s.method === "POST" && s.path === "/bills")).toHaveLength(0);
    expect(text()).toContain("This branch is closed.");
  });

  it("is not offered in a branch closed to this person", async () => {
    const me = makeMe({ role: "Staff", permissions: ["bill.create"], branches: [{ id: B1, name: "Main", code: "MN", isOpen: false }] });
    const api = server(routes());
    vi.stubGlobal("fetch", api.fetchMock);
    view = renderStock(<Billing />, me);
    await settle();
    expect(text()).toContain("This branch is closed. Ask the owner to open it before you make a bill.");
    await scanned("HINGE");
    await click("Split or give change");
    expect(view!.container.querySelector('[role="dialog"]')).toBeNull();
  });
});

describe("a scanned receipt", () => {
  const CODE = "MN/N26270007";
  const ID = "77777777-7777-4777-8777-777777777777";
  const old = () => json(200, makeBill({ id: ID, number: "MN/N2627/0007", branchId: B1 }));
  const found = { "GET /billing/scan": scanRoute, "GET /bills/by-number": json(200, { id: ID }), "GET /bills/:id": old() } satisfies Record<string, Reply>;
  const dialog = () => document.querySelector('[role="dialog"]');
  const asked = (sent: { path: string }[]) => sent.filter((s) => s.path.startsWith("/bills/by-number"));

  it("opens the bill and keeps the one being made", async () => {
    await open({ extra: found });
    scan("HINGE");
    await settle();
    scan(CODE);
    await settle();
    expect(dialog()!.textContent).toContain("Bill MN/N2627/0007");
    act(() => button(document.body, "Close").click());
    await settle();
    expect(qty("Hinge")).toBe("1");
    expect(text()).not.toContain("No product has the barcode");
  });

  it("adds a product whose barcode looks like a bill number, and asks for no bill", async () => {
    const odd = bp(9, { name: "Odd code" }, { barcode: CODE });
    const api = await open({ extra: { "GET /billing/scan": json(200, { product: odd, variantId: odd.variants[0]!.id }), "GET /billing/lines": json(200, { items: [odd] }) } });
    scan(CODE);
    await settle();
    expect(qty("Odd code")).toBe("1");
    expect(asked(api.sent)).toHaveLength(0);
  });

  it("says when no bill has that number", async () => {
    await open({ extra: { ...found, "GET /bills/by-number": apiError(404, "NOT_FOUND", "We couldn't find a bill with that number.") } });
    scan(CODE);
    await settle();
    expect(text()).toContain(`${CODE}: We couldn't find a bill with that number.`);
    expect(dialog()).toBeNull();
  });

  it("keeps a failed look for the bill to be tried again", async () => {
    await open({ extra: { ...found, "GET /bills/by-number": () => down() } });
    scan(CODE);
    await settle();
    expect(text()).toContain(`Couldn't look up “${CODE}”`);
  });

  it("says who can help to a person without the rights", async () => {
    const api = await open({ extra: found, permissions: ["bill.create"] });
    scan(CODE);
    await settle();
    expect(text()).toContain(`${CODE} looks like a bill's number. Someone who may take returns or see past bills can open it.`);
    expect(asked(api.sent)).toHaveLength(0);
    expect(dialog()).toBeNull();
  });

  it.each(["bill.return", "bill.history"] as const)("opens with %s alone", async (right) => {
    const api = await open({ extra: found, permissions: ["bill.create", right] });
    scan(CODE);
    await settle();
    expect(asked(api.sent)).toHaveLength(1);
  });

  it("opens for a number typed in the box", async () => {
    await open({ extra: found });
    act(() => box("Scan or search").focus());
    act(() => typeInto(box("Scan or search"), "MN/N2627/0007"));
    key("Enter");
    await settle();
    expect(dialog()!.textContent).toContain("Bill MN/N2627/0007");
  });

  it("adds nothing to the bill behind from what is typed or scanned while a bill is open", async () => {
    const api = await open({ extra: found });
    scan(CODE);
    await settle();
    scan("HINGE");
    await settle();
    expect(api.sent.filter((s) => s.path.includes("HINGE"))).toHaveLength(0);
  });
});

describe("words typed fast into the payment", () => {
  const inCustomer = async () => {
    await open({ extra: longRoute, branches: [branchRow({ id: B1, name: "Main", code: "MN", gstin: "29ABCDE1234F1Z5", gstStateCode: "29" })] });
    await scanned("HINGE");
    await click("Split or give change");
    await click("Add customer or udhaar");
  };

  it("stay in the name, GSTIN and address", async () => {
    await inCustomer();
    for (const label of ["Customer name", "Customer GSTIN", "Address"]) {
      act(() => box(label).focus());
      spaced("RAVIK", 120);
      spaced("ARS", 30);
      spaced("HARMA", 120);
      expect(box(label).value).toBe("RAVIKARSHARMA");
    }
    expect(text()).not.toContain("broke off");
  });

  it("are still freed of a scan, at its Enter", async () => {
    await inCustomer();
    act(() => box("Customer name").focus());
    spaced("Ravi", 120);
    await scanned(LONG);
    expect(box("Customer name").value).toBe("Ravi");
    expect(text()).toContain("A barcode was scanned and not added.");
  });
});

describe("the new look", () => {
  const CATEGORY = LISTS.categories[0]!.id;
  const nail = bp(5, { name: "Nail", categoryId: CATEGORY, photoVersion: "p1" }, { price: "5.00" });
  const tiles = (o: Parameters<typeof open>[0] = {}) => open({ ...o, extra: { "GET /billing/products": json(200, { total: 2, items: [hinge, nail] }), ...o.extra } });
  const tile = (name: string) => view!.container.querySelector(`button[aria-label^="Add ${name},"]`)!;

  it("colours a tile by its category and shows a photo", async () => {
    await tiles();
    expect(tile("Nail").classList).toContain("tone-0");
    expect(tile("Hinge").classList).toContain("tone-none");
    expect(tile("Nail").querySelector("img")!.getAttribute("src")).toContain("/photo?v=p1");
    expect(tile("Hinge").querySelector("img")).toBeNull();
  });

  it("says on the tile how much is on the bill, and in how many lines when packs and pieces are both on it", async () => {
    await open();
    expect(tile("Hinge").getAttribute("aria-label")).toBe("Add Hinge, ₹45");
    await scanned("HINGE");
    await scanned("HINGE");
    expect(tile("Hinge").getAttribute("aria-label")).toBe("Add Hinge, ₹45, 2 on the bill");
    expect(tile("Hinge").querySelector("em")!.textContent).toBe("2");
    await scanned("SCREW");
    act(() => choice(view!.container, "pcs").click());
    await scanned("SCREW");
    expect(tile("Wood screw").getAttribute("aria-label")).toContain(", 2 lines on the bill");
  });

  it("outlines the tile named as first", async () => {
    vi.stubGlobal("fetch", server(routes()).fetchMock);
    view = renderStock(<Tiles search="" showTiles categories={[]} currency="₹" counts={{}} stepped={new Set()} onStep={() => {}} first={hinge} onPick={() => {}} />, makeMe());
    await settle();
    // And shows it first, once.
    expect([...view!.container.querySelectorAll("li button")].map((b) => b.getAttribute("aria-label")!.split(",")[0])).toEqual(["Add Hinge", "Add Wood screw", "Add Shoe", "Add Repair"]);
    expect(tile("Hinge").classList).toContain("ring-ink");
    expect(tile("Shoe").classList).not.toContain("ring-ink");
  });

  it("has Hold and Split or give change at the foot of the bill, both off while it is empty", async () => {
    await open();
    const bill = view!.container.querySelector('section[aria-labelledby="bill-title"]')!;
    const total = bill.querySelector('[data-testid="total"]')!;
    for (const name of ["Hold", "Split or give change"]) {
      const found = button(bill, name);
      expect(found.getAttribute("aria-disabled")).toBe("true");
      expect(total.compareDocumentPosition(found) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
    await scanned("HINGE");
    expect(barName()).toBe("1 item, view bill, ₹45");
  });

  it("asks for nothing more before the first products", async () => {
    const { sent } = await open();
    expect(sent.map((s) => s.path).sort()).toEqual(["/billing/products?offset=0", "/branches", "/lists", "/shop/settings"]);
  });
});

describe("the fix round", () => {
  it("shows the whole quantity, however long", async () => {
    await open();
    await scanned("HINGE");
    const input = box("Quantity of Hinge");
    // jsdom drops a width written with max(), so what is set is caught on its way in.
    let width = "";
    Object.defineProperty(input.style, "width", { configurable: true, set: (value: string) => void (width = value) });
    typeInto(input, "10000");
    expect(width).toBe("max(26px, 6.5ch)");
  });

  it("scrolls the lines only to a line that was added or brought back", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: query === "(min-width: 1024px)", media: query, addEventListener: () => {}, removeEventListener: () => {} }));
    const shown: (string | null)[] = [];
    Element.prototype.scrollIntoView = function (this: Element) {
      shown.push(this.getAttribute("aria-label"));
    };
    try {
      await open();
      await scanned("HINGE");
      await scanned("SCREW");
      expect(shown).toEqual(["Hinge", "Wood screw"]);
      await click("Remove Hinge");
      expect(shown).toHaveLength(2);
      await click("Undo");
      expect(shown.at(-1)).toBe("Hinge");
    } finally {
      delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
    }
  });

  it("names its buttons by what they show", async () => {
    await open();
    await scanned("HINGE");
    expect(button(view!.container, "Add discount on the bill").textContent).toBe("Add discount");
    expect(button(view!.container, "Discount on Hinge").textContent).toBe("Discount");
    await click("Hold");
    expect(button(view!.container, "1 held bill").textContent).toBe("1 held");
  });

  it("keeps a line's controls together, and at the foot the items and Add discount beside the total", async () => {
    await open({ branches: [branchRow({ id: B1, name: "Main", code: "MN", gstin: "29ABCDE1234F1Z5", gstStateCode: "29" })] });
    await scanned("SCREW");
    expect(button(view!.container, "Remove Wood screw").parentElement!.contains(choice(view!.container, "pcs"))).toBe(true);
    const discount = button(view!.container, "Add discount on the bill");
    const foot = discount.closest(".dark-panel")!;
    const sum = foot.querySelector('[data-testid="total"]')!;
    expect(foot.textContent).toContain("1 item");
    expect(discount.compareDocumentPosition(sum) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // The GST row stands above the dark foot.
    const gst = [...view!.container.querySelectorAll("dt")].find((d) => d.textContent === "GST included")!;
    expect(foot.contains(gst)).toBe(false);
    expect(gst.compareDocumentPosition(foot) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("writes a long price smaller, never broken inside, and colours a failed photo by its category", async () => {
    const dear = bp(6, { name: "Lathe", categoryId: LISTS.categories[0]!.id, photoVersion: "p1" }, { price: "9999999.50" });
    await open({ extra: { "GET /billing/products": json(200, { total: 1, items: [dear] }) } });
    const tile = view!.container.querySelector('button[aria-label^="Add Lathe,"]')!;
    const price = tile.querySelector("span.num")!;
    expect(price.className).toContain("text-[14px]");
    expect(price.className).not.toContain("overflow-wrap");
    act(() => void tile.querySelector("img")!.dispatchEvent(new Event("error")));
    expect(tile.querySelector("div[aria-hidden]")!.classList).toContain("tone-0");
  });
});

describe("the counting total", () => {
  function Total({ value, reading }: { value: bigint; reading: boolean }) {
    return <p>{String(useCounted(value, () => reading))}</p>;
  }
  const frames: FrameRequestCallback[] = [];
  const motion = (allowed: boolean) => {
    frames.length = 0;
    vi.stubGlobal("matchMedia", () => ({ matches: allowed }));
    vi.stubGlobal("requestAnimationFrame", (tick: FrameRequestCallback) => frames.push(tick));
    vi.stubGlobal("cancelAnimationFrame", () => {});
  };
  const frame = (now: number) => act(() => frames.shift()!(now));

  it("counts to the new amount and ends on it", () => {
    motion(true);
    const total = mount(<Total value={10_000n} reading={false} />);
    total.rerender(<Total value={100_000n} reading={false} />);
    expect(total.container.textContent).toBe("10000");
    frame(0);
    frame(125);
    expect(Number(total.container.textContent)).toBeGreaterThan(10_000);
    expect(Number(total.container.textContent)).toBeLessThan(100_000);
    frame(250);
    expect(total.container.textContent).toBe("100000");
    total.unmount();
  });

  it.each([
    ["while a scan is being read", true, true],
    ["with reduced motion", false, false],
  ])("stands still %s", (_name, allowed, reading) => {
    motion(allowed);
    const total = mount(<Total value={10_000n} reading={reading} />);
    total.rerender(<Total value={100_000n} reading={reading} />);
    expect(total.container.textContent).toBe("100000");
    expect(frames).toHaveLength(0);
    total.unmount();
  });
});

describe("typing a quantity", () => {
  const tape = bp(10, { name: "Measuring tape 5 m" }, { price: "120.00", barcode: "TP5" });
  const boot = bp(11, { name: "Boot", optionNames: ["Size"] }, { price: "900.00", optionValues: ["6"] }, { price: "950.00", optionValues: ["7"] });
  const star = bp(12, { name: "5 Star bar" });
  const stock = [hinge, tape, boot, star];
  // As the server searches: every word somewhere in the name or a barcode.
  const search: Reply = (_i, url) => {
    const words = (url.searchParams.get("search") ?? "").toLowerCase().split(" ");
    const items = stock.filter((p) => words.every((w) => [p.name, ...p.variants.map((v) => v.barcode)].join(" ").toLowerCase().includes(w)));
    return json(200, { total: items.length, items });
  };
  const start = (extra: Record<string, Reply> = {}) => open({ extra: { "GET /billing/products": search, ...extra } });
  const type = async (words: string) => {
    act(() => box("Scan or search").focus());
    spaced(words, 200);
    await settle(100);
  };
  const enter = async () => {
    key("Enter", 200);
    await settle();
  };
  const hint = () => view!.container.querySelector("#bill-scan-hint")?.textContent ?? "";
  const outlined = () => [...view!.container.querySelectorAll("li button.ring-ink")].map((b) => b.getAttribute("aria-label"));

  it("says what Enter will do, outlines that product, and Enter does it", async () => {
    await start();
    await type("2 tape");
    expect(hint()).toBe("Enter adds 2 × Measuring tape 5 m");
    expect(outlined()).toEqual(["Add Measuring tape 5 m, ₹120"]);
    await enter();
    expect(lines()).toEqual(["Measuring tape 5 m"]);
    expect(qty("Measuring tape 5 m")).toBe("2");
    expect(hint()).toBe("");
    await type("2 tape");
    await enter();
    expect(qty("Measuring tape 5 m")).toBe("4");
  });

  it("adds the right product when Enter comes before the list has answered", async () => {
    await start();
    act(() => box("Scan or search").focus());
    spaced("3 tape", 200);
    await enter();
    expect(lines()).toEqual(["Measuring tape 5 m"]);
    expect(qty("Measuring tape 5 m")).toBe("3");
  });

  it("adds 1 where the number belongs to the name", async () => {
    await start();
    await type("5 star");
    expect(hint()).toBe("Enter adds 1 × 5 Star bar");
    await enter();
    expect(qty("5 Star bar")).toBe("1");
  });

  it("takes a barcode equal to the text before any name, and gives no hint of another", async () => {
    const coded = bp(13, { name: "Coded" }, { barcode: "2 tape" });
    stock.push(coded);
    await start({ "GET /billing/scan": json(200, { product: coded, variantId: coded.variants[0]!.id }) });
    await type("2 tape");
    expect(hint()).toBe("");
    await enter();
    expect(lines()).toEqual(["Coded"]);
    expect(qty("Coded")).toBe("1");
    stock.pop();
  });

  it("adds the typed quantity when the outlined tile is tapped, and 1 of any other", async () => {
    await start();
    await type("2 tape");
    await click("Add Measuring tape 5 m, ₹120");
    expect(qty("Measuring tape 5 m")).toBe("2");
    await type("2 tape");
    // The hint is gone once the text changes: a tap is a plain tap again.
    spaced("x", 200);
    await click("Add Measuring tape 5 m, ₹120, 2 on the bill");
    expect(qty("Measuring tape 5 m")).toBe("3");
  });

  it("keeps the typed quantity through the options of the outlined tile", async () => {
    await start();
    await type("2 boot");
    await click("Add Boot, ₹900 – ₹950");
    await click("7, ₹950");
    expect(qty("Boot · 7")).toBe("2");
  });

  it("asks which option, then adds that many of it", async () => {
    await start();
    await type("2 boot");
    expect(hint()).toBe("Enter asks which option, then adds 2 × Boot");
    await enter();
    expect(lines()).toEqual([]);
    await click("7, ₹950");
    expect(lines()).toEqual(["Boot · 7"]);
    expect(qty("Boot · 7")).toBe("2");
  });

  it("keeps a second chooser until the first is answered", async () => {
    await start();
    act(() => box("Scan or search").focus());
    spaced("2 boot", 200);
    key("Enter", 200);
    spaced("3 boot", 200);
    await enter();
    await click("7, ₹950");
    await click("6, ₹900");
    expect(lines()).toEqual(["Boot · 7", "Boot · 6"]);
    expect([qty("Boot · 7"), qty("Boot · 6")]).toEqual(["2", "3"]);
  });

  it("puts a part quantity of a whole unit on the line as typed, and says what is wrong", async () => {
    await start();
    await type("1.5 tape");
    await enter();
    expect(qty("Measuring tape 5 m")).toBe("1.5");
    expect([...view!.container.querySelectorAll('[role="alert"]')].map((a) => a.textContent)).toContain("Added Measuring tape 5 m, 1.5 now. Enter a whole number, such as 2. “pcs” can't be split.");
  });

  it("drops the hint the moment the text changes", async () => {
    await start();
    await type("2 tape");
    spaced("x", 200);
    expect(hint()).toBe("");
    key("Backspace");
    typeInto(box("Scan or search"), "2 tape");
    expect(hint()).toBe("");
    expect(outlined()).toEqual([]);
  });

  it.each(["tape", "2 tape"])("guesses nothing by name from a scanner's fast %s in the box", async (code) => {
    const { sent } = await start();
    act(() => box("Scan or search").focus());
    await scanned(code);
    expect(lines()).toEqual([]);
    expect(text()).toContain(`No product has the barcode “${code}”.`);
    expect(sent.filter((s) => s.path.includes(`search=${code[0]}`))).toEqual([]);
  });

  it("tries typed words again as typed words", async () => {
    let offline = true;
    await start({ "GET /billing/scan": (init, url) => (offline ? down() : (scanRoute as Exclude<Reply, Response>)(init, url)) });
    await type("2 tape");
    await enter();
    offline = false;
    await click("Try again");
    expect(qty("Measuring tape 5 m")).toBe("2");
  });

  it("adds only a single match for a code without a space that holds a digit", async () => {
    await start();
    await type("tp");
    await enter();
    expect(lines()).toEqual(["Measuring tape 5 m"]);
    await type("p5");
    expect(hint()).toBe("Enter adds 1 × Measuring tape 5 m");
    await enter();
    expect(qty("Measuring tape 5 m")).toBe("2");
  });
});

describe("scanning with the camera", () => {
  afterEach(() => useCamera.setState({ open: false }));
  const screen = () => document.querySelector<HTMLElement>('[role="dialog"][aria-label="Scan barcodes"]');

  it("adds what it sees, shows the last one with plus and minus, and stays open", async () => {
    await open();
    expect(screen()).toBeNull();
    act(() => useCamera.setState({ open: true }));
    await settle();
    await act(async () => onCamera.scan!("HINGE"));
    await settle();
    expect(lines()).toEqual(["Hinge"]);
    expect(screen()!.textContent).toContain("AddedHinge");
    expect(screen()!.textContent).toContain("Done, 1 item for ₹45");
    expect(screen()!.textContent).toContain("₹45, 1 in stock");
    expect(screen()!.querySelector('[role="status"]')!.textContent).toBe("Hinge, 1 on the bill");
    act(() => button(screen()!, "One more").click());
    expect(qty("Hinge")).toBe("2");
    await act(async () => onCamera.scan!("890100"));
    await settle();
    expect(screen()!.textContent).toContain("No product has the barcode “890100”.");
    // Nothing was added by that one, so nothing says so.
    expect(screen()!.textContent).not.toContain("Added");
    act(() => button(screen()!, "Done, 2 items for ₹90").click());
    expect(screen()).toBeNull();
  });

  it("opens from the camera button in the scan box, which is for phones", async () => {
    await open();
    const scanButton = button(view!.container, "Scan with the camera");
    expect(scanButton.classList).toContain("lg:hidden");
    act(() => scanButton.click());
    await settle();
    expect(screen()).not.toBeNull();
  });

  it("does not open by itself on the next visit", async () => {
    await open();
    act(() => useCamera.setState({ open: true }));
    view!.unmount();
    await settle();
    expect(useCamera.getState().open).toBe(false);
    await open();
    expect(screen()).toBeNull();
  });
});
