// @vitest-environment jsdom
// Points and offers on the Billing screen. Loyalty off: not a word of them.
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { forgetCustomers, useBills } from "@/lib/held-bills.ts";
import { useSend } from "@/lib/payment.ts";
import type { PermissionKey } from "@/shared/permissions.ts";
import { bp } from "@/test/billing.ts";
import { makeBill } from "@/test/bill-detail.ts";
import { branchRow, button, field, json, makeMe, typeInto } from "@/test/dom.tsx";
import type { Reply } from "@/test/products.tsx";
import { B1, renderStock, scan, server, settle } from "@/test/stock.tsx";
import { BillDone } from "./BillDone.tsx";
import { Billing } from "./Billing.tsx";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }), usePathname: () => "/billing" }));

const WORDS = /point|offer|birthday|anniversary/i;
const SETTINGS = { usesOptions: true, usesExpiry: true, usesPacks: true, pricesIncludeGst: true, lowStockLevel: "5", expiringSoonDays: 7, sellWithoutStock: true, showTiles: true, roundBills: true, receiptFooter: "" };
const ON = { ...SETTINGS, loyaltyEnabled: true, earnPoints: 1, earnPer: "100.00", pointsPerRupee: 10, minPoints: 100, offerPercent: "10.00", offerCap: "200.00" };
const kettle = bp(1, { name: "Kettle" }, { price: "1000.00", packs: "100", barcode: "KETTLE" });
const made = makeBill({ number: "MN/N2627/0007", lines: [{ price: "875" }] });
const found = (loyalty?: { points: number; offer: "birthday" | "anniversary" | null }) =>
  json(200, { customer: { name: "Meena", balance: "0.00", limitLeft: null, ...(loyalty && { loyalty }) } });

let view: ReturnType<typeof renderStock> | undefined;
let extra: Record<string, Reply> = {};
let sent: ReturnType<typeof server>["sent"] = [];

beforeEach(() => {
  localStorage.clear();
  useBills.setState({ bills: {}, unsaved: false });
  useSend.setState({ byKey: {} });
  vi.stubGlobal("AudioContext", undefined);
  extra = {};
  sent = [];
});
afterEach(() => {
  view?.unmount();
  view = undefined;
  vi.unstubAllGlobals();
});

async function open(settings: unknown = ON, permissions?: PermissionKey[]) {
  const routes = (): Record<string, Reply> => ({
    "GET /shop/settings": json(200, settings),
    "GET /branches": json(200, [branchRow({ id: B1, name: "Main", code: "MN" })]),
    "GET /lists": json(200, { categories: [], units: [{ id: "u2", name: "pcs", allowsDecimals: false, productCount: 1 }], reasons: [] }),
    "GET /billing/products": json(200, { total: 1, items: [kettle] }),
    "GET /billing/scan": json(200, { product: kettle, variantId: kettle.variants[0]!.id }),
    "POST /billing/lines": json(200, { items: [kettle] }),
    "POST /bills": json(201, made),
    "POST /customers/lookup": found({ points: 250, offer: "birthday" }),
    ...extra,
  });
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const s = server(routes());
    const reply = s.fetchMock(input, init);
    sent.push(...s.sent);
    return reply;
  });
  view = renderStock(<Billing />, permissions ? makeMe({ role: "Staff", permissions }) : makeMe());
  await settle();
  scan("KETTLE");
  await settle();
}

const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]');
const said = () => dialog()?.textContent ?? "";
const page = () => view!.container.textContent ?? "";
const click = async (name: string) => {
  act(() => button(dialog() ?? view!.container, name).click());
  await settle();
};
const has = (name: string) => [...(dialog() ?? view!.container).querySelectorAll("button")].some((b) => b.textContent?.trim() === name);
const box = (label: string) => field(dialog()!, label) as HTMLInputElement;
const type = async (label: string, value: string) => {
  act(() => typeInto(box(label), value));
  await settle();
};
const customer = async (phone = "9876543210") => {
  await click("Split or give change");
  await click(has("Add customer") ? "Add customer" : "Add customer or udhaar");
  await type("Phone number", phone);
};
const posts = () => sent.filter((s) => s.method === "POST" && s.path === "/bills");

describe("loyalty off", () => {
  it("says nothing of points or offers, whatever an answer or a kept bill holds", async () => {
    // The server still sends the stored rates to whoever may switch it on.
    await open({ ...ON, loyaltyEnabled: false });
    await customer();
    expect(said()).toContain("Owes nothing now");
    expect(said() + page()).not.toMatch(WORDS);
    await click("Save bill");
    expect(posts()[0]!.body).not.toHaveProperty("points");
    expect(posts()[0]!.body!.seen).toEqual({ pricesIncludeGst: true, roundBills: true });
    expect(posts()[0]!.body!.seenTotal).toBe("1000.00");
  });
});

describe("the offer", () => {
  it("is taken off by itself, on its own line with its reason, here and on the bill behind", async () => {
    await open();
    await customer();
    expect(said()).toContain("Birthday offer−₹100");
    expect(said()).toContain("Total₹900");
    // A lookup is the person's own doing: no warning, and the way chosen stays.
    expect(said()).not.toContain("The total was");
    expect(button(dialog()!, "Cash").getAttribute("aria-pressed")).toBe("true");
    await click("Save bill");
    expect(posts()[0]!.body).toMatchObject({ seenTotal: "900.00", seen: { offer: "birthday" }, payments: { cash: "900.00" } });
    expect(posts()[0]!.body).not.toHaveProperty("points");
  });

  it("goes when the number is another", async () => {
    await open();
    await customer();
    await type("Phone number", "98765");
    expect(said()).not.toContain("Birthday offer");
    expect(said()).toContain("Total₹1,000");
    expect(said()).not.toContain("The total was");
  });

  it("that changed meanwhile is shown before anyone pays", async () => {
    await open();
    await customer();
    extra = {
      "POST /bills": json(409, { error: { code: "PRICE_CHANGED", message: "Something on this bill changed.", details: { lines: [], gone: [], total: "1000.00", loyalty: { offer: null, points: 40, pointsPerRupee: 10, minPoints: 100, offerPercent: "10.00", offerCap: "200.00" } } }, requestId: "t" }),
      "POST /customers/lookup": found({ points: 40, offer: null }),
    };
    await click("Save bill");
    expect(said()).toContain("The birthday offer isn't due now.");
    expect(said()).toContain("The customer has 40 points now.");
    expect(said()).toContain("The total was ₹900, now ₹1,000.");
    expect(said()).not.toContain("Birthday offer−");
  });
});

describe("points", () => {
  it("are entered or all used, with their own line", async () => {
    await open();
    await customer();
    expect(said()).toContain("Has 250 points, worth ₹25.");
    await click("Use all");
    expect(box("Points to use").value).toBe("250");
    expect(said()).toContain("Points used (250)−₹25");
    expect(said()).toContain("Total₹875");
    await click("Save bill");
    expect(posts()[0]!.body).toMatchObject({ points: 250, seenTotal: "875.00", payments: { cash: "875.00" } });
  });

  it("use all takes no more than the bill needs, and says so", async () => {
    extra = { "POST /customers/lookup": found({ points: 20000, offer: null }) };
    await open();
    await customer();
    await click("Use all");
    expect(box("Points to use").value).toBe("10000");
    expect(said()).toContain("Only 10000 points are needed for this bill. The rest stay with the customer.");
    expect(said()).toContain("Total₹0");
  });

  it.each([
    ["300", "Only 250 points can be used."],
    ["50", "Use at least 100 points, or none."],
    ["12.5", "Points to use: enter a whole number."],
  ])("refuses %s before anything is sent", async (typed, message) => {
    await open();
    await customer();
    await type("Points to use", typed);
    await click("Save bill");
    expect(said()).toContain(message);
    expect(posts()).toHaveLength(0);
    expect(said()).toContain("Total₹900");
  });

  it("below the fewest offer no field", async () => {
    extra = { "POST /customers/lookup": found({ points: 40, offer: null }) };
    await open();
    await customer();
    expect(said()).toContain("Has 40 points. 100 are needed before they can be used.");
    expect(has("Use all")).toBe(false);
  });

  it("below zero are shown as they are, and none can be used", async () => {
    extra = { "POST /customers/lookup": found({ points: -20, offer: null }) };
    await open();
    await customer();
    expect(said()).toContain("Has −20 points. None can be used: points from returned or cancelled bills were already spent.");
    expect(has("Use all")).toBe(false);
  });

  it("are shown but not used without the right", async () => {
    await open(ON, ["bill.create", "bill.print"]);
    await customer();
    expect(said()).toContain("Has 250 points");
    expect(has("Use all")).toBe(false);
    expect(() => box("Points to use")).toThrow();
    expect(said()).toContain("Total₹900");
  });

  it("that are no longer enough are refused with the new number", async () => {
    await open();
    await customer();
    await click("Use all");
    extra = {
      "POST /bills": json(409, { error: { code: "NOT_ENOUGH_POINTS", message: "The customer doesn't have that many points. Use fewer.", details: { points: 120 } }, requestId: "t" }),
      "POST /customers/lookup": found({ points: 120, offer: "birthday" }),
    };
    await click("Save bill");
    expect(said()).toContain("The customer doesn't have that many points. Use fewer.");
    expect(said()).toContain("Only 120 points can be used.");
    expect(box("Points to use").value).toBe("250");
  });
});

describe("a held bill", () => {
  it("loses typed points, and says so, when someone without the right takes it up", async () => {
    await open();
    await customer();
    await click("Use all");
    view!.unmount();
    await open(ON, ["bill.create", "bill.print"]);
    await click("Split or give change");
    expect(page() + said()).toContain("The points were taken off: you can't use points.");
    expect(said()).not.toContain("Points used");
  });

  it("forgets the number's points with the rest of the customer", async () => {
    await open();
    await customer();
    const kept = () => Object.values({ ...localStorage }).join("");
    expect(kept()).toContain('"loyalty":{"phone":"9876543210"');
    act(() => forgetCustomers());
    expect(kept()).not.toContain("loyalty");
  });
});

const refusedPoints = (points: number) => ({
  "POST /bills": json(409, { error: { code: "NOT_ENOUGH_POINTS", message: "The customer doesn't have that many points. Use fewer.", details: { points } }, requestId: "t" }),
  "POST /customers/lookup": found({ points, offer: "birthday" }),
});

describe("points that can no longer be used", () => {
  const TAKEN = "The points were taken off: at least 100 are needed to use them.";

  it("come off the bill after a refusal, with the reason and the new total, and are not sent again", async () => {
    await open();
    await customer();
    await click("Use all");
    extra = refusedPoints(12);
    await click("Save bill");
    expect(said()).toContain(TAKEN);
    expect(said()).toContain("The total was ₹875, now ₹900.");
    expect(said()).not.toMatch(/Only .* can be used|Use fewer/);
    expect(said()).not.toContain("Points used");
    extra = { "POST /customers/lookup": found({ points: 12, offer: "birthday" }) };
    await click("Cash");
    await click("Save bill");
    expect(posts().at(-1)!.body).not.toHaveProperty("points");
    expect(posts().at(-1)!.body).toMatchObject({ seenTotal: "900.00" });
  });

  it("come off a held bill taken back", async () => {
    await open();
    await customer();
    await click("Use all");
    await click("Close");
    await click("Hold");
    extra = { "POST /customers/lookup": found({ points: 40, offer: "birthday" }) };
    await click("1 held bill");
    await click("Take back");
    expect(page()).toContain(TAKEN);
    await click("Split or give change");
    expect(said()).toContain(TAKEN);
    await click("Save bill");
    expect(posts().at(-1)!.body).not.toHaveProperty("points");
  });

  it("come off after a reload", async () => {
    await open();
    await customer();
    await click("Use all");
    view!.unmount();
    extra = { "POST /customers/lookup": found({ points: -20, offer: null }) };
    await open();
    expect(page()).toContain("The points were taken off: none can be used now.");
    expect(Object.values({ ...localStorage }).join("")).not.toContain('"use":"250"');
  });
});

describe("a held bill taken back", () => {
  it("shows no offer or points until they are read again", async () => {
    await open();
    await customer();
    await click("Close");
    await click("Hold");
    extra = { "POST /customers/lookup": () => new Promise<Response>(() => {}) };
    await click("1 held bill");
    await click("Take back");
    expect(page()).not.toContain("Birthday offer");
    await click("Split or give change");
    expect(said()).not.toMatch(/Birthday offer|Has 250/);
  });

  it("reads them afresh", async () => {
    await open();
    await customer();
    await click("Close");
    await click("Hold");
    extra = { "POST /customers/lookup": found({ points: 40, offer: null }) };
    await click("1 held bill");
    await click("Take back");
    expect(page()).not.toContain("Birthday offer");
  });
});

describe("a refusal about an offer the bill did not know of", () => {
  it("reads the number again and says the new total before anyone pays", async () => {
    extra = { "POST /customers/lookup": () => Promise.reject(new TypeError("offline")) };
    await open();
    await customer();
    extra = {
      "POST /bills": json(409, { error: { code: "PRICE_CHANGED", message: "Something on this bill changed.", details: { lines: [], gone: [], total: "900.00", loyalty: { offer: "birthday", points: 250, pointsPerRupee: 10, minPoints: 100, offerPercent: "10.00", offerCap: "200.00" } } }, requestId: "t" }),
    };
    await click("Save bill");
    expect(said()).toContain("Birthday offer−₹100");
    expect(said()).toContain("The total was ₹1,000, now ₹900.");
  });
});

describe("after saving", () => {
  it("says what was earned and how many points there are", async () => {
    const bill = makeBill({ lines: [{ price: "1000" }], loyalty: { offer: null, used: 0, value: "0.00", earned: 10, balance: 260 } });
    view = renderStock(<BillDone bill={bill} onClose={() => {}} />, makeMe());
    await settle();
    expect(document.body.textContent).toContain("Points earned on this bill: 10");
    expect(document.body.textContent).toContain("Points after this bill: 260");
  });
});

describe("a held bill taken back while the number can't be read", () => {
  const offline = { "POST /customers/lookup": () => Promise.reject(new TypeError("offline")) };
  const takeBackOffline = async () => {
    await open();
    await customer();
    await click("Use all");
    await click("Close");
    await click("Hold");
    extra = offline;
    await click("1 held bill");
    await click("Take back");
  };
  const paysWithPoints = async () => {
    expect(said()).toContain("Points used");
    await click("Cash");
    await click("Save bill");
    expect(posts().at(-1)!.body).toMatchObject({ points: 250 });
  };

  it("has its points again once the payment reads the same number", async () => {
    await takeBackOffline();
    extra = {};
    await click("Split or give change");
    await paysWithPoints();
  });

  it("has them after Look again", async () => {
    await takeBackOffline();
    await click("Split or give change");
    extra = {};
    await click("Look again");
    await paysWithPoints();
  });
});
