// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EMPTY_CART, addItem, setLine, type Cart } from "./cart.ts";
import { billKey, dropStored, forgetCustomers, heldBills, MAX_HELD, syncBill, useBills } from "./held-bills.ts";
import { signOut } from "./session.ts";
import { bp, vid } from "@/test/billing.ts";

const here = { shopId: "shop-a", branchId: "branch-1" };
const there = { shopId: "shop-a", branchId: "branch-2" };
const KEY = "vyom-bill:v1:shop-a:branch-1";

// The bill being made, as storage has it.
function current(where: typeof here): Cart | null {
  useBills.setState({ bills: {} });
  syncBill(where);
  const bill = useBills.getState().bills[billKey(where)]!;
  return bill === EMPTY_CART ? null : bill;
}

function cart(name = ""): Cart {
  let c = addItem(EMPTY_CART, bp(1), vid(1));
  c = setLine(c, c.lines[0]!.key, { key: "line-1" });
  c = setLine(c, "line-1", { discount: { kind: "percent", value: 1250n }, qty: "3" });
  return { ...c, discount: { kind: "amount", value: 500n }, customer: name ? { phone: "9999999999", name, gstin: "", placeOfSupply: "", address: "12 Road" } : null };
}

beforeEach(() => localStorage.clear());
afterEach(() => vi.restoreAllMocks());

describe("heldBills", () => {
  it("keeps the bill being made, discounts included, per shop and branch", () => {
    expect(current(here)).toBeNull();
    expect(heldBills.saveCurrent(here, cart("Asha"))).toBe(true);
    expect(current(here)).toEqual(cart("Asha"));
    expect(current(there)).toBeNull();
    expect(current({ shopId: "shop-b", branchId: "branch-1" })).toBeNull();
  });

  it("holds, lists, takes back and deletes, newest first", () => {
    expect(heldBills.hold(here, cart("Asha"))).toBe("ok");
    expect(heldBills.hold(here, cart("Bala"))).toBe("ok");
    const list = heldBills.list(here);
    expect(list.map((h) => h.cart.customer?.name)).toEqual(["Bala", "Asha"]);
    expect(heldBills.list(there)).toEqual([]);
    expect(heldBills.take(here, list[1]!.id)).toEqual(cart("Asha"));
    expect(heldBills.take(here, list[1]!.id)).toBeNull();
    expect(heldBills.remove(here, list[0]!.id)).toBe(true);
    expect(heldBills.list(here)).toEqual([]);
  });

  it("refuses the 21st held bill and keeps the 20", () => {
    for (let i = 0; i < MAX_HELD; i++) expect(heldBills.hold(here, cart())).toBe("ok");
    expect(MAX_HELD).toBe(20);
    expect(heldBills.hold(here, cart("late"))).toBe("full");
    expect(heldBills.list(here)).toHaveLength(20);
  });

  it.each([
    ["not JSON", "{oops"],
    ["null", "null"],
    ["another version", JSON.stringify({ v: 0, shopId: "shop-a", branchId: "branch-1", current: { lines: [] }, held: [] })],
    ["another shop's", JSON.stringify({ v: 1, shopId: "shop-z", branchId: "branch-1", current: null, held: [] })],
    ["the wrong shapes", JSON.stringify({ v: 1, shopId: "shop-a", branchId: "branch-1", current: { lines: [{ qty: 5 }] }, held: "x" })],
  ])("ignores data that is %s", (_what, text) => {
    localStorage.setItem(KEY, text);
    expect(current(here)).toBeNull();
    expect(heldBills.list(here)).toEqual([]);
    expect(heldBills.saveCurrent(here, cart())).toBe(true);
    expect(current(here)).toEqual(cart());
  });

  it("drops only the broken one of the held bills", () => {
    heldBills.hold(here, cart("Asha"));
    const data = JSON.parse(localStorage.getItem(KEY)!);
    data.held.push({ id: "x", at: 1, cart: { lines: "no" } });
    localStorage.setItem(KEY, JSON.stringify(data));
    expect(heldBills.list(here)).toHaveLength(1);
  });

  it("says so when the storage is full, and keeps what was there", () => {
    heldBills.hold(here, cart("Asha"));
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("full", "QuotaExceededError");
    });
    expect(heldBills.hold(here, cart("Bala"))).toBe("failed");
    expect(heldBills.saveCurrent(here, cart())).toBe(false);
    expect(heldBills.take(here, heldBills.list(here)[0]!.id)).toBeNull();
    expect(heldBills.list(here)).toHaveLength(1);
  });

  it("works quietly when the storage is blocked altogether", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new DOMException("no", "SecurityError");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("no", "SecurityError");
    });
    expect(current(here)).toBeNull();
    expect(heldBills.list(here)).toEqual([]);
    expect(heldBills.hold(here, cart())).toBe("failed");
    expect(() => forgetCustomers()).not.toThrow();
  });

  it("forgets every customer at sign-out and keeps the items", async () => {
    heldBills.hold(here, cart("Asha"));
    heldBills.saveCurrent(there, cart("Bala"));
    vi.stubGlobal("fetch", async () => new Response("null", { status: 200 }));
    // jsdom can't navigate, and only says so.
    await signOut();
    vi.unstubAllGlobals();
    expect(heldBills.list(here)[0]!.cart.customer).toBeNull();
    expect(heldBills.list(here)[0]!.cart.lines).toHaveLength(1);
    expect(current(there)!.customer).toBeNull();
    expect(JSON.stringify(localStorage)).not.toMatch(/Asha|Bala|9999999999|12 Road/);
  });

  it("keeps an unanswered request word for word, and at sign-out drops its customer and forbids sending it", () => {
    const body = { requestKey: "k", payments: { cash: "1.00" }, customer: { phone: "9999999999", name: "Asha" }, later: "kept" };
    const walkIn = { requestKey: "w", payments: {}, customer: null };
    const pending = { at: 1, userId: "u", userName: "Ravi" };
    heldBills.saveCurrent(here, { ...cart("Asha"), pending: { ...pending, body: body as never } });
    heldBills.saveCurrent(there, { ...cart(), pending: { ...pending, body: walkIn as never } });
    expect(current(here)!.pending!.body).toEqual(body);
    forgetCustomers();
    expect(current(here)!.pending).toMatchObject({ stripped: true, body: { requestKey: "k", customer: null } });
    expect(current(there)!.pending!.stripped).toBeUndefined();
    expect(JSON.stringify(localStorage)).not.toMatch(/Asha|9999999999/);
  });

  it("keeps the held bills when a sold bill has to be removed and there is room again", () => {
    heldBills.hold(here, cart("Asha"));
    heldBills.saveCurrent(here, cart("Bala"));
    expect(dropStored(here)).toBe(true);
    expect(current(here)).toBeNull();
    expect(heldBills.list(here)).toHaveLength(1);
  });
});
