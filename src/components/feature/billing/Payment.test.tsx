// @vitest-environment jsdom
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SessionProvider } from "@/components/system/SessionProvider.tsx";
import { startExchange, useBills } from "@/lib/held-bills.ts";
import { METHOD_KEY, useSend } from "@/lib/payment.ts";
import type { BillingProduct } from "@/shared/billing-schemas.ts";
import type { PermissionKey } from "@/shared/permissions.ts";
import { bp, vid } from "@/test/billing.ts";
import { returnLine, returnState } from "@/test/returns.ts";
import { makeBill } from "@/test/bill-detail.ts";
import { apiError, branchRow, button, field, json, makeMe, typeInto } from "@/test/dom.tsx";
import type { Reply } from "@/test/products.tsx";
import { B1, B2, choice, down, held, key, renderStock, scan, server, settle, switchBranch } from "@/test/stock.tsx";
import { Billing } from "./Billing.tsx";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }), usePathname: () => "/billing" }));

const SETTINGS = { usesOptions: true, usesExpiry: true, usesPacks: true, pricesIncludeGst: true, lowStockLevel: "5", expiringSoonDays: 7, sellWithoutStock: true, showTiles: true, roundBills: true, receiptFooter: "" };
const LISTS = { categories: [], units: [{ id: "u2", name: "pcs", allowsDecimals: false, productCount: 1 }], reasons: [] };
const hinge = bp(2, { name: "Hinge" }, { price: "45.00", packs: "100", barcode: "HINGE" });
const gold = bp(5, { name: "Gold ring" }, { price: "60000.00", barcode: "GOLD" });
const ALL = [hinge, gold];
const BRANCHES = [branchRow({ id: B1, name: "Main", code: "MN" }), branchRow({ id: B2, name: "Annex", code: "AN" })];
const GST = [branchRow({ id: B1, name: "Main", code: "MN", gstin: "29ABCDE1234F1Z5", gstStateCode: "29" })];

const scanRoute: Reply = (_init, url) => {
  const code = url.searchParams.get("barcode");
  const product = ALL.find((p) => p.variants.some((v) => v.barcode === code));
  return product ? json(200, { product, variantId: product.variants[0]!.id }) : apiError(404, "NOT_FOUND", "No product has this barcode.");
};
const made = makeBill({ number: "MN/N2627/0007", lines: [{ price: "45" }], cashReceived: "100.00", change: "55.00" });
const refusal = (code: string, details: Record<string, unknown> = {}, message = `refused ${code}`) =>
  json(409, { error: { code, message, details }, requestId: "t" });
const lineAnswer = (items: BillingProduct[]): Reply => (init) => {
  const ids = (JSON.parse(String(init.body)) as { variantIds: string[] }).variantIds;
  return json(200, { items: items.filter((p) => p.variants.some((v) => ids.includes(v.id))) });
};

let view: ReturnType<typeof renderStock> | undefined;
let extra: Record<string, Reply> = {};

beforeEach(() => {
  localStorage.clear();
  useBills.setState({ bills: {}, unsaved: false });
  useSend.setState({ byKey: {} });
  vi.stubGlobal("AudioContext", undefined);
  extra = {};
});
afterEach(() => {
  view?.unmount();
  view = undefined;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function open(o: { branches?: unknown; permissions?: PermissionKey[]; items?: string[] } = {}) {
  // Routes are read at call time, so a test can change `extra` while the screen is open.
  const routes = (): Record<string, Reply> => ({
    "GET /shop/settings": json(200, SETTINGS),
    "GET /branches": json(200, o.branches ?? BRANCHES),
    "GET /lists": json(200, LISTS),
    "GET /billing/products": json(200, { total: ALL.length, items: ALL }),
    "GET /billing/scan": scanRoute,
    "POST /billing/lines": lineAnswer(ALL),
    "POST /bills": json(201, made),
    "POST /customers/lookup": json(200, { customer: null }),
    ...extra,
  });
  const sent: ReturnType<typeof server>["sent"] = [];
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const s = server(routes());
    const answer = s.fetchMock(input, init);
    sent.push(...s.sent);
    return answer;
  });
  const me = o.permissions ? makeMe({ role: "Staff", permissions: o.permissions }) : makeMe();
  view = renderStock(<Billing />, me);
  await settle();
  for (const code of o.items ?? ["HINGE"]) await scanned(code);
  return { sent, me, bills: () => sent.filter((s) => s.method === "POST" && s.path === "/bills") };
}

const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]');
const said = () => dialog()?.textContent ?? "";
const text = () => view!.container.textContent ?? "";
const click = async (name: string) => {
  act(() => button(dialog() ?? view!.container, name).click());
  await settle();
};
const has = (name: string) => [...dialog()!.querySelectorAll("button")].some((b) => b.textContent?.trim() === name);
const box = (label: string) => field(dialog()!, label) as HTMLInputElement;
const type = async (label: string, value: string) => {
  act(() => typeInto(box(label), value));
  await settle();
};
const scanned = async (code: string) => {
  scan(code);
  await settle();
};
const pressed = (name: string) => button(dialog()!, name).getAttribute("aria-pressed") === "true";
const lines = () => [...view!.container.querySelectorAll("li[data-line]")].map((li) => li.getAttribute("aria-label"));
const save = () => click("Save bill");
const customer = async (phone: string, name?: string) => {
  await click(has("Add customer") ? "Add customer" : "Add customer or udhaar");
  await type("Phone number", phone);
  if (name !== undefined) await type("Customer name", name);
};

describe("paying", () => {
  it("takes all in cash with two presses, shows the change and starts a new bill", async () => {
    const { bills } = await open();
    await click("Split or give change");
    expect(said()).toContain("₹45");
    expect(pressed("Cash")).toBe(true);
    await type("Cash received", "100");
    expect(said()).toContain("Give back ₹55");
    await save();
    expect(bills()[0]!.body).toMatchObject({ payments: { cash: "45.00" }, cashReceived: "100.00", seenTotal: "45.00" });
    expect(said()).toContain("MN/N2627/0007");
    expect(said()).toContain("₹55");
    expect(lines()).toEqual([]);
    expect(document.activeElement?.textContent).toBe("New bill");
    await click("New bill");
    expect(dialog()).toBeNull();
  });

  it("opens on the method used last on this device", async () => {
    await open();
    await click("Split or give change");
    await click("UPI");
    await save();
    await click("New bill");
    await scanned("HINGE");
    await click("Split or give change");
    expect(pressed("UPI")).toBe(true);
  });

  it("gives a second method the rest", async () => {
    const { bills } = await open();
    await click("Split or give change");
    await click("Split or pay part");
    await click("Add UPI");
    await type("Cash amount", "20");
    expect(box("UPI amount").value).toBe("25");
    await save();
    expect(bills()[0]!.body!.payments).toEqual({ cash: "20.00", upi: "25.00" });
  });

  it("refuses amounts that add up to more than the total", async () => {
    const { bills } = await open();
    await click("Split or give change");
    await click("Split or pay part");
    await type("Cash amount", "60");
    expect(said()).toContain("₹15 more than the total");
    await save();
    expect(bills()).toEqual([]);
  });

  it("needs a name as well as a number for udhaar", async () => {
    await open();
    await click("Split or give change");
    await customer("9876543210");
    expect(has("Udhaar")).toBe(false);
    await type("Customer name", "Ravi");
    expect(has("Udhaar")).toBe(true);
  });

  it("offers to let a missing part go or put it on udhaar, neither chosen, each with its right", async () => {
    const { bills } = await open();
    await click("Split or give change");
    await click("Split or pay part");
    await type("Cash amount", "40");
    expect(said()).toContain("₹5 is not paid");
    expect(has("Put on udhaar")).toBe(false);
    await save();
    expect(bills()).toEqual([]);
    expect(said()).toContain("₹5 is still to be paid");
    await customer("9876543210", "Ravi");
    expect(has("Put on udhaar")).toBe(true);
    await click("Let it go");
    await save();
    expect(bills()[0]!.body).toMatchObject({ payments: { cash: "40.00" }, letGo: { note: "" } });
  });

  it("puts the missing part on udhaar", async () => {
    const { bills } = await open();
    await click("Split or give change");
    await click("Split or pay part");
    await type("Cash amount", "40");
    await customer("9876543210", "Ravi");
    await click("Put on udhaar");
    await save();
    expect(bills()[0]!.body!.payments).toEqual({ cash: "40.00", udhaar: "5.00" });
    expect(bills()[0]!.body!.letGo).toBeUndefined();
  });

  it("offers neither without the right", async () => {
    await open({ permissions: ["bill.create"] });
    await click("Split or give change");
    await click("Split or pay part");
    await type("Cash amount", "40");
    await customer("9876543210", "Ravi");
    expect(has("Let it go")).toBe(false);
    expect(has("Put on udhaar")).toBe(false);
    expect(has("Udhaar")).toBe(false);
  });

  it("refuses an amount of 8 digits, and ignores a scan made while the dialog is open", async () => {
    const { bills, sent } = await open();
    await click("Split or give change");
    await type("Cash received", "89010012");
    expect(said()).toContain("barcode");
    await save();
    expect(bills()).toEqual([]);
    await type("Cash received", "");
    const before = sent.length;
    // With a button in focus.
    button(dialog()!, "Save bill").focus();
    await scanned("8901030");
    // With the cash box in focus, at a scanner's speed.
    act(() => box("Cash received").focus());
    await scanned("8901030");
    expect(box("Cash received").value).toBe("");
    expect(sent.slice(before)).toEqual([]);
    expect(lines()).toEqual(["Hinge"]);
    expect(bills()).toEqual([]);
  });

  it("does not pay on Enter in an amount", async () => {
    const { bills } = await open();
    await click("Split or give change");
    act(() => box("Cash received").focus());
    key("Enter");
    await settle();
    expect(bills()).toEqual([]);
    expect(document.activeElement).toBe(button(dialog()!, "Save bill"));
  });

  it("needs no method for a bill of nothing", async () => {
    const { bills } = await open({ permissions: ["bill.create", "bill.discount"] });
    await click("Add discount on the bill");
    act(() => typeInto(field(view!.container, "Discount on the bill") as HTMLInputElement, "100"));
    await click("Split or give change");
    await save();
    expect(bills()[0]!.body!.payments).toEqual({});
  });

  it("asks for no customer for Udhaar on a bill that comes to nothing", async () => {
    await open({ permissions: ["bill.create", "bill.discount", "credit.give"] });
    await click("Add discount on the bill");
    act(() => typeInto(field(view!.container, "Discount on the bill") as HTMLInputElement, "100"));
    await settle();
    act(() => button(view!.container, "Udhaar").click());
    await settle();
    expect(said()).not.toContain("Udhaar needs");
  });

  it("starts the next bill with an item scanned while the finished one is shown", async () => {
    await open();
    await click("Split or give change");
    await save();
    await scanned("HINGE");
    expect(dialog()).toBeNull();
    expect(lines()).toEqual(["Hinge"]);
  });
});

describe("in the bill's place", () => {
  const quick = () => [...(dialog()!.querySelector('[aria-label="Round amounts"]')?.querySelectorAll("button") ?? [])];
  const strip = () => [...dialog()!.querySelectorAll(".bg-ink.text-panel")].map((e) => e.textContent);
  // The sheet over the bill's place, in a layer over the whole page.
  const placed = () => {
    expect(dialog()!.getAttribute("aria-modal")).toBe("true");
    expect(dialog()!.className).toContain("lg:w-[var(--bill-w)]");
    expect(dialog()!.className).toContain("bill-panel");
    expect(dialog()!.parentElement!.className).toContain("fixed inset-0");
  };

  it("offers round amounts for cash; a tap fills Cash received and saves nothing", async () => {
    const { bills } = await open();
    await click("Split or give change");
    expect(quick().map((b) => b.textContent)).toEqual(["₹100", "₹500", "₹2,000"]);
    expect(quick().every((b) => b.className.includes("min-h-[50px]"))).toBe(true);
    await click("₹500");
    expect(box("Cash received").value).toBe("500");
    expect(quick()[1]!.getAttribute("aria-pressed")).toBe("true");
    expect(bills()).toEqual([]);
    await click("UPI");
    expect(quick()).toEqual([]);
  });

  it("offers none where nothing is to be paid", async () => {
    await open({ permissions: ["bill.create", "bill.discount"] });
    await click("Add discount on the bill");
    act(() => typeInto(field(view!.container, "Discount on the bill") as HTMLInputElement, "100"));
    await click("Split or give change");
    expect(quick()).toEqual([]);
  });

  it("shows the same Give back while paying and after saving, on a dark strip", async () => {
    await open();
    await click("Split or give change");
    placed();
    await type("Cash received", "100");
    expect(strip()).toContain("Give back ₹55");
    await save();
    placed();
    expect(strip()).toContain("Give back ₹55");
  });

  it("lets nothing onto the bill from the page behind", async () => {
    const { sent } = await open();
    await click("Split or give change");
    placed();
    const before = sent.length;
    // Typing does not reach the scan box, and a scan adds nothing.
    act(() => dialog()!.focus());
    key("h");
    expect(dialog()!.contains(document.activeElement)).toBe(true);
    await scanned("HINGE");
    // Tab goes round inside the payment.
    const inside = [...dialog()!.querySelectorAll<HTMLElement>("button, input")];
    act(() => inside.at(-1)!.focus());
    key("Tab");
    expect(document.activeElement).toBe(inside[0]);
    expect(sent.slice(before)).toEqual([]);
    expect(lines()).toEqual(["Hinge"]);
    key("Escape");
    await settle();
    expect(dialog()).toBeNull();
  });

  it("marks udhaar yellow when it is chosen", async () => {
    await open();
    await click("Split or give change");
    await customer("9876543210", "Ravi");
    await click("Udhaar");
    expect(button(dialog()!, "Udhaar").className).toContain("bg-warn-bg");
    expect(button(dialog()!, "Cash").className).not.toContain("bg-warn-bg");
  });

  it("keeps the save button above the phone's keyboard", async () => {
    const viewport = Object.assign(new EventTarget(), { height: window.innerHeight, offsetTop: 0, scale: 1 });
    vi.stubGlobal("visualViewport", viewport);
    await open();
    await click("Split or give change");
    const foot = () => button(dialog()!, "Save bill").parentElement!;
    expect(foot().style.bottom).toBe("");
    act(() => {
      viewport.height = window.innerHeight - 300;
      viewport.dispatchEvent(new Event("resize"));
    });
    // 20 px of the panel's padding lie under the foot.
    expect(foot().style.bottom).toBe("280px");
  });

  // A mouse or finger click carries a count in `detail`; a keyboard's click carries 0.
  const pointer = async (name: string) => {
    act(() => void button(dialog()!, name).dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 })));
    await settle();
  };
  const later = () => {
    const now = Date.now();
    vi.spyOn(Date, "now").mockReturnValue(now + 600);
  };

  it("takes no pointer click on Save bill or New bill just after they appear", async () => {
    const { bills } = await open();
    await click("Split or give change");
    await pointer("Save bill");
    expect(bills()).toEqual([]);
    later();
    await pointer("Save bill");
    expect(bills()).toHaveLength(1);
    await pointer("New bill");
    expect(said()).toContain("MN/N2627/0007");
    later();
    await pointer("New bill");
    expect(dialog()).toBeNull();
  });

  it("takes a keyboard click on them at once", async () => {
    const { bills } = await open();
    await click("Split or give change");
    await save();
    expect(bills()).toHaveLength(1);
    await click("New bill");
    expect(dialog()).toBeNull();
  });

  it("leaves room under a field for the foot", async () => {
    await open();
    await click("Split or give change");
    expect(dialog()!.querySelector("form")!.className).toContain("[&_input]:scroll-mb-28");
  });

  it("opens locked, in the bill's place, after a reload with no answer", async () => {
    extra["POST /bills"] = () => down();
    await open();
    await click("Split or give change");
    await save();
    view!.unmount();
    useBills.setState({ bills: {} });
    useSend.setState({ byKey: {} });
    await open({ items: [] });
    await click("Open payment");
    placed();
    expect(has("Try again")).toBe(true);
    expect(has("Save bill")).toBe(false);
    expect(has("Cash")).toBe(false);
    expect(quick()).toEqual([]);
  });
});

describe("the customer", () => {
  const found = () => json(200, { customer: { id: vid(9), name: "Ravi Kumar", balance: "300.00", limitLeft: "100.00" } });

  it("is found by any way of writing the number; the stored name stays", async () => {
    extra["POST /customers/lookup"] = found;
    const { sent, bills } = await open();
    await click("Split or give change");
    await customer("+91 98765 43210");
    expect(sent.find((s) => s.path === "/customers/lookup")!.body).toEqual({ phone: "9876543210" });
    expect(said()).toContain("Ravi Kumar");
    expect(said()).toContain("Owes ₹300 now");
    expect(said()).toContain("Limit left: ₹100");
    expect(() => box("Customer name")).toThrow();
    await click("Udhaar");
    expect(said()).toContain("Will owe ₹345");
    await save();
    expect(bills()[0]!.body!.customer).toMatchObject({ phone: "9876543210", name: "Ravi Kumar" });
  });

  it("offers the credit the shop holds", async () => {
    extra["POST /customers/lookup"] = json(200, { customer: { id: vid(9), name: "Ravi", balance: "-20.00", limitLeft: null } });
    const { bills } = await open();
    await click("Split or give change");
    await customer("9876543210");
    expect(said()).toContain("Credit ₹20");
    await click("Use credit ₹20");
    await click("Add Cash");
    await save();
    expect(bills()[0]!.body!.payments).toEqual({ credit: "20.00", cash: "25.00" });
  });

  it("keeps the newest number's answer", async () => {
    const slow = held();
    let n = 0;
    extra["POST /customers/lookup"] = () => (n++ === 0 ? slow.answer : found());
    await open();
    await click("Split or give change");
    await customer("9876500000");
    await type("Phone number", "9876543210");
    await slow.release(json(200, { customer: { id: vid(8), name: "Old Person", balance: "0.00", limitLeft: null } }));
    await settle();
    expect(said()).toContain("Ravi Kumar");
    expect(said()).not.toContain("Old Person");
  });

  it("drops the found name with the number it came from", async () => {
    extra["POST /customers/lookup"] = found;
    await open();
    await click("Split or give change");
    await customer("9876543210");
    expect(said()).toContain("Ravi Kumar");
    expect(() => box("Customer name")).toThrow();
    extra["POST /customers/lookup"] = json(200, { customer: null });
    await type("Phone number", "9000000000");
    expect(box("Customer name").value).toBe("");
  });

  it("stays on the bill when the dialog is closed", async () => {
    await open();
    await click("Split or give change");
    await customer("9876543210", "Ravi");
    key("Escape");
    await settle();
    expect(text()).toContain("Ravi");
    expect(text()).not.toContain("Customer: Ravi");
    await click("Split or give change");
    expect(box("Phone number").value).toBe("9876543210");
  });

  it("asks what a large GST invoice needs", async () => {
    extra["POST /bills"] = refusal("VALIDATION", { required: ["name", "address"] }, "A GST invoice of 50,000 or more needs the customer's name and address.");
    await open({ branches: GST, items: ["GOLD"] });
    await click("Split or give change");
    await save();
    expect(said()).toContain("needs the customer's name and address");
    expect(box("Address").getAttribute("aria-invalid")).toBe("true");
    expect(box("Customer name").getAttribute("aria-invalid")).toBe("true");
  });

  it.each([
    ["a GST invoice", GST],
    ["a bill of supply", [branchRow({ id: B1, name: "Main", code: "MN", gstin: "29ABCDE1234F1Z5", gstStateCode: "29", gstScheme: "composition" })]],
  ])("asks name and address as soon as a GSTIN is typed on %s, and sends the address", async (_, branches) => {
    const { bills } = await open({ branches });
    await click("Split or give change");
    await click(has("Add customer") ? "Add customer" : "Add customer or udhaar");
    expect(box("Address").getAttribute("aria-invalid")).toBeNull();
    await type("Customer GSTIN", "29ABCDE1234F1Z5");
    expect(box("Address").getAttribute("aria-invalid")).toBe("true");
    expect(box("Customer name").getAttribute("aria-invalid")).toBe("true");
    expect(bills()).toHaveLength(0);
    await type("Customer name", "Meena Traders");
    await type("Address", "2 Hill Road");
    expect(box("Address").getAttribute("aria-invalid")).toBeNull();
    expect(box("Customer name").getAttribute("aria-invalid")).toBeNull();
    await save();
    expect(bills()[0]!.body!.customer).toMatchObject({ name: "Meena Traders", address: "2 Hill Road", gstin: "29ABCDE1234F1Z5" });
  });

  it("starts the place of supply at the branch's state, follows the GSTIN, and names states", async () => {
    const { bills } = await open({ branches: GST });
    await click("Split or give change");
    await click(has("Add customer") ? "Add customer" : "Add customer or udhaar");
    const place = () => box("Place of supply") as unknown as HTMLSelectElement;
    expect(place().value).toBe("29");
    await type("Customer GSTIN", "27ABCDE1234F1Z5");
    expect(place().value).toBe("27");
    expect(place().selectedOptions[0]!.textContent).toBe("27 Maharashtra");
    await save();
    expect(bills()[0]!.body!.customer).toMatchObject({ gstin: "27ABCDE1234F1Z5", placeOfSupply: "" });
  });
});

describe("a scan with the place of supply in focus", () => {
  // What the browser does when typed letters match an option.
  const typeAhead = (select: HTMLSelectElement, value: string) =>
    act(() => {
      select.value = value;
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
  const place = async () => {
    await open({ branches: GST });
    await click("Split or give change");
    await click(has("Add customer") ? "Add customer" : "Add customer or udhaar");
    const select = box("Place of supply") as unknown as HTMLSelectElement;
    act(() => select.focus());
    return select;
  };

  it("does not change the state, and says that something was scanned", async () => {
    const select = await place();
    key("2", 1000);
    key("7");
    typeAhead(select, "27");
    for (const k of "00000000017") key(k);
    key("Enter");
    await settle();
    expect(select.value).toBe("29");
    expect(said()).toContain("A barcode was scanned and not added.");
  });

  it("takes a state chosen by typing its name", async () => {
    const select = await place();
    for (const k of "Mah") key(k, 200);
    typeAhead(select, "27");
    await settle();
    expect(select.value).toBe("27");
    expect(said()).not.toContain("barcode was scanned");
  });
});

describe("the right to give discounts taken away", () => {
  const cashier: PermissionKey[] = ["bill.create"];
  const giver: PermissionKey[] = ["bill.create", "bill.discount"];
  const NOTE = "The discounts were taken off: you can't give discounts.";
  // The session's new copy, as the server layout passes it down after a refresh.
  const become = async (permissions: PermissionKey[]) => {
    view!.rerender(
      <SessionProvider me={makeMe({ role: "Staff", permissions })}>
        <Billing />
      </SessionProvider>,
    );
    await settle();
  };
  const cart = () => Object.values(useBills.getState().bills)[0]!;
  const discount = async () => {
    await click("Add discount on the bill");
    await type_("Discount on the bill", "10");
  };
  const type_ = async (label: string, value: string) => {
    act(() => typeInto(field(view!.container, label) as HTMLInputElement, value));
    await settle();
  };

  it("takes them off the open payment and says so", async () => {
    const { bills } = await open({ permissions: giver });
    await discount();
    await click("Split or give change");
    await become(cashier);
    expect(cart().discount).toBeNull();
    expect(said()).toContain(NOTE);
    // The total is another one, so the way of payment is chosen again.
    await click("Cash");
    await save();
    expect(bills()[0]!.body!.discount).toBeNull();
  });

  it("does not leave the server's words to remove a discount that is gone", async () => {
    extra["POST /bills"] = refusal("FORBIDDEN", {}, "You don't have permission to give discounts. Remove the discount, or ask the owner to allow it.");
    await open({ permissions: giver });
    await discount();
    await click("Split or give change");
    await save();
    await become(cashier);
    expect(cart().discount).toBeNull();
    expect(said()).toContain(NOTE);
    expect(said()).not.toContain("Remove the discount");
  });

  it("leaves an unanswered payment as it was sent, and takes them off once it is refused", async () => {
    let calls = 0;
    extra["POST /bills"] = () => (calls++ === 0 ? down() : refusal("PRICE_CHANGED"));
    const { bills } = await open({ permissions: giver });
    await discount();
    await click("Split or give change");
    await save();
    await become(cashier);
    expect(cart().discount).not.toBeNull();
    expect(text()).not.toContain(NOTE);
    await click("Try again");
    expect(bills()[1]!.body).toEqual(bills()[0]!.body);
    expect(cart().discount).toBeNull();
  });
});

describe("trouble", () => {
  it("sends once when pressed twice", async () => {
    const slow = held();
    extra["POST /bills"] = () => slow.answer;
    const { bills } = await open();
    await click("Split or give change");
    act(() => {
      button(dialog()!, "Save bill").click();
      button(dialog()!, "Save bill").click();
    });
    await settle();
    expect(bills()).toHaveLength(1);
    await slow.release(json(201, made));
    await settle();
    expect(lines()).toEqual([]);
  });

  it("waits for a scanned item before taking payment", async () => {
    const slow = held();
    await open();
    extra["GET /billing/scan"] = () => slow.answer;
    await scanned("GOLD");
    await click("Split or give change");
    expect(dialog()).toBeNull();
    expect(text()).toContain("still being looked up");
    await slow.release(json(200, { product: gold, variantId: vid(5) }));
  });

  it("asks before the page is left, when this device could not keep the sent bill", async () => {
    extra["POST /bills"] = () => down();
    await open();
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("full", "QuotaExceededError");
    });
    await click("Split or give change");
    await save();
    expect(said()).toContain("Don't close or reload");
    const leaving = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(leaving);
    expect(leaving.defaultPrevented).toBe(true);
  });

  it("freezes after a lost answer, repeats the same request, and warns on closing", async () => {
    extra["POST /bills"] = () => down();
    const { bills } = await open();
    await click("Split or give change");
    await save();
    expect(said()).toContain("may or may not have been saved");
    expect(dialog()!.querySelector("input")).toBeNull();
    // The buttons with the word, not the cross in the corner.
    const close = async () => {
      act(() => [...dialog()!.querySelectorAll("button")].filter((b) => b.textContent === "Close").at(-1)!.click());
      await settle();
    };
    await close();
    expect(said()).toContain("The bill may have been saved. Check Bills");
    await close();
    expect(dialog()).toBeNull();
    // The bill cannot change, and cannot be paid anew.
    await scanned("HINGE");
    expect((field(view!.container, "Quantity of Hinge") as HTMLInputElement).value).toBe("1");
    expect(text()).toContain("Hinge was not added");
    expect(text()).toContain("got no answer");
    extra["POST /bills"] = json(201, made);
    await click("Open payment");
    await click("Try again");
    expect(bills()).toHaveLength(2);
    expect(bills()[1]!.body).toEqual(bills()[0]!.body);
    expect(said()).toContain("MN/N2627/0007");
    expect(lines()).toEqual([]);
  });

  it("offers Try again after a reload, with the same key and body", async () => {
    extra["POST /bills"] = () => down();
    const first = await open();
    await click("Split or give change");
    await save();
    const body = first.bills()[0]!.body;
    view!.unmount();
    useBills.setState({ bills: {} });
    useSend.setState({ byKey: {} });
    extra["POST /bills"] = json(201, made);
    const again = await open({ items: [] });
    expect(text()).toContain("got no answer");
    await click("Open payment");
    await click("Try again");
    expect(again.bills()[0]!.body).toEqual(body);
    expect(lines()).toEqual([]);
  });

  it("keeps the sent bill as it was when prices read before arrive late", async () => {
    await open();
    view!.unmount();
    useBills.setState({ bills: {} });
    const slow = held();
    extra["POST /billing/lines"] = () => slow.answer;
    extra["POST /bills"] = () => down();
    await open({ items: [] });
    await click("Split or give change");
    await save();
    await slow.release(json(200, { items: [bp(2, { name: "Hinge" }, { price: "50.00" })] }));
    await settle();
    expect(view!.container.querySelector('[data-testid="total"]')!.textContent).toBe("₹45");
  });

  it("treats BUSY as unknown, and a refusal that cannot tell keeps the request", async () => {
    extra["POST /bills"] = apiError(503, "BUSY", "Vyom is busy right now.");
    const { bills } = await open();
    await click("Split or give change");
    await save();
    expect(said()).toContain("Vyom is busy");
    extra["POST /bills"] = apiError(409, "BRANCH_CLOSED", "This branch is closed.");
    await click("Try again");
    expect(said()).toContain("This branch is closed.");
    expect(has("Try again")).toBe(true);
    expect(has("Save bill")).toBe(false);
    // The way out, after looking in Bills.
    await click("Remove this bill");
    await click("Yes, remove it");
    expect(lines()).toEqual([]);
    expect(bills()).toHaveLength(2);
  });

  it("uses a new key after a refusal that saved nothing", async () => {
    extra["POST /bills"] = apiError(409, "BRANCH_CLOSED", "This branch is closed.");
    const { bills } = await open();
    await click("Split or give change");
    await click("UPI");
    await save();
    expect(said()).toContain("This branch is closed.");
    expect(pressed("UPI")).toBe(true);
    await save();
    expect(bills()[1]!.body!.requestKey).not.toBe(bills()[0]!.body!.requestKey);
  });

  it("shows a changed price old and new, keeps the method, and pays only after new presses", async () => {
    extra["POST /bills"] = refusal("PRICE_CHANGED", { lines: [], gone: [], total: "50.00" }, "Something on this bill changed.");
    const { bills } = await open();
    await click("Split or give change");
    await click("UPI");
    extra["POST /billing/lines"] = lineAnswer([bp(2, { name: "Hinge" }, { price: "50.00" })]);
    await save();
    expect(said()).toContain("Hinge: the price was ₹45, now ₹50.");
    expect(said()).toContain("The total was ₹45, now ₹50");
    expect(bills()).toHaveLength(1);
    extra["POST /bills"] = json(201, made);
    await save();
    expect(bills()).toHaveLength(1);
    expect(said()).toContain("Choose how ₹50 is paid");
    await click("UPI");
    await save();
    expect(bills()[1]!.body).toMatchObject({ payments: { upi: "50.00" }, seenTotal: "50.00" });
  });

  it("names lines that are gone and removes them only when the person agrees", async () => {
    extra["POST /bills"] = refusal("PRICE_CHANGED", { lines: [], gone: [0], total: "60000.00" });
    await open({ items: ["HINGE", "GOLD"] });
    await click("Split or give change");
    extra["POST /billing/lines"] = lineAnswer([gold]);
    await save();
    expect(said()).toContain("No longer sold as on this bill: Hinge");
    expect(lines()).toEqual(["Hinge", "Gold ring"]);
    await click("Take it off the bill");
    expect(lines()).toEqual(["Gold ring"]);
  });

  it("takes HSN codes from someone who may edit items", async () => {
    extra["POST /bills"] = refusal("HSN_MISSING", { products: [{ id: hinge.id, name: "Hinge", lines: [0] }] });
    extra["PATCH /products/:id/hsn"] = new Response(null, { status: 204 });
    const { sent, bills } = await open({ branches: GST });
    await click("Split or give change");
    await save();
    await type("HSN code of Hinge", "8302");
    await click("Save HSN codes");
    expect(sent.find((s) => s.method === "PATCH")).toMatchObject({ path: `/products/${hinge.id}/hsn`, body: { hsn: "8302" } });
    extra["POST /bills"] = json(201, made);
    await save();
    expect(bills()).toHaveLength(2);
  });

  it("only names them for others", async () => {
    extra["POST /bills"] = refusal("HSN_MISSING", { products: [{ id: hinge.id, name: "Hinge", lines: [0] }] });
    await open({ branches: GST, permissions: ["bill.create"] });
    await click("Split or give change");
    await save();
    expect(said()).toContain("Hinge");
    expect(() => box("HSN code of Hinge")).toThrow();
  });

  it("points a stock refusal at its line", async () => {
    extra["POST /bills"] = refusal("NOT_ENOUGH_STOCK", { lines: [{ line: 0, message: "Only 0 pcs left." }] });
    await open();
    await click("Split or give change");
    await save();
    expect(said()).toContain("Line 1, Hinge: Only 0 pcs left.");
    expect(lines()).toEqual(["Hinge"]);
  });

  it("warns at once when udhaar would pass the limit", async () => {
    extra["POST /customers/lookup"] = json(200, { customer: { id: vid(9), name: "Ravi", balance: "0.00", limitLeft: "40.00" } });
    const { bills } = await open();
    await click("Split or give change");
    await customer("9876543210");
    await click("Udhaar");
    expect(said()).toContain("Only ₹40 more can go on this customer's udhaar.");
    await save();
    expect(bills()).toEqual([]);
  });

  it("turns a smaller amount handed over into a part payment", async () => {
    const { bills } = await open();
    await click("Split or give change");
    await type("Cash received", "40");
    await save();
    expect(bills()).toEqual([]);
    await click("Only ₹40 was paid");
    await click("Let it go");
    await save();
    expect(bills()[0]!.body).toMatchObject({ payments: { cash: "40.00" }, letGo: { note: "" } });
  });

  it("does not repeat a request that someone else sent, or one too old for its key", async () => {
    extra["POST /bills"] = () => down();
    const first = await open();
    await click("Split or give change");
    await save();
    const where = `vyom-bill:v1:${first.me.shop.id}:${B1}`;
    for (const change of [{ userId: "someone-else", userName: "Asha" }, { at: Date.now() - 7 * 86_400_000 }]) {
      view!.unmount();
      const stored = JSON.parse(localStorage.getItem(where)!);
      const pending = { ...stored.current.pending };
      Object.assign(stored.current.pending, change);
      localStorage.setItem(where, JSON.stringify(stored));
      useBills.setState({ bills: {} });
      useSend.setState({ byKey: {} });
      await open({ items: [] });
      await click("Open payment");
      expect(has("Try again")).toBe(false);
      expect(has("Remove this bill")).toBe(true);
      key("Escape");
      await settle();
      stored.current.pending = pending;
      localStorage.setItem(where, JSON.stringify(stored));
    }
  });

  it("follows what another tab stored", async () => {
    const { me } = await open();
    const where = `vyom-bill:v1:${me.shop.id}:${B1}`;
    const stored = JSON.parse(localStorage.getItem(where)!);
    stored.current.lines = [];
    localStorage.setItem(where, JSON.stringify(stored));
    act(() => void window.dispatchEvent(new StorageEvent("storage", { key: where })));
    expect(lines()).toEqual([]);
  });

  it("keeps the bill when the session has ended", async () => {
    extra["POST /bills"] = apiError(401, "UNAUTHENTICATED", "Please log in to continue.");
    await open();
    await click("Split or give change");
    await save();
    expect(lines()).toEqual(["Hinge"]);
    expect(text()).not.toContain("got no answer");
  });

  it("clears the bill once when the page is left while saving, and shows it on return", async () => {
    const slow = held();
    extra["POST /bills"] = () => slow.answer;
    const { me } = await open();
    await click("Split or give change");
    await save();
    switchBranch(B2, me.shop.id);
    await settle();
    await slow.release(json(201, made));
    await settle();
    await scanned("GOLD");
    switchBranch(B1, me.shop.id);
    await settle();
    expect(said()).toContain("MN/N2627/0007");
    expect(lines()).toEqual([]);
  });

  it("names the scans still waiting when the branch changes", async () => {
    const slow = held();
    extra["GET /billing/scan"] = () => slow.answer;
    const { me } = await open({ items: [] });
    scan("HINGE");
    scan("GOLD");
    await settle();
    switchBranch(B2, me.shop.id);
    await settle();
    await slow.release(json(200, { product: hinge, variantId: vid(2) }));
    await settle();
    expect(text()).toContain("GOLD");
    expect(text()).toContain("wasn't added");
  });

  it("uses the kind of bill the cart shows", async () => {
    const { bills } = await open({ branches: GST });
    act(() => choice(view!.container, "Normal bill").click());
    await click("Split or give change");
    await save();
    expect(bills()[0]!.body!.kind).toBe("normal");
  });
});

describe("another tab", () => {
  type Stored = { current: { lines: unknown[]; pending?: unknown; customer: unknown; discount: unknown; kind: unknown } };
  const keyFor = (shopId: string, branch = B1) => `vyom-bill:v1:${shopId}:${branch}`;
  const storedBill = (key: string) => (JSON.parse(localStorage.getItem(key)!) as Stored).current;
  // What the other tab does: it writes storage, and the browser tells this one unless `quietly`.
  const elsewhere = (key: string, change: (current: Stored["current"]) => void, quietly = false) => {
    const data = JSON.parse(localStorage.getItem(key)!) as Stored;
    change(data.current);
    localStorage.setItem(key, JSON.stringify(data));
    if (!quietly) act(() => void window.dispatchEvent(new StorageEvent("storage", { key })));
  };
  const sold = (c: Stored["current"]) => void (c.lines = []);
  const unanswered = (c: Stored["current"]) =>
    void (c.pending = { at: Date.now(), userId: "someone", userName: "Meena", body: { requestKey: crypto.randomUUID(), payments: { cash: "45.00" }, seenTotal: "45.00", customer: null } });

  const leaveAndReturn = async (me: Parameters<typeof renderStock>[1], meanwhile: () => void) => {
    view!.unmount();
    meanwhile();
    view = renderStock(<Billing />, me);
    await settle();
  };

  for (const quietly of [false, true]) {
    const how = quietly ? "with no event" : "with its event";

    it(`does not bring back a bill sold while the screen was away, ${how}`, async () => {
      const { me } = await open();
      const key = keyFor(me.shop.id);
      await leaveAndReturn(me, () => elsewhere(key, sold, quietly));
      expect(lines()).toEqual([]);
      expect(storedBill(key).lines).toEqual([]);
    });

    it(`keeps an unanswered payment made while the screen was away, ${how}`, async () => {
      const { me } = await open();
      const key = keyFor(me.shop.id);
      await leaveAndReturn(me, () => elsewhere(key, unanswered, quietly));
      expect(storedBill(key).pending).toMatchObject({ userName: "Meena" });
      expect(text()).toContain("got no answer");
    });
  }

  it("reads the bill of a branch that was not shown", async () => {
    const { me } = await open();
    const key = keyFor(me.shop.id);
    switchBranch(B2, me.shop.id);
    await settle();
    elsewhere(key, sold);
    switchBranch(B1, me.shop.id);
    await settle();
    expect(lines()).toEqual([]);
    expect(storedBill(key).lines).toEqual([]);
  });

  for (const [what, change] of [["sold", sold], ["paid with no answer", unanswered]] as const) {
    it(`sends nothing when the bill was ${what} elsewhere since it was shown`, async () => {
      const { me, bills } = await open();
      const key = keyFor(me.shop.id);
      await click("Split or give change");
      elsewhere(key, change, true);
      const before = localStorage.getItem(key);
      await save();
      expect(bills()).toEqual([]);
      expect(said()).toContain("changed or paid in another tab");
      expect(localStorage.getItem(key)).toBe(before);
    });
  }

  it("does not repeat a request that another tab has since settled", async () => {
    extra["POST /bills"] = () => down();
    const { me, bills } = await open();
    await click("Split or give change");
    await save();
    elsewhere(keyFor(me.shop.id), (c) => void ((c.lines = []), (c.pending = null)), true);
    await click("Try again");
    expect(bills()).toHaveLength(1);
    expect(said()).toContain("changed or paid in another tab");
  });

  it("does not hold a bill that was sold elsewhere", async () => {
    const { me } = await open();
    const key = keyFor(me.shop.id);
    elsewhere(key, sold, true);
    await click("Hold");
    expect(JSON.parse(localStorage.getItem(key)!).held).toEqual([]);
    expect(lines()).toEqual([]);
  });

  const full = () => {
    throw new DOMException("full", "QuotaExceededError");
  };

  it("removes the stored bill when a sold one can't be written over", async () => {
    const { me } = await open();
    const key = keyFor(me.shop.id);
    await click("Split or give change");
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(full);
    await save();
    expect(said()).toContain("MN/N2627/0007");
    expect(said()).not.toContain("come back");
    expect(localStorage.getItem(key)).toBeNull();
  });

  it("says so when a sold bill can neither be written over nor removed", async () => {
    await open();
    await click("Split or give change");
    await type("Cash received", "100");
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(full);
    const remove = Storage.prototype.removeItem;
    vi.spyOn(Storage.prototype, "removeItem").mockImplementation(function (this: Storage, key: string) {
      if (key.startsWith("vyom-bill:")) full();
      remove.call(this, key);
    });
    await save();
    expect(said()).toContain("If it comes back after a reload, don't take payment for it again.");
    const alert = dialog()!.querySelector('[role="alert"]')!;
    expect(alert.previousElementSibling?.textContent).toBe("Give back ₹55");
    expect(lines()).toEqual([]);
  });
});

describe("one tap, the other checks and the way kept", () => {
  it("one tap is refused when the bill was changed in another tab since it was shown", async () => {
    const { bills } = await open();
    const key = Object.keys(useBills.getState().bills)[0]!;
    // Another tab changes the bill the screen shows, without the screen being told: its button still holds the old bill.
    useBills.getState().bills[key] = { ...useBills.getState().bills[key]!, lines: [] };
    act(() => button(view!.container, "Cash, take ₹45").click());
    await settle();
    expect(bills()).toHaveLength(0);
    expect(text()).toContain("This bill was changed or paid in another tab.");
  });

  it("the way the bill's button chose stays chosen when a refused price moves the total", async () => {
    extra["POST /billing/lines"] = lineAnswer([bp(2, { name: "Hinge" }, { price: "50.00" })]);
    extra["POST /bills"] = refusal("PRICE_CHANGED", { lines: [], gone: [], total: "50.00" }, "Something on this bill changed.");
    await open();
    act(() => button(view!.container, "UPI, take ₹45").click());
    await settle();
    expect(said()).toContain("The total was ₹45, now ₹50");
    expect(pressed("UPI")).toBe(true);
  });

  it("udhaar tapped for a named customer opens on udhaar, not on the way used last", async () => {
    localStorage.setItem(METHOD_KEY, "upi");
    await open({ permissions: ["bill.create", "credit.give"] });
    act(() => button(view!.container, "Add customer").click());
    await settle();
    await type("Phone number", "9876543210");
    await type("Customer name", "Ravi");
    key("Escape");
    await settle();
    act(() => button(view!.container, "Udhaar").click());
    await settle();
    expect(pressed("Udhaar")).toBe(true);
    expect(pressed("UPI")).toBe(false);
  });

  it("a hasty press on Save is refused for 600 ms from the moment the total moves, not from opening", async () => {
    let now = 1_000_000;
    vi.spyOn(Date, "now").mockImplementation(() => now);
    extra["POST /billing/lines"] = lineAnswer([bp(2, { name: "Hinge" }, { price: "50.00" })]);
    // The first press is refused with the new total; a press that gets through would be saved.
    let asked = 0;
    extra["POST /bills"] = () => (++asked === 1 ? refusal("PRICE_CHANGED", { lines: [], gone: [], total: "50.00" }, "Something on this bill changed.") : json(201, made));
    // A mouse click carries a count in `detail`, which is what the too-soon guard looks at.
    const mouse = async (name: string) => {
      act(() => void button(dialog()!, name).dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 })));
      await settle();
    };
    await open();
    await click("Split or give change");
    await click("Cash");
    // The dialog has been open a second when the total moves: the press on Save is refused, and the total is said.
    now += 1_000;
    await mouse("Save bill");
    expect(said()).toContain("The total was ₹45, now ₹50");
    // The way is chosen again, and Save is pressed 0 ms after the total moved: too soon, nothing is sent.
    await click("Cash");
    await mouse("Save bill");
    expect(asked).toBe(1);
    // 600 ms after it moved, the press goes through.
    now += 600;
    await mouse("Save bill");
    expect(asked).toBe(2);
  });
});

describe("the too-soon guard and prices that take time to read", () => {
  it("counts a press on Save from when the new total shows, not from the refusal", async () => {
    let now = 1_000_000;
    vi.spyOn(Date, "now").mockImplementation(() => now);
    const slow = held();
    extra["POST /billing/lines"] = () => slow.answer;
    let asked = 0;
    extra["POST /bills"] = () => (++asked === 1 ? refusal("PRICE_CHANGED", { lines: [], gone: [], total: "50.00" }, "Something on this bill changed.") : json(201, made));
    const mouse = async (name: string) => {
      act(() => void button(dialog()!, name).dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 })));
      await settle();
    };
    await open();
    await click("Split or give change");
    await click("Cash");
    now += 1_000;
    await mouse("Save bill");
    // The refusal came; the price is still being read, 700 ms.
    now += 700;
    await slow.release(json(200, { items: [bp(2, { name: "Hinge" }, { price: "50.00", packs: "100", barcode: "HINGE" })] }));
    expect(said()).toContain("₹50");
    // 100 ms after the new total showed: too soon, nothing is sent.
    now += 100;
    await click("Cash");
    await mouse("Save bill");
    expect(asked).toBe(1);
    now += 600;
    await mouse("Save bill");
    expect(asked).toBe(2);
  });
});

describe("a locked bill keeps the way that was sent", () => {
  it("chooses UPI again after Open payment and Try again, when the answer is a refusal", async () => {
    let calls = 0;
    extra["POST /bills"] = () => (calls++ === 0 ? down() : refusal("NOT_ENOUGH_STOCK", { lines: [{ line: 0, message: "Only 0 pcs left." }] }));
    await open();
    act(() => button(view!.container, "UPI, take ₹45").click());
    await settle();
    await click("Close");
    // The confirmation's Close is the last one: the first only asks.
    act(() => [...dialog()!.querySelectorAll("button")].filter((b) => b.textContent === "Close").at(-1)!.click());
    await settle();
    await click("Open payment");
    await click("Try again");
    expect(pressed("UPI")).toBe(true);
    expect(pressed("Cash")).toBe(false);
  });

  it("chooses UPI again after a reload too", async () => {
    extra["POST /bills"] = () => down();
    await open();
    act(() => button(view!.container, "UPI, take ₹45").click());
    await settle();
    view!.unmount();
    useBills.setState({ bills: {} });
    useSend.setState({ byKey: {} });
    extra["POST /bills"] = refusal("NOT_ENOUGH_STOCK", { lines: [{ line: 0, message: "Only 0 pcs left." }] });
    await open({ items: [] });
    await click("Open payment");
    await click("Try again");
    expect(pressed("UPI")).toBe(true);
    expect(pressed("Cash")).toBe(false);
  });

  it("says that an item scanned while the bill was being saved was not added", async () => {
    const slow = held();
    extra["POST /bills"] = () => slow.answer;
    await open();
    act(() => button(view!.container, "UPI, take ₹45").click());
    await settle();
    await scanned("8901030");
    await slow.release(json(201, made));
    await click("New bill");
    expect(text()).toContain("“8901030” was scanned while a bill was being saved, and not added. Scan it again.");
  });
});

describe("one tap to pay", () => {
  const cashTap = "Cash, take ₹45";

  it.each([
    ["Cash", "cash", "cash"],
    ["UPI", "upi", "UPI"],
    ["Card", "card", "card"],
  ] as const)("%s sends the whole bill at once, and the done screen shows it was paid so", async (name, method, label) => {
    extra["POST /bills"] = json(201, makeBill({ number: "MN/N2627/0008", lines: [{ price: "45" }], payments: [{ method, amount: "45.00" }] }));
    const { bills } = await open();
    act(() => button(view!.container, `${name}, take ₹45`).click());
    await settle();
    expect(bills()).toHaveLength(1);
    expect(bills()[0]!.body).toMatchObject({ kind: "normal", payments: { [method]: "45.00" }, seenTotal: "45.00", lines: [{ variantId: vid(2), qty: "1" }] });
    expect(text()).toContain("MN/N2627/0008");
    expect(text()).toContain(`Paid by ${label}`);
  });

  it("two quick taps make one bill", async () => {
    const { bills } = await open();
    act(() => {
      button(view!.container, cashTap).click();
      button(view!.container, "UPI, take ₹45").click();
    });
    await settle();
    expect(bills()).toHaveLength(1);
    expect(bills()[0]!.body!.payments).toEqual({ cash: "45.00" });
    // The second tap finds the bill being sent: the payment step shows it, and nothing says the bill was changed elsewhere.
    expect(dialog()).not.toBeNull();
    expect(text()).not.toContain("paid in another tab");
  });

  it("a customer on the bill opens the payment step instead of saving", async () => {
    const { bills } = await open();
    await click("Add customer");
    expect(document.activeElement).toBe(box("Phone number"));
    await type("Phone number", "9876543210");
    await type("Customer name", "Ravi");
    key("Escape");
    await settle();
    expect(dialog()).toBeNull();
    act(() => button(view!.container, "Cash, take ₹45").click());
    await settle();
    expect(bills()).toHaveLength(0);
    expect(dialog()).not.toBeNull();
    expect(pressed("Cash")).toBe(true);
  });

  it("opens the step for a bill of nothing, with no way chosen to save it", async () => {
    const free = bp(6, { name: "Free sample" }, { price: "0.00", barcode: "FREE" });
    const { bills } = await open({ items: [] });
    extra["GET /billing/scan"] = () => json(200, { product: free, variantId: free.variants[0]!.id });
    await scanned("FREE");
    await click("Cash, take ₹0");
    expect(bills()).toHaveLength(0);
    expect(dialog()).not.toBeNull();
  });

  it("a price the server refuses shows in the step, with the way kept", async () => {
    extra["POST /bills"] = refusal("PRICE_CHANGED", { lines: [], gone: [], total: "45.00" }, "Something on this bill changed.");
    const { bills } = await open();
    act(() => button(view!.container, "UPI, take ₹45").click());
    await settle();
    expect(bills()).toHaveLength(1);
    expect(said()).toContain("Something on this bill changed.");
    expect(pressed("UPI")).toBe(true);
  });

  it("is not taken while a scan is still being looked up", async () => {
    const slow = held();
    let n = 0;
    const { bills } = await open();
    extra["GET /billing/scan"] = (init, url) => (n++ === 0 ? slow.answer : scanRoute(init, url));
    scan("GOLD");
    await settle();
    act(() => button(view!.container, cashTap).click());
    await settle();
    expect(bills()).toHaveLength(0);
    expect(text()).toContain("A scanned item is still being looked up. Try again in a moment.");
    await slow.release(json(200, { product: gold, variantId: vid(5) }));
    await settle();
  });

  it("no answer from the server locks the bill, as the payment step does", async () => {
    extra["POST /bills"] = () => down();
    const { bills } = await open();
    act(() => button(view!.container, cashTap).click());
    await settle();
    expect(bills()).toHaveLength(1);
    expect(text()).toContain("may or may not have been saved");
    expect(view!.container.querySelector('button[aria-label="Udhaar"]')).toBeNull();
  });

  it("is not in the bill's buttons for udhaar without the right, and is there with it", async () => {
    await open({ permissions: ["bill.create"] });
    expect(view!.container.querySelector('button[aria-label="Udhaar"]')).toBeNull();
    view!.unmount();
    await open({ permissions: ["bill.create", "credit.give"] });
    expect(view!.container.querySelector('button[aria-label="Udhaar"]')).not.toBeNull();
  });

  it("udhaar opens the step on the phone field, and is chosen once the customer is named", async () => {
    const { bills } = await open({ permissions: ["bill.create", "credit.give"] });
    act(() => button(view!.container, "Udhaar").click());
    await settle();
    expect(bills()).toHaveLength(0);
    expect(document.activeElement).toBe(box("Phone number"));
    expect(has("Udhaar")).toBe(false);
    expect(said()).toContain("Udhaar needs the customer's phone number and name.");
    await type("Phone number", "9876543210");
    await type("Customer name", "Ravi");
    expect(pressed("Udhaar")).toBe(true);
    expect(said()).not.toContain("Udhaar needs");
  });

  it("udhaar tapped without a named customer chooses no way, and a press on Save sends nothing", async () => {
    const { bills } = await open({ permissions: ["bill.create", "credit.give"] });
    act(() => button(view!.container, "Udhaar").click());
    await settle();
    expect(pressed("Cash")).toBe(false);
    expect(pressed("UPI")).toBe(false);
    expect(pressed("Card")).toBe(false);
    await save();
    expect(bills()).toHaveLength(0);
  });

  it("udhaar is not chosen after the customer is named when another way was chosen meanwhile", async () => {
    const { bills } = await open({ permissions: ["bill.create", "credit.give"] });
    act(() => button(view!.container, "Udhaar").click());
    await settle();
    await click("Cash");
    expect(said()).not.toContain("Udhaar needs");
    await type("Phone number", "9876543210");
    await type("Customer name", "Ravi");
    expect(pressed("Cash")).toBe(true);
    await save();
    expect(bills()[0]!.body).toMatchObject({ payments: { cash: "45.00" } });
    expect(JSON.stringify(bills()[0]!.body)).not.toContain("udhaar");
  });
});

describe("an exchange after a bill whose Udhaar button was tapped", () => {
  it("does not put the difference on udhaar by itself when an even swap is refused with a new price", async () => {
    const BILL = "11111111-1111-4111-8111-111111111111";
    // The hinge that comes back was sold for ₹45, to a customer with an account.
    const stateWith = (swapPrice: string | null) =>
      returnState({
        lines: [returnLine(1, { name: "Hinge", unitName: "pcs", productId: hinge.id, variantId: vid(2), price: "45.00", swapPrice })],
        total: "45.00",
        standing: { open: "0.00", accountPaid: "0.00", counterPaid: "45.00", otherOpen: "0.00" },
        account: "live",
        customerName: "Ravi",
        customerPhone: "9876543210",
      });
    extra[`GET /bills/${BILL}/return`] = json(200, stateWith("45.00"));
    const { sent, me } = await open();
    const posts = () => sent.filter((s) => s.path === `/bills/${BILL}/exchange`);
    // Udhaar is tapped for an ordinary bill, and the payment step closed again.
    await click("Udhaar");
    await click("Close");
    // On the same screen an exchange starts; the same hinge goes out: an even swap.
    act(() => void startExchange({ shopId: me.shop.id, branchId: B1 }, { state: stateWith("45.00"), back: [{ lineNo: 1, qty: "1", sellable: true }], reason: "", outsideRules: false }));
    await settle();
    await scanned("HINGE");
    expect(text()).toContain("Nothing to pay or give");
    // The server refuses: the price is ₹50 now, and the swap no longer goes at what was paid.
    extra[`GET /bills/${BILL}/return`] = json(200, stateWith(null));
    extra["POST /billing/lines"] = lineAnswer([bp(2, { name: "Hinge" }, { price: "50.00", packs: "100", barcode: "HINGE" })]);
    extra[`POST /bills/${BILL}/exchange`] = refusal("PRICE_CHANGED", { lines: [], gone: [], total: "50.00" });
    await click("Save exchange");
    expect(posts()).toHaveLength(1);
    expect(said()).toContain("To pay was ₹0, now ₹5.");
    // Udhaar is offered to a named customer, but not chosen; Save sends nothing until a way is.
    expect(has("Udhaar")).toBe(true);
    expect(pressed("Udhaar")).toBe(false);
    await click("Save exchange");
    expect(posts()).toHaveLength(1);
    expect(said()).toContain("Choose how ₹5 is paid.");
  });
});
