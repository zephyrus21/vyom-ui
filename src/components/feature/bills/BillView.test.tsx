// @vitest-environment jsdom
import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { apiError, button, field, json, typeInto } from "@/test/dom.tsx";
import { makeBill, type BillSpec } from "@/test/bill-detail.ts";
import { billId, preview } from "@/test/bills.ts";
import type { Reply } from "@/test/products.tsx";
import { B1, B2, down, held, makeMe, renderStock, server, settle } from "@/test/stock.tsx";
import { returnState } from "@/test/returns.ts";
import type { CancelPreview } from "@/shared/billing-schemas.ts";
import { BillView } from "./BillView.tsx";

const ID = billId(1);
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }), usePathname: () => "/bills" }));
// The slip has its own tests; here only which return is opened.
vi.mock("@/components/feature/returns/ReturnView.tsx", () => ({
  ReturnView: ({ returnId, onClose, onOpenBill }: { returnId: string; onClose: () => void; onOpenBill?: (id: string) => void }) => (
    <div role="dialog">
      <p>{`slip ${returnId}`}</p>
      <button onClick={onClose}>Close slip</button>
      <button onClick={() => onOpenBill?.("00000000-0000-4000-8000-000000000002")}>Open other bill</button>
    </div>
  ),
}));

let view: ReturnType<typeof renderStock> | null = null;
let sent: ReturnType<typeof server>["sent"] = [];
const onClose = vi.fn();
const onChanged = vi.fn();

const bill = (o: BillSpec = {}) => makeBill({ id: ID, branchId: B1, lines: [{ name: "Wood screw", price: "500" }], ...o });
const done = (o: BillSpec = {}, extra: object = {}) => ({
  ...bill({ cancelled: { at: "2026-12-24T10:00:00.000Z", byName: "Ravi", reason: "Wrong item", returnedMethod: "cash", returnedAmount: "500.00", noCash: false }, ...o }),
  notReturned: [],
  ...extra,
});

async function show({ of = bill(), figures = preview(), routes = {}, me = makeMe() }: { of?: ReturnType<typeof bill>; figures?: CancelPreview; routes?: Record<string, Reply>; me?: ReturnType<typeof makeMe> } = {}) {
  const api = server({
    "GET /bills/:id": Response.json(of),
    [`GET /bills/${ID}/cancel`]: Response.json(figures),
    [`POST /bills/${ID}/cancel`]: Response.json(done()),
    ...routes,
  });
  sent = api.sent;
  vi.stubGlobal("fetch", api.fetchMock);
  view = renderStock(<BillView billId={ID} onClose={onClose} onChanged={onChanged} />, me);
  await settle();
}
const body = () => document.body;
const dialog = () => document.querySelector('[role="dialog"]')!;
// What is on screen: the hidden copy that Print takes is left out.
const text = () => {
  const copy = dialog().cloneNode(true) as HTMLElement;
  copy.querySelectorAll("[hidden]").forEach((e) => e.remove());
  return copy.textContent!;
};
const click = async (element: HTMLElement) => {
  act(() => element.click());
  await settle();
};
const posts = () => sent.filter((s) => s.method === "POST");
const byText = (start: string) => [...body().querySelectorAll("button")].find((b) => b.textContent!.startsWith(start))!;
const confirm = () => dialog().querySelector<HTMLButtonElement>('button[type="submit"]')!;
const reason = (value: string) => act(() => typeInto(field(body(), "Reason for cancelling") as HTMLTextAreaElement, value));
const radio = (label: RegExp) => [...body().querySelectorAll("label")].find((l) => label.test(l.textContent!))!.querySelector("input")!;
const open = () => click(button(body(), "Cancel bill"));

afterEach(() => {
  view?.unmount();
  view = null;
  onClose.mockReset();
  onChanged.mockReset();
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe("the bill", () => {
  it("shows the slip, the print bar and Cancel bill", async () => {
    await show();
    expect(text()).toContain("Wood screw");
    expect(dialog().querySelector(".receipt")).not.toBeNull();
    expect(button(body(), "Print")).toBeTruthy();
    expect(dialog().textContent).toContain("Duplicate");
    expect(button(body(), "Cancel bill")).toBeTruthy();
  });

  it("has no Cancel without bill.cancel, and no Print without bill.print", async () => {
    await show({ me: makeMe({ role: "Staff", permissions: ["bill.history"] }) });
    expect(text()).toContain("Wood screw");
    expect(() => button(body(), "Cancel bill")).toThrow();
    expect(() => button(body(), "Print")).toThrow();
  });

  it("shows who cancelled and why, and offers no second cancel", async () => {
    await show({ of: done() });
    expect(text()).toContain("Cancelled by Ravi");
    expect(text()).toContain("Reason: Wrong item");
    expect(() => button(body(), "Cancel bill")).toThrow();
  });

  it("says to switch the branch for a bill of another one", async () => {
    await show({ of: bill({ branchId: B2 }) });
    expect(text()).toContain("This bill is from Annex. Switch to that branch to cancel it or take a return.");
    expect(() => button(body(), "Cancel bill")).toThrow();
  });

  it("says a closed branch needs the owner", async () => {
    const me = makeMe({ role: "Staff", permissions: ["bill.cancel"], branches: [{ id: B1, name: "Main", code: "MN", isOpen: false }] });
    await show({ me });
    expect(text()).toContain("This branch is closed.");
    expect(() => button(body(), "Cancel bill")).toThrow();
  });

  it("offers Try again when it cannot be read", async () => {
    let ok = false;
    await show({ routes: { "GET /bills/:id": () => (ok ? Response.json(bill()) : json(500, {})) } });
    ok = true;
    await click(button(body(), "Try again"));
    expect(text()).toContain("Wood screw");
  });
});

describe("cancelling", () => {
  it("shows both balances with nothing chosen, and names the choice on the button", async () => {
    await show({ of: bill({ payments: [{ method: "cash", amount: "300.00" }, { method: "upi", amount: "200.00" }] }) });
    await open();
    expect(text()).toContain("The customer owes ₹300 now.");
    expect(text()).toContain("Give back ₹500");
    expect(text()).toContain("After this the customer will owe ₹300.");
    expect(text()).toContain("Keep ₹500 as credit");
    expect(text()).toContain("After this the shop will hold ₹200 of the customer's money.");
    expect(text()).toContain("Goes back into stock: 2 box");
    expect(radio(/^Give back/).checked).toBe(false);
    expect(radio(/^Keep/).checked).toBe(false);
    expect(confirm().textContent).toBe("Cancel bill");
    await click(radio(/^Give back/));
    for (const way of [/^Cash$/, /^UPI$/, /^Card$/]) expect(radio(way).checked).toBe(false);
    await click(radio(/^UPI$/));
    expect(confirm().textContent).toBe("Cancel bill and give back ₹500 by UPI");
    await click(radio(/^Keep/));
    expect(confirm().textContent).toBe("Cancel bill and keep ₹500 as credit");
  });

  it.each([
    ["one way", [{ method: "upi" as const, amount: "500.00" }], /^UPI$/],
    ["two ways", [{ method: "cash" as const, amount: "300.00" }, { method: "upi" as const, amount: "200.00" }], null],
    ["udhaar and cash", [{ method: "cash" as const, amount: "300.00" }, { method: "udhaar" as const, amount: "200.00" }], null],
  ])("starts the way back on the way the bill was paid: %s", async (_, payments, chosen) => {
    await show({ of: bill({ payments }) });
    await open();
    await click(radio(/^Give back/));
    for (const way of [/^Cash$/, /^UPI$/, /^Card$/]) expect(radio(way).checked, String(way)).toBe(String(way) === String(chosen));
  });

  it("needs a reason, a choice and a way, and sends nothing before", async () => {
    await show({ of: bill({ payments: [{ method: "cash", amount: "300.00" }, { method: "upi", amount: "200.00" }] }) });
    await open();
    await click(confirm());
    expect(text()).toContain("Please give a reason.");
    expect(document.activeElement).toBe(field(body(), "Reason for cancelling"));
    expect(text()).toContain("Choose what happens to the money.");
    reason("Wrong item");
    await click(radio(/^Give back/));
    await click(confirm());
    expect(text()).toContain("Choose how you give the money back: cash, UPI or card.");
    expect(posts()).toEqual([]);
  });

  it("names lines that cannot go back, loose pieces and the earlier month", async () => {
    const figures = preview({
      earlierMonth: true,
      lines: [
        { name: "Old paint", unitName: "tin", inPieces: false, qty: "1", counted: true, problem: "Its unit was changed." },
        { name: "Screw", unitName: "pcs", inPieces: true, qty: "30", counted: true, problem: null },
        { name: "Repair", unitName: "job", inPieces: false, qty: "1", counted: false, problem: null },
      ],
    });
    await show({ of: bill({ seller: { ...bill().seller, gstin: "29ABCDE1234F1Z5" } }), figures });
    await open();
    expect(text()).toContain("Old paint");
    expect(text()).toContain("Its unit was changed.");
    expect(text()).toContain("Does not go back");
    expect(text()).toContain("30 pcs");
    expect(text()).toContain("as loose pieces");
    expect(text()).not.toContain("Repair");
    expect(text()).toContain("This bill is from an earlier month. GST may already have been filed for it.");
  });

  it("says nothing of GST to a shop without a GSTIN", async () => {
    await show({ figures: preview({ earlierMonth: true }) });
    await open();
    expect(text()).not.toContain("GST");
  });

  it("only gives back for a deleted customer", async () => {
    await show({ figures: preview({ account: "deleted", balance: null, balanceIfGiven: null, balanceIfKept: null }) });
    await open();
    expect(text()).toContain("This customer was deleted, so the money can only be given back.");
    expect(text()).toContain("Give back ₹500");
    expect(text()).not.toContain("as credit");
    reason("Wrong item");
    await click(radio(/^Cash$/));
    await click(confirm());
    expect(posts()[0]!.body).toMatchObject({ money: "give_back", method: "cash", seenGiveBack: "500.00", reason: "Wrong item" });
  });

  it("asks for no money choice when there is nothing to give back", async () => {
    await show({ figures: preview({ paid: "0.00", udhaar: "500.00", giveBack: "0.00", balance: "800.00", balanceIfGiven: "300.00", balanceIfKept: "300.00" }) });
    await open();
    expect(text()).toContain("₹500 of udhaar from this bill comes off the account.");
    expect(text()).toContain("After this the customer will owe ₹300.");
    expect(body().querySelector('input[type="radio"]')).toBeNull();
    expect(confirm().textContent).toBe("Cancel bill and take ₹500 off udhaar");
    reason("Wrong item");
    await click(confirm());
    expect(posts()[0]!.body).toMatchObject({ money: "give_back", seenGiveBack: "0.00" });
    expect(posts()[0]!.body).not.toHaveProperty("method");
  });

  it("goes back to the button that opened it, and Keep the bill sends nothing", async () => {
    await show();
    await open();
    await click(button(body(), "Keep the bill"));
    expect(document.activeElement).toBe(button(body(), "Cancel bill"));
    expect(posts()).toEqual([]);
  });

  it("shows what was given back and what to enter by hand", async () => {
    await show({
      routes: { [`POST /bills/${ID}/cancel`]: Response.json(done({}, { notReturned: [{ line: 0, name: "Wood screw", problem: "Its unit was changed." }] })) },
    });
    await open();
    reason("Wrong item");
    await click(radio(/^Give back/));
    await click(radio(/^Cash$/));
    await click(confirm());
    const notice = body().querySelector('[data-testid="cancel-done"]')!;
    expect(notice.textContent).toContain("Bill cancelled.");
    expect(notice.textContent).toContain("Give the customer ₹500 in cash.");
    expect(notice.textContent).toContain("Stock did not go back");
    expect(notice.textContent).toContain("Wood screw, 1 pc: Its unit was changed.");
    expect(document.activeElement).toBe(notice);
    expect(onChanged).toHaveBeenCalledTimes(1);
    expect(() => button(body(), "Cancel bill")).toThrow();
  });

  it("says what was kept as credit", async () => {
    await show({
      routes: {
        [`POST /bills/${ID}/cancel`]: Response.json(done({ cancelled: { at: "2026-12-24T10:00:00.000Z", byName: "Ravi", reason: "x", returnedMethod: null, returnedAmount: "0.00", noCash: false } })),
      },
    });
    await open();
    reason("x");
    await click(radio(/^Keep/));
    await click(confirm());
    expect(text()).toContain("₹500 is kept as credit on the customer's account.");
  });

  it("shows new figures, keeps what was typed, and cancels only on a new press", async () => {
    let calls = 0;
    const changed = preview({ giveBack: "450.00", overpaid: "0.00", balanceIfGiven: "0.00" });
    await show({
      routes: {
        [`POST /bills/${ID}/cancel`]: () =>
          calls++ === 0 ? json(409, { error: { code: "CANCEL_CHANGED", message: "Something changed.", details: changed } }) : Response.json(done()),
      },
    });
    await open();
    reason("Wrong item");
    await click(radio(/^Give back/));
    await click(radio(/^Cash$/));
    await click(confirm());
    expect(posts()).toHaveLength(1);
    expect(text()).toContain("Something changed.");
    expect(text()).toContain("Give back ₹450");
    // The message has the focus, not a button: a scanner's Enter must not count as the new press.
    expect(document.activeElement!.getAttribute("role")).toBe("alert");
    expect((field(body(), "Reason for cancelling") as HTMLTextAreaElement).value).toBe("Wrong item");
    expect(radio(/^Give back/).checked).toBe(true);
    expect(radio(/^Cash$/).checked).toBe(true);
    await click(confirm());
    expect(posts()[1]!.body!.seenGiveBack).toBe("450.00");
    expect(posts()[1]!.body!.requestKey).not.toBe(posts()[0]!.body!.requestKey);
  });

  it("drops a choice that is no longer possible", async () => {
    const changed = preview({ account: "deleted", balance: null, balanceIfGiven: null, balanceIfKept: null });
    await show({ of: bill({ payments: [{ method: "cash", amount: "300.00" }, { method: "upi", amount: "200.00" }] }), routes: { [`POST /bills/${ID}/cancel`]: json(409, { error: { code: "CANCEL_CHANGED", message: "Changed.", details: changed } }) } });
    await open();
    reason("x");
    await click(radio(/^Keep/));
    await click(confirm());
    expect(text()).not.toContain("as credit");
    expect(confirm().textContent).toBe("Cancel bill and give back ₹500");
    await click(confirm());
    expect(posts()).toHaveLength(1);
  });

  it("shows the bill as it is when someone else cancelled it", async () => {
    let reads = 0;
    await show({
      routes: {
        "GET /bills/:id": () => Response.json(reads++ === 0 ? bill() : done()),
        [`POST /bills/${ID}/cancel`]: apiError(409, "ALREADY_CANCELLED", "This bill is already cancelled."),
      },
    });
    await open();
    reason("x");
    await click(radio(/^Keep/));
    await click(confirm());
    expect(text()).toContain("This bill is already cancelled.");
    expect(text()).toContain("Cancelled by Ravi");
    expect(onChanged).toHaveBeenCalled();
    expect(body().querySelector('[data-testid="cancel-done"]')).toBeNull();
  });

  it("says only that it is already cancelled, since the bill below says who and why", async () => {
    let reads = 0;
    await show({
      routes: {
        "GET /bills/:id": () => Response.json(reads++ === 0 ? bill() : done()),
        [`POST /bills/${ID}/cancel`]: apiError(409, "ALREADY_CANCELLED", "This bill is already cancelled. Reload it to see who cancelled it and why."),
      },
    });
    await open();
    reason("x");
    await click(radio(/^Keep/));
    await click(confirm());
    expect(text()).toContain("This bill is already cancelled.");
    expect(text()).not.toContain("Reload it");
    expect(text()).toContain("Cancelled by Ravi");
  });

  it("opens straight on the cancelled bill when the preview says so", async () => {
    let reads = 0;
    await show({
      routes: {
        "GET /bills/:id": () => Response.json(reads++ === 0 ? bill() : done()),
        [`GET /bills/${ID}/cancel`]: apiError(409, "ALREADY_CANCELLED", "This bill is already cancelled."),
      },
    });
    await open();
    expect(text()).toContain("Cancelled by Ravi");
  });

  it.each([
    ["a lost answer", () => down(), "may or may not have been saved"],
    ["BUSY", () => apiError(503, "BUSY", "Vyom is busy. Try again."), "Vyom is busy."],
  ])("freezes on %s and sends the same key and body again", async (_, fail, message) => {
    let calls = 0;
    await show({ routes: { [`POST /bills/${ID}/cancel`]: () => (calls++ === 0 ? (fail() as Response) : Response.json(done())) } });
    await open();
    reason("x");
    await click(radio(/^Keep/));
    await click(confirm());
    expect(text()).toContain(message);
    expect(dialog().querySelector("fieldset")!.disabled).toBe(true);
    await click(confirm());
    expect(posts()).toHaveLength(1);
    await click(button(body(), "Try again"));
    expect(posts()[1]!.body).toEqual(posts()[0]!.body);
    expect(text()).toContain("Bill cancelled.");
  });

  it("warns before a reload only while the answer to a cancel is missing", async () => {
    let calls = 0;
    await show({ routes: { [`POST /bills/${ID}/cancel`]: () => (calls++ === 0 ? (down() as Response) : Response.json(done())) } });
    const warned = () => {
      const leaving = new Event("beforeunload", { cancelable: true });
      window.dispatchEvent(leaving);
      return leaving.defaultPrevented;
    };
    await open();
    expect(warned()).toBe(false);
    reason("x");
    await click(radio(/^Keep/));
    await click(confirm());
    expect(warned()).toBe(true);
    await click(button(body(), "Try again"));
    expect(warned()).toBe(false);
  });

  it("warns before closing after a lost answer, then shows the bill as it is", async () => {
    let reads = 0;
    await show({ routes: { "GET /bills/:id": () => Response.json(reads++ === 0 ? bill() : done()), [`POST /bills/${ID}/cancel`]: () => down() } });
    await open();
    reason("x");
    await click(radio(/^Keep/));
    await click(confirm());
    await click(byText("Close"));
    // The X button and "Close" both only ask.
    await click(button(body(), "Close"));
    expect(text()).toContain("The bill may already be cancelled.");
    expect(onClose).not.toHaveBeenCalled();
    const sure = [...dialog().querySelectorAll("button")].filter((b) => b.textContent === "Close").at(-1)!;
    await click(sure);
    expect(text()).toContain("Cancelled by Ravi");
    expect(onChanged).toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("cannot be closed while it is saving", async () => {
    const slow = held();
    await show({ routes: { [`POST /bills/${ID}/cancel`]: () => slow.answer } });
    await open();
    reason("x");
    await click(radio(/^Keep/));
    await click(confirm());
    expect(button(body(), "Close").disabled).toBe(true);
    await click(confirm());
    expect(posts()).toHaveLength(1);
    await slow.release(Response.json(done()));
  });

  it("sends once when Try again is pressed twice", async () => {
    const slow = held();
    let calls = 0;
    await show({ routes: { [`POST /bills/${ID}/cancel`]: () => (calls++ === 0 ? down() : slow.answer) } });
    await open();
    reason("x");
    await click(radio(/^Keep/));
    await click(confirm());
    await click(button(body(), "Try again"));
    await click(button(body(), "Try again"));
    expect(posts()).toHaveLength(2);
    await slow.release(Response.json(done()));
  });

  it("shows any other refusal and stays usable", async () => {
    await show({ routes: { [`POST /bills/${ID}/cancel`]: apiError(403, "BRANCH_CLOSED", "This branch is closed. Ask the owner.") } });
    await open();
    reason("x");
    await click(radio(/^Keep/));
    await click(confirm());
    expect(text()).toContain("This branch is closed. Ask the owner.");
    expect(dialog().querySelector("fieldset")!.disabled).toBe(false);
  });

  it("says the first try may have been saved when the second is refused before it was looked for", async () => {
    let calls = 0;
    await show({ routes: { [`POST /bills/${ID}/cancel`]: () => (calls++ === 0 ? down() : apiError(403, "FORBIDDEN", "No.")) } });
    await open();
    reason("x");
    await click(radio(/^Keep/));
    await click(confirm());
    await click(button(body(), "Try again"));
    expect(text()).toContain("Your first try may have been saved.");
  });

  it("offers Try again when the preview cannot be read", async () => {
    let ok = false;
    await show({ routes: { [`GET /bills/${ID}/cancel`]: () => (ok ? Response.json(preview()) : json(500, {})) } });
    await open();
    ok = true;
    await click(button(body(), "Try again"));
    expect(text()).toContain("Give back ₹500");
  });
});

describe("returns on a bill", () => {
  const R1 = "99999999-9999-4999-8999-999999999999";
  const made = { id: R1, number: "MN/NC2627/0001", date: "2026-12-24", value: "500.00" };
  const slip = { id: R1, number: "MN/NC2627/0001", given: "500.00", givenMethod: "cash", kept: "0.00", lowered: "0.00" };
  const ways = (o: object = {}) => ({ "GET /shop/settings": Response.json({ returnMoney: true, returnExchange: true, returnCredit: true, ...o }) });
  const none = (name: string) => expect(() => button(body(), name)).toThrow();
  const half = () => {
    const of = bill({ returns: [made] });
    of.lines[0]!.qty = "2";
    of.lines[0]!.returned = "1";
    return of;
  };

  it("offers Return items with bill.return, a way on and something left", async () => {
    await show({ routes: ways() });
    expect(button(body(), "Return items")).toBeTruthy();
  });

  it.each([
    ["without the right", { me: makeMe({ role: "Staff", permissions: ["bill.history", "bill.cancel"] }), routes: ways() }],
    ["with every way off", { routes: ways({ returnMoney: false, returnExchange: false, returnCredit: false }) }],
    ["on a cancelled bill", { of: done(), routes: ways() }],
    ["when all came back", { of: bill({ lines: [{ name: "Wood screw", price: "500" }], returns: [made] }), routes: ways(), all: true }],
  ])("has no Return items %s", async (_, o) => {
    if ("all" in o) o.of.lines[0]!.returned = "1";
    await show(o);
    none("Return items");
  });

  it.each([
    ["to a person without the right", { me: makeMe({ role: "Staff", permissions: ["bill.history"] }), routes: ways() }, "You can't take returns. Ask someone who can."],
    ["in a shop that takes nothing back", { routes: ways({ returnMoney: false, returnExchange: false, returnCredit: false }) }, "This shop doesn't take goods back."],
  ])("says why there is no Return items %s", async (_, o, why) => {
    await show(o);
    expect(text()).toContain(why);
  });

  it("says nothing of returns on a cancelled bill", async () => {
    await show({ of: done(), routes: ways(), me: makeMe({ role: "Staff", permissions: ["bill.history"] }) });
    expect(text()).not.toContain("take returns");
  });

  it("gives the focus back to where it was opened from, also after a form took its place", async () => {
    const row = document.body.appendChild(document.createElement("button"));
    row.focus();
    await show({ routes: { ...ways(), [`GET /bills/${ID}/return`]: Response.json(returnState()) } });
    await click(button(body(), "Return items"));
    await click(button(body(), "Cancel"));
    view!.unmount();
    view = null;
    expect(document.activeElement).toBe(row);
    row.remove();
  });

  it.each(["returnMoney", "returnExchange", "returnCredit"])("offers it with only %s on", async (only) => {
    await show({ routes: ways({ returnMoney: false, returnExchange: false, returnCredit: false, [only]: true }) });
    expect(button(body(), "Return items")).toBeTruthy();
  });

  it("says to switch the branch, or to ask the owner for a closed one", async () => {
    await show({ of: bill({ branchId: B2 }), routes: ways() });
    expect(text()).toContain("This bill is from Annex. Switch to that branch to cancel it or take a return.");
    none("Return items");
    view!.unmount();
    const me = makeMe({ role: "Staff", permissions: ["bill.return"], branches: [{ id: B1, name: "Main", code: "MN", isOpen: false }] });
    await show({ me, routes: ways() });
    expect(text()).toContain("This branch is closed. Ask the owner to take the return, or to open the branch.");
    none("Return items");
  });

  it("hides Cancel once something came back, and says why", async () => {
    await show({ of: half(), routes: ways() });
    none("Cancel bill");
    expect(text()).toContain("Something on this bill has been returned, so it can't be cancelled.");
    expect(button(body(), "Return items")).toBeTruthy();
  });

  it("lists the returns, and opens a slip", async () => {
    await show({ of: half(), routes: ways() });
    expect(text()).toContain("24 Dec 2026");
    await click(button(body(), "MN/NC2627/0001"));
    expect(dialog().textContent).toContain(`slip ${R1}`);
    await click(button(body(), "Close slip"));
    expect(document.activeElement?.textContent).toBe("MN/NC2627/0001");
  });

  it("names a return without a button to a person who may not open it", async () => {
    await show({ of: bill({ branchId: B2, returns: [made] }), me: makeMe({ role: "Staff", permissions: ["bill.return"] }), routes: ways() });
    expect(text()).toContain("MN/NC2627/0001");
    none("MN/NC2627/0001");
  });

  it("links the new bill of an exchange to its return", async () => {
    await show({ of: bill({ exchangeOf: { returnId: R1, number: "MN/NC2627/0001" } }), routes: ways() });
    expect(text()).toContain("Exchange for return");
    await click(button(body(), "MN/NC2627/0001"));
    expect(dialog().textContent).toContain(`slip ${R1}`);
  });

  it("opens another bill from a slip", async () => {
    const other = makeBill({ id: billId(2), number: "MN/N2627/0002", branchId: B1 });
    await show({ of: half(), routes: { ...ways(), [`GET /bills/${billId(2)}`]: Response.json(other) } });
    await click(button(body(), "MN/NC2627/0001"));
    await click(button(body(), "Open other bill"));
    expect(dialog().textContent).toContain("Bill MN/N2627/0002");
  });

  it("after a return shows the slip, then what to do, and reads the bill again", async () => {
    let returned = false;
    await show({
      routes: {
        ...ways(),
        "GET /bills/:id": () => Response.json(returned ? half() : bill()),
        [`GET /bills/${ID}/return`]: Response.json(returnState()),
        [`POST /bills/${ID}/returns`]: () => ((returned = true), Response.json(slip, { status: 201 })),
      },
    });
    await click(button(body(), "Return items"));
    await click(button(body(), "One more Running shoe"));
    await click(radio(/^Give/));
    await click(confirm());
    expect(dialog().textContent).toContain(`slip ${R1}`);
    await click(button(body(), "Close slip"));
    expect(text()).toContain("Return MN/NC2627/0001 saved.Give the customer ₹500 in cash.");
    expect(document.activeElement?.getAttribute("role")).toBe("status");
    expect(onChanged).toHaveBeenCalledWith(half());
  });

  it("gives the focus back to Return items when the form is closed, and reads the bill again", async () => {
    await show({ routes: { ...ways(), [`GET /bills/${ID}/return`]: Response.json(returnState()) } });
    await click(button(body(), "Return items"));
    const before = sent.filter((s) => s.path === `/bills/${ID}`).length;
    await click(button(body(), "Cancel"));
    expect(document.activeElement?.textContent).toBe("Return items");
    expect(sent.filter((s) => s.path === `/bills/${ID}`).length).toBe(before + 1);
  });

  it("closes the cancel form when something was returned meanwhile", async () => {
    await show({ routes: { ...ways(), [`GET /bills/${ID}/cancel`]: apiError(409, "HAS_RETURN", "Something was returned.") } });
    await open();
    expect(text()).toContain("Something was returned.");
    // Back on the bill, not on a cancel form that only shows the refusal.
    expect(dialog().textContent).not.toContain("Cancel bill MN/N2627/0001");
  });

  it("closes the cancel form when the cancel itself says something came back", async () => {
    await show({ routes: { ...ways(), [`POST /bills/${ID}/cancel`]: apiError(409, "HAS_RETURN", "Something was returned.") } });
    await open();
    await click(radio(/^Give back/));
    await click(radio(/^Cash$/));
    await reason("x");
    await click(confirm());
    expect(text()).toContain("Something was returned.");
    expect(body().textContent).not.toContain("Keep the bill");
  });
});

describe("cancelling the new bill of an exchange", () => {
  const walkIn = preview({ giveBack: "500.00", mustKeep: "500.00", account: null, balance: null, balanceIfGiven: null, balanceIfKept: null });
  const sentBody = () => posts()[0]!.body as Record<string, unknown>;
  const why = () => act(() => typeInto(field(body(), "Reason for cancelling") as HTMLTextAreaElement, "Wrong item"));

  it("keeps a walk-in's part as credit on a typed number", async () => {
    await show({ figures: walkIn });
    await open();
    expect(text()).toContain("₹500 of this was paid with returned goods. This shop gives no money back for returns, so it stays as the customer's credit.");
    expect(text()).not.toContain("can only be given back");
    expect(body().querySelectorAll('input[type="radio"]')).toHaveLength(0);
    expect(confirm().textContent).toBe("Cancel bill and keep ₹500 as credit");
    why();
    await click(confirm());
    expect(text()).toContain("Type the phone number of the customer who keeps the credit.");
    expect(posts()).toHaveLength(0);
    act(() => typeInto(field(body(), "Phone number") as HTMLInputElement, "98765 43210"));
    act(() => typeInto(field(body(), "Name (optional)") as HTMLInputElement, "Asha"));
    await click(confirm());
    expect(sentBody()).toMatchObject({ money: "give_back", seenGiveBack: "500.00", seenMustKeep: "500.00", customer: { phone: "9876543210", name: "Asha" } });
    expect(sentBody()).not.toHaveProperty("method");
    expect(text()).toContain("₹500 is kept as credit on the customer's account.");
  });

  it("gives back the rest beside what must be kept", async () => {
    await show({ figures: preview({ giveBack: "800.00", mustKeep: "500.00" }) });
    await open();
    expect(text()).toContain("Give back ₹300");
    expect(text()).toContain("Keep ₹800 as credit");
    await click(radio(/^Give back/));
    await click(radio(/^Cash$/));
    expect(confirm().textContent).toBe("Cancel bill and give back ₹300 in cash");
    why();
    await click(confirm());
    expect(sentBody()).toMatchObject({ money: "give_back", method: "cash", seenMustKeep: "500.00" });
    expect(sentBody()).not.toHaveProperty("customer");
    expect(text()).toContain("₹500 is kept as credit on the customer's account.");
  });

  it("offers no credit where the shop keeps none", async () => {
    await show({ figures: preview({ keepAllowed: false }) });
    await open();
    expect(text()).not.toContain("Keep ₹500");
    expect(text()).toContain("This shop keeps no credit, so the money can only be given back.");
    expect(confirm().textContent).toBe("Cancel bill and give back ₹500 in cash");
  });
});

describe("cancelling a bill with points", () => {
  it("says which go back and which are taken, and nothing without loyalty", async () => {
    await show({ figures: preview({ loyalty: { back: 250, taken: 8 } }) });
    await open();
    expect(text()).toContain("Points used on this bill go back to the customer: 250.");
    expect(text()).toContain("Points earned on this bill are taken back: 8.");
  });
  it("says nothing of points without loyalty", async () => {
    await show({ figures: preview() });
    await open();
    expect(text()).not.toMatch(/point|offer|birthday|anniversary/i);
  });
});

describe("cancelling after the drawer was counted", () => {
  it("asks what happened to the cash, keeps what was typed and sends again", async () => {
    let n = 0;
    await show({
      of: bill({ payments: [{ method: "cash", amount: "500.00" }] }),
      figures: preview({ account: null, balance: null, balanceIfGiven: null, balanceIfKept: null }),
      routes: {
        [`POST /bills/${ID}/cancel`]: () =>
          n++ === 0
            ? Response.json({ error: { code: "CASH_QUESTION", message: "The drawer was counted.", details: { lastCountAt: "2026-12-24T15:30:00.000Z" } } }, { status: 409 })
            : Response.json(done({ cancelled: { at: "2026-12-24T10:00:00.000Z", byName: "Ravi", reason: "Wrong item", returnedMethod: "cash", returnedAmount: "500.00", noCash: true } })),
      },
    });
    await open();
    reason("Wrong item");
    await click(confirm());
    expect(text()).toContain("Was the cash handed over now?");
    expect((field(body(), "Reason for cancelling") as HTMLTextAreaElement).value).toBe("Wrong item");
    await click(confirm());
    expect(posts()).toHaveLength(1);
    expect(text()).toContain("Answer the question about the cash.");
    await click(radio(/^No, it was entered wrong/));
    expect(confirm().textContent).toBe("Cancel bill, no cash is given back");
    await click(confirm());
    expect(posts()[1]!.body).toMatchObject({ reason: "Wrong item", method: "cash", cashBack: "wrong" });
    expect(text()).toContain("Entered wrong: no cash was given back.");
    expect(text()).not.toContain("Give the customer");
    expect(text()).not.toContain("Given back (Cash)");
  });

  it("still says so when the bill is opened again", async () => {
    await show({ of: bill({ cancelled: { at: "2026-12-24T10:00:00.000Z", byName: "Ravi", reason: "Wrong item", returnedMethod: "cash", returnedAmount: "500.00", noCash: true } }) });
    expect(text()).toContain("Entered wrong: no cash was given back.");
    expect(text()).not.toContain("Given back (Cash)");
  });
});

describe("cancelling with a cut-off answer", () => {
  it("freezes and sends the same key again", async () => {
    let n = 0;
    await show({
      of: bill({ payments: [{ method: "cash", amount: "500.00" }] }),
      figures: preview({ account: null, balance: null, balanceIfGiven: null, balanceIfKept: null }),
      routes: { [`POST /bills/${ID}/cancel`]: () => (n++ === 0 ? new Response('{"num', { status: 200, headers: { "content-type": "application/json" } }) : Response.json(done())) },
    });
    await open();
    reason("Wrong item");
    await click(confirm());
    await click(button(body(), "Try again"));
    expect(posts()).toHaveLength(2);
    expect(posts()[1]!.body).toEqual(posts()[0]!.body);
  });
});
