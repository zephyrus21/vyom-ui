// @vitest-environment jsdom
// No form that moves money takes a scan: a scanner's Enter must not be the press of Save.
import { act, type ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CancelDialog } from "@/components/feature/bills/CancelDialog.tsx";
import { ReturnDialog } from "@/components/feature/returns/ReturnDialog.tsx";
import { makeBill } from "@/test/bill-detail.ts";
import { billId, preview } from "@/test/bills.ts";
import { button, field, json, typeInto } from "@/test/dom.tsx";
import { returnState } from "@/test/returns.ts";
import { B1, choice, key, keys, makeMe, renderStock, scan, server, settle } from "@/test/stock.tsx";
import { CustomerForm, DeleteForm, LimitForm, MoneyForm, UndoForm } from "./AccountForms.tsx";
import { PaymentForm } from "./PaymentForm.tsx";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }), usePathname: () => "/bills" }));

const ID = billId(1);
const SCANNED = "A barcode was scanned. It was not used here.";
const CODE = "8901234567890";
const person = { id: "c1", name: "Asha", phone: "9876543210", balance: "500.00" };
const nothing = () => {};

let view: ReturnType<typeof renderStock> | null = null;
let sent: ReturnType<typeof server>["sent"] = [];

async function show(ui: ReactNode, routes: Parameters<typeof server>[0] = {}) {
  const api = server({
    [`GET /bills/${ID}/return`]: json(200, returnState({ late: true, lastDay: "2026-12-01" })),
    [`GET /bills/${ID}/cancel`]: json(200, preview()),
    ...routes,
  });
  sent = api.sent;
  vi.stubGlobal("fetch", api.fetchMock);
  view = renderStock(ui, makeMe());
  await settle();
}
const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]')!;
const writes = () => sent.filter((s) => s.method !== "GET");
const values = () => [...dialog().querySelectorAll<HTMLInputElement>("input, textarea, select")].map((e) => `${e.value}|${e.checked}`);
const submit = () => dialog().querySelector<HTMLButtonElement>('button[type="submit"]')!;
const at = (element: HTMLElement) => act(() => element.focus());

// A scan with the focus on `target`: nothing is sent, nothing lands in a field, and it is said.
async function refuses(target: HTMLElement) {
  at(target);
  expect(document.activeElement).toBe(target);
  const before = values();
  scan(CODE);
  await settle();
  expect(writes()).toEqual([]);
  expect(values()).toEqual(before);
  expect(dialog().textContent).toContain(SCANNED);
}

afterEach(() => {
  view?.unmount();
  view = null;
  vi.unstubAllGlobals();
  localStorage.clear();
});

const returnForm = async () => {
  await show(<ReturnDialog bill={makeBill({ id: ID, branchId: B1 })} onClose={nothing} onDone={nothing} />);
  act(() => button(dialog(), "One more Running shoe").click());
  await settle();
};

describe("the return form", () => {
  it.each([
    ["a radio", () => choice(dialog(), "Give ₹500 back")],
    ["the outside-rules tick", () => choice(dialog(), "Take it back anyway")],
    ["the save button", () => submit()],
    ["the count field", () => field(dialog(), "How many Running shoe come back")],
    ["the reason", () => field(dialog(), "Reason")],
  ])("takes no scan on %s", async (_, target) => {
    await returnForm();
    await refuses(target());
  });
});

describe("the cancel form", () => {
  it.each([
    ["a radio", () => dialog().querySelector<HTMLInputElement>('input[type="radio"]')!],
    ["the cancel button", () => submit()],
    ["the reason", () => field(dialog(), "Reason for cancelling")],
  ])("takes no scan on %s", async (_, target) => {
    await show(<CancelDialog bill={makeBill({ id: ID, branchId: B1 })} onClose={nothing} onDone={nothing} onAlready={nothing} />);
    await refuses(target());
  });
});

describe("the account forms", () => {
  it.each([
    ["payment, a radio", <PaymentForm key="p" person={person} onClose={nothing} onDone={nothing} />, () => choice(dialog(), "UPI")],
    ["payment, the button", <PaymentForm key="p" person={person} onClose={nothing} onDone={nothing} />, () => submit()],
    ["payment, the amount", <PaymentForm key="p" person={person} onClose={nothing} onDone={nothing} />, () => field(dialog(), "Amount")],
    ["write-off, the reason", <MoneyForm key="w" action="writeOff" person={person} onClose={nothing} onDone={nothing} />, () => field(dialog(), "Reason")],
    ["limit, a radio", <LimitForm key="l" person={person} limit={null} onClose={nothing} onDone={nothing} />, () => choice(dialog(), "No limit")],
    ["delete, the button", <DeleteForm key="d" person={person} onClose={nothing} onDone={nothing} onDeleted={nothing} />, () => submit()],
    ["undo, the reason", <UndoForm key="u" person={person} entry={{ id: "e1", amount: "-100.00", reversible: "100.00" }} what="payment" onClose={nothing} onDone={nothing} />, () => field(dialog(), "Reason")],
    ["customer, the name", <CustomerForm key="c" onClose={nothing} onSaved={nothing} onOpen={nothing} />, () => field(dialog(), "Name")],
    ["customer, the state list", <CustomerForm key="c" onClose={nothing} onSaved={nothing} onOpen={nothing} />, () => dialog().querySelector("select")!],
  ])("%s", async (_, form, target) => {
    await show(form);
    await refuses(target());
  });

  it("the question before a write-off takes no scan either", async () => {
    await show(<MoneyForm action="writeOff" person={person} onClose={nothing} onDone={nothing} />);
    at(field(dialog(), "Amount"));
    act(() => Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(field(dialog(), "Amount"), "100"));
    act(() => void field(dialog(), "Amount").dispatchEvent(new Event("input", { bubbles: true })));
    act(() => Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(field(dialog(), "Reason"), "Closed down"));
    act(() => void field(dialog(), "Reason").dispatchEvent(new Event("input", { bubbles: true })));
    act(() => submit().click());
    await settle();
    await refuses(button(dialog(), "Let go ₹100"));
  });
});

describe("a person pressing Enter still sends", () => {
  const pay = () => show(<PaymentForm person={person} onClose={nothing} onDone={nothing} />);
  const press = async () => {
    key("Enter", 1000);
    await settle();
  };

  it("on the button", async () => {
    await pay();
    at(submit());
    await press();
    expect(writes()).toHaveLength(1);
  });

  it("on a radio", async () => {
    await pay();
    at(choice(dialog(), "UPI"));
    await press();
    expect(writes()).toHaveLength(1);
  });

  it("in a field, by going to what comes next first", async () => {
    await pay();
    at(field(dialog(), "Amount"));
    await press();
    expect(writes()).toHaveLength(0);
    await press();
    await press();
    expect(writes().length).toBeGreaterThan(0);
  });
});

type Box = HTMLInputElement | HTMLTextAreaElement;
const noteForm = () => show(<CustomerForm onClose={nothing} onSaved={nothing} onOpen={nothing} />);
const cancelForm = (routes = {}) => show(<CancelDialog bill={makeBill({ id: ID, branchId: B1 })} onClose={nothing} onDone={nothing} onAlready={nothing} />, routes);
const boxes: [string, () => Promise<unknown>, () => Box][] = [
  ["a one-line field", noteForm, () => field(dialog(), "Note")],
  ["the reason of a return", returnForm, () => field(dialog(), "Reason")],
  ["the reason of a cancel", cancelForm, () => field(dialog(), "Reason for cancelling")],
];
const start = async (open: () => Promise<unknown>, box: () => Box, holds = "") => {
  await open();
  const at_ = box();
  act(() => typeInto(at_, holds));
  at(at_);
  at_.setSelectionRange(holds.length, holds.length);
  return at_;
};
const choice_ = (label: RegExp) => [...dialog().querySelectorAll("label")].find((l) => label.test(l.textContent!))!.querySelector("input")!;
const quiet = () => {
  expect(writes()).toEqual([]);
  expect(dialog().textContent).not.toContain("barcode was scanned");
};
// A person, or a scanner: a row after a rest, each key `gap` after the one before.
const row = (text: string, gap: number) => {
  key(text[0]!, 1000);
  keys(text.slice(1), gap);
};

describe.each(boxes)("typing in %s", (_, open, box) => {
  it("keeps every word of a typist who rolls a few keys fast", async () => {
    const at_ = await start(open, box);
    row("Pays on ", 120);
    keys("Fri", 30);
    keys("day evening", 150);
    expect(at_.value).toBe("Pays on Friday evening");
    quiet();
  });

  it("keeps a short fast word that Enter follows", async () => {
    const at_ = await start(open, box, "Pays ");
    row("Fri.", 30);
    key("Enter", 30);
    expect(at_.value).toBe("Pays Fri.");
    quiet();
  });

  it("keeps fast keys that no quick Enter follows", async () => {
    const at_ = await start(open, box);
    row("8901234567890", 5);
    key("Enter", 500);
    expect(at_.value).toBe("8901234567890");
    quiet();
  });

  // Six or more keys and Enter at a scanner's speed cannot be told from a scan: that run is taken out, and it is said.
  it.each([
    ["an empty field", ""],
    ["a half-typed field", "Pays on Fri"],
  ])("takes a scan out of %s", async (_, holds) => {
    const at_ = await start(open, box, holds);
    row(CODE, 5);
    key("Enter");
    await settle();
    expect(at_.value).toBe(holds);
    expect(writes()).toEqual([]);
    expect(dialog().textContent).toContain(SCANNED);
  });

  it("takes a scan out of the middle of typed text", async () => {
    const at_ = await start(open, box, "Pays Friday");
    at_.setSelectionRange(5, 5);
    row(CODE, 5);
    expect(at_.value).toBe(`Pays ${CODE}Friday`);
    key("Enter");
    await settle();
    expect(at_.value).toBe("Pays Friday");
    expect(writes()).toEqual([]);
  });

  it("takes out only the fast run, not what was typed before a pause", async () => {
    const at_ = await start(open, box);
    row("Ref ", 150);
    key("8", 150);
    keys("901234", 5);
    key("Enter");
    await settle();
    expect(at_.value).toBe("Ref ");
  });

  it("leaves a phone keyboard's text alone, with no key timing", async () => {
    const at_ = await start(open, box);
    act(() => typeInto(at_, "Pays on Friday"));
    for (let i = 0; i < 8; i++) key("Unidentified", 1);
    key("Enter", 1);
    expect(at_.value).toBe("Pays on Friday");
    quiet();
  });
});

describe("a list with the focus", () => {
  const list = async () => {
    await noteForm();
    const select = dialog().querySelector("select")!;
    at(select);
    return select;
  };
  const reaches = (select: HTMLElement, k: string) => {
    const press = new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true });
    act(() => void select.dispatchEvent(press));
    return !press.defaultPrevented;
  };
  // What the browser does when the typed letters match an option.
  const typeAhead = (select: HTMLSelectElement, value: string) =>
    act(() => {
      select.value = value;
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });

  it("takes a state's name typed into it", async () => {
    const select = await list();
    for (const k of "Karnataka") expect(reaches(select, k)).toBe(true);
    expect(dialog().textContent).not.toContain("barcode was scanned");
  });

  it("gets its value back after a scan, and the form is not sent", async () => {
    const select = await list();
    typeAhead(select, "29");
    row(CODE, 5);
    typeAhead(select, "09");
    key("Enter");
    await settle();
    expect(select.value).toBe("29");
    expect(writes()).toEqual([]);
    expect(dialog().textContent).toContain(SCANNED);
  });
});

describe("the cancel form after a refusal", () => {
  it("still says why when something is scanned", async () => {
    await cancelForm({ [`POST /bills/${ID}/cancel`]: json(409, { error: { code: "BRANCH_CLOSED", message: "This branch is closed." }, requestId: "t" }) });
    act(() => typeInto(field(dialog(), "Reason for cancelling"), "Wrong item"));
    act(() => choice_(/^Give back/).click());
    act(() => submit().click());
    await settle();
    expect(dialog().textContent).toContain("This branch is closed.");
    at(submit());
    scan(CODE);
    await settle();
    expect(dialog().textContent).toContain("This branch is closed.");
    expect(dialog().textContent).toContain(SCANNED);
  });
});
