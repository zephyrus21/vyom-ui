// @vitest-environment jsdom
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SessionProvider } from "@/components/system/SessionProvider.tsx";
import { useBranch } from "@/lib/branch-store.ts";
import { apiError, B1, button, field, json, makeMe, mount, typeInto } from "@/test/dom.tsx";
import type { PermissionKey } from "@/shared/permissions.ts";
import { CashBook } from "./CashBook.tsx";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }), usePathname: () => "/cashbook" }));

const here = { now: "2026-12-25T10:00:00.000Z", today: "2026-12-25", lastCountAt: "2026-12-24T15:30:00.000Z", accounts: [{ id: "11111111-1111-4111-8111-111111111111", name: "HDFC current", archived: false }], upiAccountId: "11111111-1111-4111-8111-111111111111", cardAccountId: "11111111-1111-4111-8111-111111111111" };
const drawer = {
  counted: true,
  since: "2026-12-24T15:30:00.000Z",
  start: "2000.00",
  sums: [
    { kind: "bill", amount: "11300.00" },
    { kind: "cancel", amount: "-300.00" },
    { kind: "return", amount: "-100.00" },
    { kind: "move", amount: "-5000.00" },
    { kind: "expense", amount: "-50.00" },
    { kind: "expense_undone", amount: "50.00" },
  ],
  balance: "7900.00",
};
const line = {
  id: "22222222-2222-4222-8222-222222222222",
  branchId: B1,
  branchName: "Main",
  accountId: null,
  accountName: null,
  amount: "500.00",
  way: "cash",
  kind: "bill",
  onDate: "2026-12-25",
  at: "2026-12-25T09:00:00.000Z",
  by: "Asha",
  note: "",
  ref: "MN/1",
  billId: "33333333-3333-4333-8333-333333333333",
  returnId: null,
  entryId: null,
  customerId: null,
  expenseId: null,
  countNo: null,
  checkId: null,
  moveId: null,
  undoes: null,
  undone: false,
  covers: null,
  canUndo: false,
};
const count = { no: 3, at: "2026-12-25T10:05:00.000Z", by: "Asha", expected: "12400.00", counted: "12350.00", difference: "-50.00", note: "", laterNote: null, mine: true, start: "2000.00", moved: "10400.00", after: [line], afterSum: "500.00" };

let mounted: ReturnType<typeof mount> | undefined;
beforeEach(() => {
  useBranch.setState({ activeBranchId: B1 });
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-25T10:00:00Z"));
});
afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

type Call = { method: string; path: string; body: Record<string, unknown> | undefined };
async function render(permissions: PermissionKey[], answers: Record<string, unknown> = {}, isOpen = true) {
  const calls: Call[] = [];
  const all: Record<string, unknown> = { "GET /cashbook/here": here, "GET /cashbook/drawer": drawer, "GET /cashbook/counts": { counts: [], more: false }, ...answers };
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const call = { method: init?.method ?? "GET", path: url.replace("/api", ""), body: init?.body ? JSON.parse(init.body as string) : undefined };
    calls.push(call);
    const answer = all[`${call.method} ${call.path}`];
    if (typeof answer === "function") return answer(call) as Response;
    return answer === undefined ? apiError(404, "NOT_FOUND", "Not found.") : json(200, answer);
  }));
  mounted = mount(
    <SessionProvider me={makeMe({ role: "Staff", permissions, branches: [{ id: B1, name: "Main", code: "MN", isOpen }] })}>
      <CashBook />
    </SessionProvider>,
  );
  await act(async () => {});
  return calls;
}
const press = (name: string) => act(async () => button(document.body, name).click());
const type = (label: string, value: string) => act(async () => typeInto(field(document.body, label), value));
const choose = (label: string, value: string) =>
  act(async () => {
    const control = field(document.body, label) as unknown as HTMLSelectElement;
    control.value = value;
    control.dispatchEvent(new Event("change", { bubbles: true }));
  });
const text = () => document.body.textContent!;
const has = (name: string) => [...document.querySelectorAll("button")].some((b) => b.textContent?.trim() === name);

describe("the drawer", () => {
  it("shows the card, rows of one meaning together and sums of zero left out", async () => {
    await render(["cashbook.view"]);
    const rows = [...document.querySelectorAll("dl > div")].map((r) => r.textContent);
    expect(rows).toEqual(["Start₹2,000", "Bills in cash+ ₹11,300", "Given back− ₹400", "Moved out− ₹5,000", "Should be there now₹7,900"]);
    expect(text()).toContain("since Thu 9:00 pm");
  });

  it("shows no amounts before the first count", async () => {
    await render(["cashbook.view", "cashbook.close"], { "GET /cashbook/drawer": { counted: false }, "GET /cashbook/here": { ...here, lastCountAt: null } });
    expect(text()).toContain("Count the drawer to start.");
    expect(text()).not.toContain("₹");
  });

  it("says when it was not counted for more than a day", async () => {
    await render(["cashbook.close"], { "GET /cashbook/here": { ...here, lastCountAt: "2026-12-22T15:30:00.000Z" } });
    expect(text()).toContain("Not counted since Tue 9:00 pm.");
  });
});

describe("a closed branch", () => {
  it("says so to staff and offers nothing that writes", async () => {
    const entry = { ...line, kind: "owner_in", ref: null, billId: null, canUndo: true };
    await render(["cashbook.view", "cashbook.entry", "cashbook.close", "cashbook.bank"], { "POST /cashbook/lines/search": { lines: [entry], more: false, totalIn: "500.00", totalOut: "0.00" }, "GET /cashbook/banks": { accounts: [{ id: here.upiAccountId, name: "Bank", archived: false, balance: "0.00", lastCheck: null }] } }, false);
    expect(text()).toContain("This branch is closed. Only the Owner can record anything here.");
    for (const name of ["Count drawer", "Money in / out", "Move money"]) expect(has(name), name).toBe(false);
    await press("Bank");
    expect(text()).toContain("In the book");
    expect(has("Check against the bank")).toBe(false);
    await press("All lines");
    expect(text()).toContain("Owner put in");
    expect(has("Undo")).toBe(false);
  });
});

describe("someone who only counts", () => {
  it("has the form and their results, and never asks for what should be there", async () => {
    const calls = await render(["cashbook.close"], { "POST /cashbook/counts": count });
    expect(has("All lines")).toBe(false);
    expect(has("Bank")).toBe(false);
    expect(has("Money in / out")).toBe(false);
    await press("Count drawer");
    expect(text()).not.toContain("₹");
    await type("Cash in the drawer", "12350");
    // Closing with a typed figure asks first.
    await press("Cancel");
    expect(text()).toContain("Close without saving?");
    await press("Keep editing");
    expect(calls.map((c) => c.path)).not.toContain("/cashbook/drawer");
    await press("Save count");
    expect(calls.find((c) => c.method === "POST")!.body).toMatchObject({ counted: "12350.00", note: "", openedAt: here.now });
    expect(text()).toContain("Saved. Missing ₹50.");
    expect(text()).toContain("Should be there₹12,400");
    expect(text()).toContain("Recorded while you were counting, together + ₹500. This may be why there is a difference.");
    expect(calls.map((c) => c.path)).not.toContain("/cashbook/drawer");
  });

  it("sends the same key again after a lost answer", async () => {
    let n = 0;
    const calls = await render(["cashbook.close"], {
      "POST /cashbook/counts": () => {
        if (n++ === 0) throw new TypeError("offline");
        return json(201, count);
      },
    });
    await press("Count drawer");
    await type("Cash in the drawer", "12350");
    await press("Save count");
    await press("Try again");
    const [first, second] = calls.filter((c) => c.method === "POST");
    expect(second!.body).toEqual(first!.body);
    expect(text()).toContain("Saved. Missing ₹50.");
  });
});

describe("money in and out", () => {
  it("asks when the cash moved, starting on before for an earlier day, and warns after saving below zero", async () => {
    const calls = await render(["cashbook.view", "cashbook.entry"], { "POST /cashbook/money": { lines: [], belowZero: true } });
    await press("Money in / out");
    await choose("What is it?", "owner_out");
    await type("Amount", "9000");
    await type("Date", "2026-12-23");
    expect((field(document.body, "Before it (Thu 9:00 pm)") as HTMLInputElement).checked).toBe(true);
    await press("Save");
    expect(calls.find((c) => c.method === "POST")!.body).toMatchObject({ kind: "owner_out", amount: "9000.00", accountId: null, date: "2026-12-23", cash: "before" });
    expect(text()).toContain("More goes out than the book shows");
  });
});

describe("lines", () => {
  const search = { lines: [line, { ...line, id: "44444444-4444-4444-8444-444444444444", kind: "owner_in", ref: null, billId: null, canUndo: true }], more: false, totalIn: "1000.00", totalOut: "0.00" };

  it("opens the source only for a person who may", async () => {
    await render(["cashbook.view"], { "POST /cashbook/lines/search": search });
    await press("All lines");
    expect(text()).toContain("In ₹1,000");
    expect(text()).toContain("Bill MN/1");
    expect(has("Bill MN/1")).toBe(false);
    expect(has("Undo")).toBe(false);
  });

  it("opens a bill, and asks the question when an undo is refused for it", async () => {
    let n = 0;
    const calls = await render(["cashbook.view", "cashbook.entry", "bill.history"], {
      "POST /cashbook/lines/search": search,
      [`POST /cashbook/lines/44444444-4444-4444-8444-444444444444/undo`]: () =>
        n++ === 0 ? json(409, { error: { code: "CASH_QUESTION", message: "Say.", details: { lastCountAt: here.lastCountAt } } }) : json(201, { lines: [], belowZero: false }),
    });
    await press("All lines");
    expect(has("Bill MN/1")).toBe(true);
    await press("Undo");
    const dialog = () => document.querySelector('[role="dialog"]')!;
    await type("Reason", "typed twice");
    await act(async () => button(dialog(), "Undo").click());
    expect(text()).toContain("Was the cash handed over now?");
    expect((field(document.body, "Reason") as HTMLInputElement).value).toBe("typed twice");
    await act(async () => field(document.body, "No, it was entered wrong").click());
    await act(async () => button(dialog(), "Undo").click());
    expect(calls.filter((c) => c.path.endsWith("/undo")).at(-1)!.body).toMatchObject({ reason: "typed twice", cashBack: "wrong" });
  });
});
