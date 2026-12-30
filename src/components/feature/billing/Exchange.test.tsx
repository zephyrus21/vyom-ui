// @vitest-environment jsdom
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BillView } from "@/components/feature/bills/BillView.tsx";
import { EMPTY_CART } from "@/lib/cart.ts";
import { changeBill, forgetCustomers, heldBills, startExchange, useBills, billKey, syncBill } from "@/lib/held-bills.ts";
import { useSend } from "@/lib/payment.ts";
import { exchangeBody, type ReturnState } from "@/shared/return-schemas.ts";
import type { PermissionKey } from "@/shared/permissions.ts";
import { bp, vid } from "@/test/billing.ts";
import { makeBill } from "@/test/bill-detail.ts";
import { apiError, branchRow, button, field, json, makeMe, typeInto } from "@/test/dom.tsx";
import type { Reply } from "@/test/products.tsx";
import { makeReturn } from "@/test/return-detail.ts";
import { returnLine, returnState } from "@/test/returns.ts";
import { B1, B2, renderStock, scan, server, settle } from "@/test/stock.tsx";
import { Billing } from "./Billing.tsx";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push }), usePathname: () => "/billing" }));

const SETTINGS = { usesOptions: true, usesExpiry: true, usesPacks: true, pricesIncludeGst: true, lowStockLevel: "5", expiringSoonDays: 7, sellWithoutStock: true, showTiles: true, roundBills: true, receiptFooter: "", returnMoney: true, returnExchange: true, returnCredit: true };
const LISTS = { categories: [], units: [{ id: "u2", name: "pcs", allowsDecimals: false, productCount: 1 }], reasons: [] };
const shoe = bp(1, { name: "Shoe", optionNames: ["Size"] }, { price: "500.00", barcode: "S6" }, { price: "500.00", barcode: "S7" });
const hinge = bp(2, { name: "Hinge" }, { price: "150.00", barcode: "HINGE" });
const socks = bp(3, { name: "Socks" }, { price: "400.00", barcode: "SOCKS" });
const ALL = [shoe, hinge, socks];
const BILL = "11111111-1111-4111-8111-111111111111";
const BRANCHES = [branchRow({ id: B1, name: "Main", code: "MN" }), branchRow({ id: B2, name: "Annex", code: "AN" })];
const SHOP = makeMe().shop.id;
const where = { shopId: SHOP, branchId: B1 };

const line = returnLine(1, { name: "Shoe", unitName: "pcs", productId: shoe.id, variantId: vid(1, 0), swapPrice: "500.00" });
const stateOf = (o: Partial<ReturnState> = {}) =>
  returnState({ lines: [line], total: "500.00", standing: { open: "0.00", accountPaid: "0.00", counterPaid: "500.00", otherOpen: "0.00" }, ...o });
const RAVI = { account: "live" as const, customerName: "Ravi", customerPhone: "9876543210" };
const ON_UDHAAR = { ...RAVI, standing: { open: "500.00", accountPaid: "0.00", counterPaid: "0.00", otherOpen: "0.00" } };
const answer = (o: { given?: string; kept?: string; lowered?: string } = {}) => ({
  return: makeReturn({ number: "MN/NC2627/0009", given: "0.00", givenMethod: null, exchanged: "500.00", ...o, ...(o.given && { givenMethod: "cash" as const }) }),
  bill: makeBill({ number: "MN/N2627/0010", lines: [{ price: "500" }] }),
});

let view: ReturnType<typeof renderStock> | undefined;
let extra: Record<string, Reply> = {};
let state: ReturnState;
let sent: ReturnType<typeof server>["sent"] = [];

beforeEach(() => {
  localStorage.clear();
  useBills.setState({ bills: {}, unsaved: false });
  useSend.setState({ byKey: {} });
  vi.stubGlobal("AudioContext", undefined);
  extra = {};
  sent = [];
  push.mockReset();
});
afterEach(() => {
  view?.unmount();
  view = undefined;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const routes = (): Record<string, Reply> => ({
  "GET /shop/settings": json(200, SETTINGS),
  "GET /branches": json(200, BRANCHES),
  "GET /lists": json(200, LISTS),
  "GET /billing/products": json(200, { total: ALL.length, items: ALL }),
  "GET /billing/scan": (_i, url) => {
    const code = url.searchParams.get("barcode");
    const product = ALL.find((p) => p.variants.some((v) => v.barcode === code));
    return product ? json(200, { product, variantId: product.variants.find((v) => v.barcode === code)!.id }) : apiError(404, "NOT_FOUND", "No product has this barcode.");
  },
  "POST /billing/lines": (init) => {
    const ids = (JSON.parse(String(init.body)) as { variantIds: string[] }).variantIds;
    return json(200, { items: ALL.filter((p) => p.variants.some((v) => ids.includes(v.id))) });
  },
  [`GET /bills/${BILL}/return`]: () => json(200, state),
  [`POST /bills/${BILL}/exchange`]: () => json(201, answer()),
  "POST /customers/lookup": json(200, { customer: { name: "Ravi", balance: "500.00", limitLeft: "100.00" } }),
  ...extra,
});

async function render(node: React.ReactNode, permissions?: PermissionKey[]) {
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const s = server(routes());
    const reply = s.fetchMock(input, init);
    sent.push(...s.sent);
    return reply;
  });
  view = renderStock(node, permissions ? makeMe({ role: "Staff", permissions }) : makeMe());
  await settle();
}
async function open(o: Partial<ReturnState> = {}, permissions?: PermissionKey[], before?: () => void) {
  state = stateOf(o);
  before?.();
  startExchange(where, { state, back: [{ lineNo: 1, qty: "1", sellable: true }], reason: "", outsideRules: false });
  await render(<Billing />, permissions);
}

const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]');
const said = () => dialog()?.textContent ?? "";
const page = () => view!.container.textContent ?? "";
const strip = () => view!.container.querySelector('section[aria-label="Exchange"]');
const total = () => view!.container.querySelector('[data-testid="total"]')!.parentElement!.textContent;
const click = async (name: string) => {
  act(() => button(dialog() ?? view!.container, name).click());
  await settle();
};
const press = async (element: HTMLElement) => {
  act(() => element.click());
  await settle();
};
const has = (name: string) => [...(dialog() ?? view!.container).querySelectorAll("button")].some((b) => b.textContent?.trim() === name || b.getAttribute("aria-label") === name);
const radio = (name: string) => [...dialog()!.querySelectorAll("label")].find((l) => l.textContent!.trim() === name)!.querySelector("input")!;
const type = async (label: string, value: string) => {
  act(() => typeInto(field(dialog()!, label) as HTMLInputElement, value));
  await settle();
};
const scanned = async (code: string) => {
  scan(code);
  await settle();
};
const posts = () => sent.filter((s) => s.method === "POST" && s.path.endsWith("/exchange"));
const lines = () => [...view!.container.querySelectorAll("li[data-line]")].map((li) => li.getAttribute("aria-label"));
const otherSize = async () => {
  await click("Other option of Shoe");
  await press(button(dialog()!, "V2, ₹500"));
};

describe("starting from a bill", () => {
  const bill = makeBill({ id: BILL, branchId: B1, number: "MN/N2627/0001" });
  const onClose = vi.fn();
  async function fromBill() {
    state = stateOf();
    extra = { [`GET /bills/${BILL}`]: json(200, bill) };
    await render(<BillView billId={BILL} onClose={onClose} />);
    await click("Return items");
    await press(button(dialog()!, "One more Shoe"));
    await click("Exchange");
  }

  it("holds the bill in progress and opens Billing", async () => {
    changeBill(where, () => ({ ...EMPTY_CART, customer: { phone: "", name: "Waiting", gstin: "", placeOfSupply: "", address: "" } }));
    await fromBill();
    expect(push).toHaveBeenCalledWith("/billing");
    expect(onClose).toHaveBeenCalled();
    expect(heldBills.list(where)).toHaveLength(1);
    expect(useBills.getState().bills[billKey(where)]!.exchange).toMatchObject({ back: [{ lineNo: 1, qty: "1", sellable: true }], heldFirst: true });
  });

  it("says what to do when 20 bills are held, and changes nothing", async () => {
    for (let i = 0; i < 20; i++) heldBills.hold(where, EMPTY_CART);
    changeBill(where, () => ({ ...EMPTY_CART, customer: { phone: "", name: "Waiting", gstin: "", placeOfSupply: "", address: "" } }));
    await fromBill();
    expect(said()).toContain("20 bills are already held");
    expect(said()).toContain("Take one back or delete one");
    expect(push).not.toHaveBeenCalled();
    expect(useBills.getState().bills[billKey(where)]!.exchange).toBeUndefined();
  });
});

describe("on the Billing screen", () => {
  it("shows what came back, has no Hold and says a bill was held", async () => {
    await open({}, undefined, () => {
      changeBill(where, () => ({ ...EMPTY_CART, customer: { phone: "", name: "Waiting", gstin: "", placeOfSupply: "", address: "" } }));
    });
    expect(strip()!.textContent).toContain("Exchange: ₹500 from MN/N2627/0001");
    expect(strip()!.textContent).toContain("The bill you were making was held.");
    expect(strip()!.textContent).toContain("Shoe, 1 pcs back");
    expect(has("Hold")).toBe(false);
    expect(has("1 held bill")).toBe(false);
  });

  it("swaps an option in one tap and saves an even swap with one button and no payment step", async () => {
    await open();
    await otherSize();
    expect(lines()).toEqual(["Shoe · V2"]);
    expect(page()).toContain("Swapped, at what was paid");
    expect(total()).toContain("Nothing to pay or give");
    await click("Save exchange");
    expect(posts()).toHaveLength(1);
    expect(exchangeBody.parse(posts()[0]!.body)).toMatchObject({
      bill: { payments: {}, seenTotal: "500.00", lines: [{ variantId: vid(1, 1), swapOf: 1 }] },
      rest: { give: null },
      seen: { value: "500.00", used: "500.00", give: "0.00", lowered: "0.00" },
    });
    expect(said()).toContain("Exchange saved");
    expect(said()).toContain("Return slip MN/NC2627/0009");
    expect(said()).toContain("New bill MN/N2627/0010");
    expect(dialog()!.querySelectorAll('[aria-label="Paper size"]')).toHaveLength(2);
    expect(strip()).toBeNull();
  });

  it("takes the difference for dearer goods", async () => {
    await open();
    await otherSize();
    await scanned("HINGE");
    expect(total()).toContain("To pay");
    expect(total()).toContain("₹150");
    await click("Take payment");
    expect(said()).toContain("To pay");
    await click("Save exchange");
    expect(posts()[0]!.body).toMatchObject({ bill: { payments: { cash: "150.00" }, seenTotal: "650.00" }, seen: { used: "500.00" } });
  });

  it("asks how the rest is given for cheaper goods, and says what to hand over", async () => {
    extra = { [`POST /bills/${BILL}/exchange`]: json(201, answer({ given: "100.00" })) };
    await open();
    await scanned("SOCKS");
    expect(total()).toContain("To give");
    expect(total()).toContain("₹100");
    await click("Save exchange");
    expect(posts()).toHaveLength(0);
    await click("Save exchange");
    expect(said()).toContain("Choose what happens to the money.");
    await press(radio("Give ₹100 back"));
    await click("Save exchange");
    expect(said()).toContain("Choose how you give the money back");
    await press(radio("UPI"));
    await click("Save exchange");
    expect(posts()[0]!.body).toMatchObject({ rest: { give: "money", method: "upi" }, bill: { payments: {} }, seen: { give: "100.00" } });
    expect(said()).toContain("Give the customer ₹100 in cash.");
  });

  it("needs a phone number for a walk-in who keeps credit", async () => {
    await open({ ways: { money: false, credit: true, exchange: true } });
    await scanned("SOCKS");
    await click("Save exchange");
    await click("Save exchange");
    expect(said()).toContain("Add the phone number of the customer who keeps the credit.");
    expect(posts()).toHaveLength(0);
    await click("Add customer or udhaar");
    await type("Phone number", "9876543210");
    await click("Save exchange");
    expect(posts()[0]!.body).toMatchObject({ rest: { give: "credit" }, bill: { customer: { phone: "9876543210" } } });
  });

  it("says how much is missing where neither money nor credit is given, and does not save", async () => {
    await open({ ways: { money: false, credit: false, exchange: true } });
    await scanned("SOCKS");
    expect(page()).toContain("worth ₹100 less than what came back");
    expect(total()).toContain("Still to add");
    // Short, and without rows that say nothing: on a phone the line of what goes out stays in view.
    expect(page()).not.toContain("From what came back");
    expect(page()).toContain("Add more items: no money or credit is given here.");
    await click("Save exchange");
    expect(dialog()).toBeNull();
    expect(posts()).toHaveLength(0);
  });

  it.each([
    ["gives money back", { money: true, credit: true, exchange: true }],
    ["gives nothing back", { money: false, credit: false, exchange: true }],
  ])("asks for what goes out while the new bill is empty, where the shop %s", async (_, ways) => {
    await open({ ways });
    expect(total()).toContain("Add what goes out");
    expect(page()).not.toContain("To give");
    expect(page()).not.toContain("Still to add");
    expect(has("Save exchange")).toBe(false);
    expect(has("Take payment")).toBe(false);
  });

  it("lets the name of a customer known only by a phone number be typed", async () => {
    extra = { "POST /customers/lookup": json(200, { customer: { name: "", balance: "0.00", limitLeft: null } }) };
    await open({ ...RAVI, customerName: "" });
    await scanned("HINGE");
    await scanned("SOCKS");
    await click("Take payment");
    await type("Customer name", "Meena");
    await click("Save exchange");
    expect(posts()[0]!.body).toMatchObject({ bill: { customer: { phone: "9876543210", name: "Meena" } } });
  });

  it("puts udhaar back for a cashier who can't give udhaar, with one button", async () => {
    await open(ON_UDHAAR, ["bill.create", "bill.return"]);
    await otherSize();
    expect(total()).toContain("Nothing to pay or give");
    expect(page()).toContain("Back on udhaar");
    await click("Save exchange");
    expect(posts()[0]!.body).toMatchObject({ bill: { payments: { udhaar: "500.00" }, customer: { phone: "9876543210" } }, seen: { lowered: "500.00", used: "0.00" } });
  });

  it("offers no more udhaar without the right, and keeps the account's phone number", async () => {
    await open(ON_UDHAAR, ["bill.create", "bill.return"]);
    await otherSize();
    await scanned("HINGE");
    await click("Take payment");
    expect(said()).toContain("₹500 goes back on udhaar.");
    expect(has("Udhaar")).toBe(false);
    expect((field(dialog()!, "Phone number") as HTMLInputElement).readOnly).toBe(true);
    await click("Save exchange");
    expect(posts()[0]!.body).toMatchObject({ bill: { payments: { udhaar: "500.00", cash: "150.00" } } });
  });

  it("counts what came off udhaar as room again", async () => {
    // Room was ₹100 before the return took ₹500 off; all of it goes back, so ₹100 more is the room.
    await open(ON_UDHAAR);
    await otherSize();
    await scanned("HINGE");
    await click("Take payment");
    await click("Udhaar");
    expect(said()).toContain("Only ₹100 more can go on this customer's udhaar.");
    await click("Save exchange");
    expect(posts()).toHaveLength(0);
  });

  it("stands in the column beside the bill, so the bill starts at the top of a wide screen", async () => {
    await open();
    const column = view!.container.querySelector("#bill-scan")!.closest<HTMLElement>('[class*="lg:flex-1"]')!;
    expect(column.contains(strip())).toBe(true);
    expect(column.querySelector(".bill-panel")).toBeNull();
    expect(column.parentElement!.querySelector(":scope > .bill-panel")).not.toBeNull();
  });

  it("can't be taken back or held: a held bill stays held", async () => {
    await open();
    await scanned("HINGE");
    expect(has("Hold")).toBe(false);
  });

  it("is left at once while empty, and after a question when something is on it", async () => {
    await open();
    await click("Leave exchange");
    expect(strip()).toBeNull();
    startExchange(where, { state, back: [{ lineNo: 1, qty: "1", sellable: true }], reason: "", outsideRules: false });
    await settle();
    await scanned("HINGE");
    await click("Leave exchange");
    expect(page()).toContain("Leave the exchange?");
    await click("Stay");
    expect(lines()).toEqual(["Hinge"]);
    await click("Leave exchange");
    await click("Yes, leave");
    expect(strip()).toBeNull();
    expect(lines()).toEqual([]);
    expect(posts()).toHaveLength(0);
  });
});

describe("the bill that was set aside", () => {
  const busy = () => changeBill(where, () => ({ ...EMPTY_CART, customer: { phone: "", name: "Waiting", gstin: "", placeOfSupply: "", address: "" } }));

  it("is said to be under Held after leaving", async () => {
    await open({}, undefined, busy);
    await click("Leave exchange");
    expect(page()).toContain("Exchange left. Nothing was saved. The bill you were making is under Held.");
  });

  it("is said to be under Held after saving", async () => {
    await open({}, undefined, busy);
    await otherSize();
    await click("Save exchange");
    expect(said()).toContain("The bill you were making is under Held.");
  });

  it("is not spoken of where there was none", async () => {
    await open();
    await click("Leave exchange");
    expect(page()).not.toContain("under Held");
  });
});

describe("what can go wrong", () => {
  const lose: Reply = () => {
    throw new TypeError("offline");
  };
  const send = async () => {
    await otherSize();
    await click("Save exchange");
  };

  it("sends a lost one again only as it was, and it can't be changed meanwhile", async () => {
    extra = { [`POST /bills/${BILL}/exchange`]: lose };
    await open();
    await send();
    expect(said()).toContain("This exchange got no answer, so it may or may not have been saved");
    expect(strip()!.querySelector("button")).toBeNull();
    extra = {};
    await click("Try again");
    expect(posts()).toHaveLength(2);
    expect(posts()[1]!.body).toEqual(posts()[0]!.body);
    expect(said()).toContain("Exchange saved");
  });

  it("names the amount to pay when a price changed during a swap", async () => {
    const dearer = bp(2, { name: "Hinge" }, { price: "200.00", barcode: "HINGE" });
    await open();
    await scanned("HINGE");
    await scanned("SOCKS");
    await click("Take payment");
    extra = {
      [`POST /bills/${BILL}/exchange`]: json(409, { error: { code: "PRICE_CHANGED", message: "Something on this bill changed.", details: { lines: [], gone: [], total: "600.00" } }, requestId: "t" }),
      "POST /billing/lines": json(200, { items: [dearer, socks] }),
    };
    await click("Save exchange");
    expect(said()).toContain("To pay was ₹50, now ₹100.");
  });

  it("takes an answer without its numbers for a lost one", async () => {
    extra = { [`POST /bills/${BILL}/exchange`]: json(201, { bill: answer().bill }) };
    await open();
    await send();
    expect(said()).toContain("may or may not have been saved");
  });

  it("survives a reload with the request, and is not sent again for another person", async () => {
    extra = { [`POST /bills/${BILL}/exchange`]: lose };
    await open();
    await send();
    view!.unmount();
    useBills.setState({ bills: {} });
    useSend.setState({ byKey: {} });
    await render(<Billing />);
    expect(strip()).not.toBeNull();
    // On a phone the button is behind "View bill".
    expect(page()).toContain("The exchange got no answer. Tap View bill, then Open exchange.");
    await click("Open exchange");
    expect(said()).toContain("may or may not have been saved");
    // Nothing is known about the connection now.
    expect(said()).not.toContain("connection dropped");
    view!.unmount();
    useBills.setState({ bills: {} });
    forgetCustomers();
    syncBill(where);
    const me = makeMe({ role: "Staff", permissions: ["bill.create", "bill.return"] });
    me.user.id = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
    vi.stubGlobal("fetch", server(routes()).fetchMock);
    view = renderStock(<Billing />, me);
    await settle();
    await click("Open exchange");
    expect(said()).toContain("sent this exchange and got no answer");
    expect(has("Try again")).toBe(false);
  });

  it("gives an open one to nobody else", async () => {
    await open();
    await scanned("HINGE");
    view!.unmount();
    useBills.setState({ bills: {} });
    forgetCustomers();
    await render(<Billing />);
    expect(strip()).toBeNull();
    expect(lines()).toEqual([]);
  });

  it("follows another tab that left the exchange, and sends nothing from the old screen", async () => {
    await open();
    await otherSize();
    const key = billKey(where);
    const stored = JSON.parse(localStorage.getItem(key)!) as { current: unknown };
    stored.current = EMPTY_CART;
    localStorage.setItem(key, JSON.stringify(stored));
    await click("Save exchange");
    expect(posts()).toHaveLength(0);
    expect(page()).toContain("changed or paid in another tab");
    expect(strip()).toBeNull();
  });

  it("reads the figures again when they changed meanwhile, and shows them before saving", async () => {
    extra = { [`POST /bills/${BILL}/exchange`]: json(409, { error: { code: "RETURN_CHANGED", message: "The figures changed.", details: {} }, requestId: "t" }) };
    await open();
    await otherSize();
    // The price went up, and ₹100 of the old bill turns out not to have been paid.
    state = stateOf({ lines: [{ ...line, swapPrice: null }], standing: { open: "0.00", accountPaid: "0.00", counterPaid: "400.00", otherOpen: "0.00" } });
    await click("Save exchange");
    expect(said()).toContain("The figures changed.");
    expect(said()).toContain("To pay₹100");
    expect(useBills.getState().bills[billKey(where)]!.pending).toBeFalsy();
  });

  it.each([
    ["ALREADY_CANCELLED", "This bill is cancelled, so nothing on it can be returned."],
    ["FORBIDDEN", "You don't have permission to do this."],
  ])("says why the old bill can't be read any more (%s), and offers no reading again", async (code, message) => {
    await open();
    await otherSize();
    extra = {
      [`POST /bills/${BILL}/exchange`]: json(409, { error: { code: "RETURN_CHANGED", message: "The figures changed.", details: {} }, requestId: "t" }),
      [`GET /bills/${BILL}/return`]: apiError(409, code, message),
    };
    await click("Save exchange");
    expect(said()).toContain(`${message} Close, then leave the exchange.`);
    expect(said()).not.toContain("Check the connection");
    expect(has("Read again")).toBe(false);
    await click("Save exchange");
    expect(posts()).toHaveLength(1);
    expect(said()).not.toContain("Check the new prices first.");
  });

  it("does not repeat a refused one as if it were unsure", async () => {
    extra = { [`POST /bills/${BILL}/exchange`]: json(409, { error: { code: "RETURN_NOT_ALLOWED", message: "This shop doesn't exchange goods.", details: {} }, requestId: "t" }) };
    await open();
    await send();
    expect(said()).toContain("This shop doesn't exchange goods.");
    expect(has("Try again")).toBe(false);
  });

  it("frees one that a repeat shows was refused and never saved", async () => {
    extra = { [`POST /bills/${BILL}/exchange`]: lose };
    await open();
    await send();
    extra = { [`POST /bills/${BILL}/exchange`]: json(409, { error: { code: "RETURN_NOT_ALLOWED", message: "This shop doesn't exchange goods.", details: {} }, requestId: "t" }) };
    await click("Try again");
    expect(useBills.getState().bills[billKey(where)]!.pending).toBeFalsy();
    expect(said()).toContain("This shop doesn't exchange goods.");
  });

  it("stops where less can come back now than was chosen", async () => {
    await open();
    await otherSize();
    view!.unmount();
    state = stateOf({ lines: [{ ...line, back: "1", left: "0" }] });
    useBills.setState({ bills: {} });
    await render(<Billing />);
    expect(page()).toContain("Less can come back from the old bill now");
    await click("Save exchange");
    expect(posts()).toHaveLength(0);
  });

  it("adds nothing to the bill while the old option can't be listed", async () => {
    extra = { "POST /billing/lines": json(200, { items: [] }) };
    await open();
    await click("Other option of Shoe");
    expect(page()).toContain("can't be listed as it was sold");
    expect(dialog()).toBeNull();
  });
});

describe("loyalty in an exchange", () => {
  const ON = { ...SETTINGS, loyaltyEnabled: true, earnPoints: 1, earnPer: "100.00", pointsPerRupee: 10, minPoints: 100, offerPercent: "10.00", offerCap: "200.00" };
  const had = (o: Partial<NonNullable<ReturnState["loyalty"]>> = {}) => ({ points: 0, used: 0, earned: 0, earnPoints: 1, earnPer: "100.00", paid: "500.00", carried: [null], offer: null, offerIfAllBack: null, offerLines: [1], ...o });
  const start = async (loyalty: NonNullable<ReturnState["loyalty"]>) => {
    extra = { "GET /shop/settings": json(200, ON) };
    await open({ ...RAVI, loyalty });
  };

  it("gives the offer that a whole return frees, on what is not swapped", async () => {
    await start(had({ offerIfAllBack: "birthday" }));
    await scanned("SOCKS");
    expect(page()).toContain("Birthday offer−₹40");
    expect(total()).toContain("To give₹140");
  });

  it("leaves a swap line out of the offer, and keeps the old bill's offer state", async () => {
    await start(had({ offerIfAllBack: "birthday" }));
    await otherSize();
    expect(page()).not.toContain("Birthday offer");
    await click("Save exchange");
    expect(posts()[0]!.body).toMatchObject({ bill: { seenTotal: "500.00", seen: { offer: null } } });
  });

  it("counts the points that come back and are taken with the goods", async () => {
    // ₹50 of the old ₹500 was paid with 500 points, and it earned 5.
    await start(had({ used: 500, earned: 5 }));
    await scanned("SOCKS");
    await scanned("SOCKS");
    await click("Take payment");
    expect(said()).toContain("Has 495 points");
    await click("Use all");
    expect((field(dialog()!, "Points to use") as HTMLInputElement).value).toBe("495");
  });

  it("moves a swapped line's carried points by quantity, at no rate", async () => {
    // The old bill's one line came from an exchange with 300 points used and 7 earned: a return of it gives just those.
    await start(had({ used: 300, earned: 7, carried: [{ used: 300, earned: 7 }] }));
    await scanned("SOCKS");
    await scanned("SOCKS");
    await click("Take payment");
    expect(said()).toContain("Has 293 points");
  });

  it("frees the offer by the lines that hold it, not by the whole bill", async () => {
    // No line holds the offer: both answers are the same, and it is given.
    await start(had({ offer: "birthday", offerIfAllBack: "birthday", offerLines: [] }));
    await otherSize();
    await scanned("SOCKS");
    expect(page()).toContain("Birthday offer−");
  });
});

describe("short of what came back, on a phone", () => {
  it("brings the line just added into view", async () => {
    const shown: Element[] = [];
    Element.prototype.scrollIntoView = function (this: Element) {
      shown.push(this);
    };
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("max-width"), addEventListener: () => {}, removeEventListener: () => {} }));
    await open({ ways: { money: false, credit: false, exchange: true } });
    await scanned("SOCKS");
    expect(shown.at(-1)?.getAttribute("aria-label")).toContain("Socks");
    delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
  });
});

describe("an even swap whose prices both changed", () => {
  it("does not send anyone to check figures", async () => {
    await open();
    await otherSize();
    extra = {
      [`POST /bills/${BILL}/exchange`]: json(409, { error: { code: "PRICE_CHANGED", message: "Something on this bill changed while you were making it. Check the new figures before you take payment.", details: { lines: [], gone: [], total: "600.00" } }, requestId: "t" }),
      "POST /billing/lines": json(200, { items: [bp(1, { name: "Shoe", optionNames: ["Size"] }, { price: "600.00", barcode: "S6" }, { price: "600.00", barcode: "S7" })] }),
    };
    state = stateOf({ lines: [{ ...line, swapPrice: "600.00" }] });
    await click("Save exchange");
    expect(said()).toContain("the price was ₹500, now ₹600");
    expect(said()).toContain("Prices have changed. Nothing is to be paid or given: you can save it.");
    expect(said()).not.toContain("Check the new figures");
  });
});
