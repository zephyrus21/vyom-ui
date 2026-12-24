// @vitest-environment jsdom
import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { apiError, button, field, json, typeInto } from "@/test/dom.tsx";
import { makeBill, type BillSpec } from "@/test/bill-detail.ts";
import { billId, preview } from "@/test/bills.ts";
import type { Reply } from "@/test/products.tsx";
import { B1, B2, down, held, makeMe, renderStock, server, settle } from "@/test/stock.tsx";
import type { CancelPreview } from "@/shared/billing-schemas.ts";
import { BillView } from "./BillView.tsx";

const ID = billId(1);
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }), usePathname: () => "/bills" }));

let view: ReturnType<typeof renderStock> | null = null;
let sent: ReturnType<typeof server>["sent"] = [];
const onClose = vi.fn();
const onChanged = vi.fn();

const bill = (o: BillSpec = {}) => makeBill({ id: ID, branchId: B1, lines: [{ name: "Wood screw", price: "500" }], ...o });
const done = (o: BillSpec = {}, extra: object = {}) => ({
  ...bill({ cancelled: { at: "2026-12-24T10:00:00.000Z", byName: "Ravi", reason: "Wrong item", returnedMethod: "cash", returnedAmount: "500.00" }, ...o }),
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
    expect(text()).toContain("This bill is from Annex. Switch to that branch to cancel it.");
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
        [`POST /bills/${ID}/cancel`]: Response.json(done({ cancelled: { at: "2026-12-24T10:00:00.000Z", byName: "Ravi", reason: "x", returnedMethod: null, returnedAmount: "0.00" } })),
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
