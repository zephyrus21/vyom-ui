// @vitest-environment jsdom
import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useUIStore } from "@/lib/ui-store.ts";
import { makeBill, type BillSpec } from "@/test/bill-detail.ts";
import { billId } from "@/test/bills.ts";
import { apiError, button, field, json, typeInto } from "@/test/dom.tsx";
import type { Reply } from "@/test/products.tsx";
import { returnLine, returnState } from "@/test/returns.ts";
import { B1, B2, choice, down, makeMe, renderStock, server, settle, switchBranch } from "@/test/stock.tsx";
import type { ReturnState } from "@/shared/return-schemas.ts";
import { ReturnDialog } from "./ReturnDialog.tsx";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }), usePathname: () => "/bills" }));

const ID = billId(1);
let view: ReturnType<typeof renderStock> | null = null;
let sent: ReturnType<typeof server>["sent"] = [];
const onClose = vi.fn();
const onDone = vi.fn();
const onExchange = vi.fn();
const slip = { id: "r1", number: "MN/NC2627/0001", given: "500.00" };

async function show(o: { state?: Partial<ReturnState>; bill?: BillSpec; me?: ReturnType<typeof makeMe>; routes?: Record<string, Reply>; exchange?: boolean } = {}) {
  const api = server({
    [`GET /bills/${ID}/return`]: json(200, returnState(o.state)),
    [`POST /bills/${ID}/returns`]: json(201, slip),
    ...o.routes,
  });
  sent = api.sent;
  vi.stubGlobal("fetch", api.fetchMock);
  view = renderStock(
    <ReturnDialog bill={makeBill({ id: ID, branchId: B1, ...o.bill })} onClose={onClose} onDone={onDone} onExchange={o.exchange === false ? undefined : onExchange} />,
    o.me ?? makeMe(),
  );
  await settle();
}
const staff = (...permissions: Parameters<typeof makeMe>[0] extends infer O ? NonNullable<O extends { permissions?: infer P } ? P : never> : never) => makeMe({ role: "Staff", permissions });
const dialog = () => document.querySelector('[role="dialog"]')!;
const text = () => dialog().textContent!;
const click = async (element: HTMLElement) => {
  act(() => element.click());
  await settle();
};
const more = (name: string) => click(button(dialog(), `One more ${name}`));
const submit = () => dialog().querySelector<HTMLButtonElement>('button[type="submit"]');
const save = () => click(submit()!);
const posts = () => sent.filter((s) => s.method === "POST");
const has = (label: string) => [...dialog().querySelectorAll("label")].some((l) => l.textContent!.trim() === label);
const no = (name: string) => expect(() => button(dialog(), name)).toThrow();

afterEach(() => {
  view?.unmount();
  view = null;
  onClose.mockReset();
  onDone.mockReset();
  onExchange.mockReset();
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe("choosing what comes back", () => {
  it("counts up and down within what is left, and shows what it is worth", async () => {
    await show({ state: { lines: [returnLine(1, { name: "Running shoe" }), returnLine(2, { name: "Socks", total: "300.00", sold: "3", back: "1" })], goodsBack: "100.00", valueBack: "100.00" } });
    expect(text()).toContain("sold 3 pc, 1 came back before");
    expect(text()).not.toContain("Worth");
    await more("Socks");
    await more("Socks");
    await more("Socks");
    expect((field(dialog(), "How many Socks come back") as HTMLInputElement).value).toBe("2");
    await click(button(dialog(), "One less Socks"));
    await more("Running shoe");
    // 500 for the shoe, and the second of three pairs on running totals.
    expect(text()).toContain("Worth ₹600");
    act(() => typeInto(field(dialog(), "How many Socks come back") as HTMLInputElement, "9"));
    expect(text()).toContain("Only 2 pc can still come back.");
    await save();
    expect(posts()).toHaveLength(0);
  });

  it("does not say back twice while no way is chosen", async () => {
    await show({ bill: { payments: [{ method: "cash", amount: "400.00" }, { method: "upi", amount: "400.00" }] } });
    await more("Running shoe");
    await click(choice(dialog(), "Give ₹500 back"));
    expect(submit()!.textContent).toBe("Take back and give ₹500");
  });

  it("asks for something to come back before it saves", async () => {
    await show();
    await save();
    expect(text()).toContain("Choose what comes back.");
    expect(posts()).toHaveLength(0);
    expect(document.activeElement?.id).toBe("return-qty-1");
  });

  it("sends the lines, the reason, the way and what it showed", async () => {
    const earlier = { id: "r0", number: "MN/NC2627/0000", date: "2026-12-23", value: "100.00", given: "100.00" };
    await show({ state: { returns: [earlier] }, bill: { payments: [{ method: "upi", amount: "800.00" }] } });
    await more("Running shoe");
    await click(choice(dialog(), "Give ₹500 back"));
    expect(choice(dialog(), "UPI").checked).toBe(true);
    expect(submit()!.textContent).toBe("Take back and give ₹500 by UPI");
    act(() => typeInto(field(dialog(), "Reason (optional)") as HTMLTextAreaElement, "Too small"));
    await save();
    expect(posts()[0]!.body).toEqual({
      requestKey: expect.stringMatching(/-/),
      lines: [{ lineNo: 1, qty: "1", sellable: true }],
      reason: "Too small",
      give: "money",
      method: "upi",
      outsideRules: false,
      seen: { value: "500.00", lowered: "0.00", give: "500.00", returns: 1 },
    });
    expect(onDone).toHaveBeenCalledWith(slip);
  });

  it("starts goods of a passed date on not sellable, and names what can't go back", async () => {
    await show({
      state: {
        lines: [
          returnLine(1, { name: "Curd", passedDate: "2026-12-01" }),
          returnLine(2, { name: "Old lamp", problem: "This product or option was deleted." }),
          returnLine(3, { name: "Repair", counted: false }),
        ],
        total: "1500.00",
        standing: { open: "0.00", accountPaid: "0.00", counterPaid: "1500.00", otherOpen: "0.00" },
      },
    });
    await more("Curd");
    expect(text()).toContain("The date of these goods, 1 Dec 2026, has passed.");
    expect(choice(dialog(), "Can't be sold again").checked).toBe(true);
    await click(choice(dialog(), "Back to stock"));
    await more("Old lamp");
    await more("Repair");
    expect(text()).toContain("Nothing goes back into stock: This product or option was deleted.");
    // Only the curd has the choice.
    expect(dialog().querySelectorAll('input[name^="sellable"]')).toHaveLength(2);
    await click(choice(dialog(), "Give ₹1,500 back"));
    await save();
    expect((posts()[0]!.body as { lines: { sellable: boolean }[] }).lines.map((l) => l.sellable)).toEqual([true, true, true]);
  });

  it("has nothing to choose on a line that all came back", async () => {
    await show({ state: { lines: [returnLine(1, { name: "Running shoe", back: "1" }), returnLine(2, { name: "Socks" })] } });
    expect(text()).toContain("All of it came back before");
    no("One more Running shoe");
  });
});

describe("where the value goes", () => {
  it("offers only the ways the shop allows, with one already chosen", async () => {
    await show({ state: { ways: { money: false, exchange: false, credit: true } } });
    await more("Running shoe");
    expect(has("Give ₹500 back")).toBe(false);
    no("Exchange");
    expect(choice(dialog(), "Keep ₹500 as credit").checked).toBe(true);
    expect(field(dialog(), "Phone number")).toBeTruthy();
  });

  it("with money only, there is no credit and nothing to choose but the way", async () => {
    await show({ state: { ways: { money: true, exchange: false, credit: false } }, bill: { payments: [{ method: "cash", amount: "400.00" }, { method: "upi", amount: "400.00" }] } });
    await more("Running shoe");
    expect(has("Keep ₹500 as credit")).toBe(false);
    expect(choice(dialog(), "Give ₹500 back").checked).toBe(true);
    for (const way of ["Cash", "UPI", "Card"]) expect(choice(dialog(), way).checked).toBe(false);
    await save();
    expect(text()).toContain("Choose how you give the money back: cash, UPI or card.");
    expect(posts()).toHaveLength(0);
  });

  it("with both, chooses nothing beforehand", async () => {
    await show();
    await more("Running shoe");
    expect(choice(dialog(), "Give ₹500 back").checked).toBe(false);
    expect(choice(dialog(), "Keep ₹500 as credit").checked).toBe(false);
    await save();
    expect(text()).toContain("Choose what happens to the money.");
    expect(posts()).toHaveLength(0);
  });

  it("lowers udhaar first and then has nothing to hand out", async () => {
    await show({ state: { account: "live", standing: { open: "800.00", accountPaid: "0.00", counterPaid: "0.00", otherOpen: "0.00" } } });
    await more("Running shoe");
    expect(text()).toContain("Udhaar lowered by ₹500.");
    expect(text()).toContain("Nothing is handed out.");
    expect(dialog().querySelectorAll('input[name="give"]')).toHaveLength(0);
    expect(text()).not.toContain("₹0");
    expect(submit()!.textContent).toBe("Take back and lower udhaar by ₹500");
    await save();
    expect(posts()[0]!.body).toMatchObject({ give: null, seen: { value: "500.00", lowered: "500.00", give: "0.00" } });
    expect(posts()[0]!.body).not.toHaveProperty("method");
  });

  it("says what was written off or let go is not given back", async () => {
    await show({
      state: {
        account: "live",
        lines: [returnLine(1, { name: "Running shoe" })],
        total: "500.00",
        short: "5.00",
        standing: { open: "0.00", accountPaid: "0.00", counterPaid: "395.00", otherOpen: "0.00" },
      },
    });
    await more("Running shoe");
    expect(text()).toContain("Worth ₹495");
    expect(text()).toContain("₹5 was let go when these goods were sold, so it is not part of that.");
    expect(text()).toContain("₹100 was written off, so it is not given back. After this return that write-off can't be undone.");
    expect(has("Give ₹395 back")).toBe(true);
  });

  it("says what pays off other bills, and that credit would too", async () => {
    await show({ state: { account: "live", standing: { open: "0.00", accountPaid: "500.00", counterPaid: "300.00", otherOpen: "200.00" } } });
    await more("Running shoe");
    expect(text()).toContain("₹200 pays off what the customer owes on other bills.");
    expect(has("Give ₹300 back")).toBe(true);
  });

  it.each([
    ["a walk-in", null],
    ["a deleted customer", "deleted" as const],
  ])("takes a phone number for credit from %s", async (_, account) => {
    await show({ state: { account, customerName: "Meena" } });
    await more("Running shoe");
    await click(choice(dialog(), "Keep ₹500 as credit"));
    await save();
    expect(text()).toContain("Type the phone number of the customer who keeps the credit.");
    expect(posts()).toHaveLength(0);
    act(() => typeInto(field(dialog(), "Phone number") as HTMLInputElement, "98765 43210"));
    await save();
    expect(posts()[0]!.body).toMatchObject({ give: "credit", customer: { phone: "9876543210", name: account === null ? "Meena" : "" } });
  });

  it("asks no number for a live account", async () => {
    await show({ state: { account: "live" } });
    await more("Running shoe");
    await click(choice(dialog(), "Keep ₹500 as credit"));
    await save();
    expect(posts()[0]!.body).not.toHaveProperty("customer");
  });

  it("shows the invoice reminder when its tax can't be lowered", async () => {
    await show({ state: { kind: "gst", lateForGst: true } });
    expect(text()).toContain("too old for its tax to be lowered");
  });
});

describe("a shop that only exchanges", () => {
  const ways = { money: false, exchange: true, credit: false };
  it("offers Exchange and no other way", async () => {
    await show({ state: { ways } });
    await more("Running shoe");
    expect(text()).toContain("This shop takes goods back only in exchange for other goods.");
    expect(submit()).toBeNull();
    await click(button(dialog(), "Exchange"));
    expect(onExchange).toHaveBeenCalledWith(returnState({ ways }), [{ lineNo: 1, qty: "1", sellable: true }], "", false);
    expect(posts()).toHaveLength(0);
  });

  it("has no Exchange without bill.create, and says who can", async () => {
    await show({ state: { ways }, me: staff("bill.return") });
    no("Exchange");
    expect(text()).toContain("Someone who makes bills can do the exchange.");
  });

  it("has no Exchange before the screen for it is there", async () => {
    await show({ state: { ways }, exchange: false });
    no("Exchange");
  });

  it("asks what comes back before it opens the exchange", async () => {
    await show();
    await click(button(dialog(), "Exchange"));
    expect(onExchange).not.toHaveBeenCalled();
    expect(text()).toContain("Choose what comes back.");
  });

  it("has no Exchange where the shop does not exchange", async () => {
    await show({ state: { ways: { money: true, exchange: false, credit: true } } });
    no("Exchange");
  });

  it("says the shop takes nothing back when every way is off", async () => {
    await show({ state: { ways: { money: false, exchange: false, credit: false } } });
    expect(text()).toContain("This shop doesn't take returns.");
    expect(submit()).toBeNull();
    no("Exchange");
  });
});

describe("outside the rules", () => {
  const late = { late: true, lastDay: "2026-12-20" };

  it("is refused without the right, saying why", async () => {
    await show({ state: late, me: staff("bill.return", "bill.create") });
    await more("Running shoe");
    expect(text()).toContain("The time to return this ended on 20 Dec 2026. Only someone who may return outside the rules can take it. Ask the owner.");
    expect(submit()).toBeNull();
    no("Exchange");
  });

  it("needs a tick and a reason with the right", async () => {
    await show({ state: late });
    await more("Running shoe");
    await click(choice(dialog(), "Give ₹500 back"));
    await click(choice(dialog(), "Cash"));
    await save();
    expect(text()).toContain("Tick this to take it anyway.");
    expect(text()).toContain("Please give a reason.");
    expect(posts()).toHaveLength(0);
    await click(choice(dialog(), "Take it back anyway"));
    act(() => typeInto(field(dialog(), "Reason") as HTMLTextAreaElement, "Faulty"));
    await save();
    expect(posts()[0]!.body).toMatchObject({ outsideRules: true, reason: "Faulty" });
  });

  it.each([
    ["late goods", { late: true, lastDay: "2026-12-20" }, "The time to return this ended on 20 Dec 2026."],
    ["a product that can't be returned", { lines: [returnLine(1, { name: "Running shoe", returnable: false })] }, "Running shoe is marked \"Can't be returned\"."],
  ])("lets a shop that only exchanges pass %s, saying why", async (_, state, why) => {
    await show({ state: { ...state, ways: { money: false, credit: false, exchange: true } } });
    await more("Running shoe");
    expect(text()).toContain(why);
    await click(button(dialog(), "Exchange"));
    expect(text()).toContain("Tick this to take it anyway.");
    expect(onExchange).not.toHaveBeenCalled();
    await click(choice(dialog(), "Take it back anyway"));
    act(() => typeInto(field(dialog(), "Reason") as HTMLTextAreaElement, "Faulty"));
    await click(button(dialog(), "Exchange"));
    expect(onExchange).toHaveBeenCalledWith(expect.anything(), expect.anything(), "Faulty", true);
  });

  it("counts a product that can't be returned, only once it is chosen", async () => {
    await show({ state: { lines: [returnLine(1, { name: "Curd", returnable: false }), returnLine(2, { name: "Socks" })] }, me: staff("bill.return") });
    await more("Socks");
    expect(submit()).not.toBeNull();
    await more("Curd");
    expect(text()).toContain("Curd is marked \"Can't be returned\".");
    expect(submit()).toBeNull();
  });
});

describe("answers", () => {
  const ready = async (routes: Record<string, Reply>, state: Partial<ReturnState> = {}) => {
    await show({ state, routes, bill: { payments: [{ method: "cash", amount: "800.00" }] } });
    await more("Running shoe");
    await click(choice(dialog(), "Give ₹500 back"));
  };

  it("RETURN_CHANGED shows the new figures and does not save by itself", async () => {
    const now = returnState({ standing: { open: "100.00", accountPaid: "0.00", counterPaid: "700.00", otherOpen: "0.00" } });
    await ready({
      [`POST /bills/${ID}/returns`]: () => json(409, { error: { code: "RETURN_CHANGED", message: "Check the new figures.", details: now } }),
    });
    await save();
    expect(text()).toContain("Check the new figures.");
    expect(text()).toContain("Udhaar lowered by ₹100.");
    expect(has("Give ₹400 back")).toBe(true);
    expect(posts()).toHaveLength(1);
  });

  it("freezes after a lost answer, warns before a reload, and sends the same request again", async () => {
    let calls = 0;
    await ready({ [`POST /bills/${ID}/returns`]: () => (++calls === 1 ? down() : json(201, slip)) });
    await save();
    expect(text()).toContain("may or may not have been saved");
    expect(dialog().querySelector("fieldset")!.disabled).toBe(true);
    const leave = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(leave);
    expect(leave.defaultPrevented).toBe(true);
    await click(button(dialog(), "Try again"));
    expect(posts()[1]!.body).toEqual(posts()[0]!.body);
    expect(onDone).toHaveBeenCalledWith(slip);
  });

  it("says to check the bill when the branch changes with an answer lost", async () => {
    await ready({ [`POST /bills/${ID}/returns`]: () => down() });
    await save();
    switchBranch(B2, makeMe().shop.id);
    await settle();
    expect(useUIStore.getState().message).toBe("Branch changed. Check the bill before you enter it again.");
    expect(onClose).toHaveBeenCalled();
  });

  it("closing after a lost answer says to look at the bill", async () => {
    await ready({ [`POST /bills/${ID}/returns`]: () => down() });
    await save();
    await click(button(dialog(), "Close"));
    expect(text()).toContain("check the bill");
    expect(onClose).not.toHaveBeenCalled();
  });

  it("an answer that can't be read is a lost one", async () => {
    await ready({ [`POST /bills/${ID}/returns`]: json(201, {}) });
    await save();
    expect(text()).toContain("may or may not have been saved");
    expect(onDone).not.toHaveBeenCalled();
  });

  it.each(["RETURN_CHANGED", "RETURN_NOT_ALLOWED"])("%s after a lost answer shows no doubt: the key was looked for first", async (code) => {
    let calls = 0;
    await ready({
      [`POST /bills/${ID}/returns`]: () => (++calls === 1 ? down() : json(409, { error: { code, message: "No.", details: returnState() } })),
    });
    await save();
    await click(button(dialog(), "Try again"));
    expect(text()).toContain("No.");
    expect(text()).not.toContain("may have been saved");
  });

  it("can be closed and tried again when the state can't be read", async () => {
    let ok = false;
    await show({ routes: { [`GET /bills/${ID}/return`]: () => (ok ? json(200, returnState()) : apiError(500, "INTERNAL", "Something went wrong.")) } });
    ok = true;
    await click(button(dialog(), "Try again"));
    expect(text()).toContain("Running shoe");
  });
});

describe("points, before saving", () => {
  const loyalty = { points: 0, used: 495, earned: 5, earnPoints: 1, earnPer: "100.00", paid: "500.00", carried: [null], offer: null, offerIfAllBack: null, offerLines: [] };
  it("says what comes back and what is taken", async () => {
    await show({ state: { lines: [returnLine(1, { name: "Socks" })], total: "500.00", account: "live", loyalty } });
    expect(text()).not.toMatch(/point/i);
    await more("Socks");
    expect(text()).toContain("Points used on the bill, given back: 495");
    expect(text()).toContain("Points taken back: 5");
  });
  it("keeps a swapped line's carried points with that line", async () => {
    const lines = [returnLine(1, { name: "Shoe" }), returnLine(2, { name: "Socks" })];
    await show({ state: { lines, total: "1000.00", account: "live", loyalty: { ...loyalty, used: 300, earned: 7, carried: [{ used: 300, earned: 7 }, null] } } });
    await more("Socks");
    expect(text()).not.toContain("given back");
    await more("Shoe");
    expect(text()).toContain("Points used on the bill, given back: 300");
  });
  it("says nothing of points without loyalty", async () => {
    await show({ state: { lines: [returnLine(1, { name: "Socks" })] } });
    await more("Socks");
    expect(text()).not.toMatch(/point/i);
  });
});
