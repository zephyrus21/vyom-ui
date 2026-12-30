// @vitest-environment jsdom
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { card } from "@/components/ui/Page.tsx";
import { SessionProvider } from "@/components/system/SessionProvider.tsx";
import { useBranch } from "@/lib/branch-store.ts";
import { useUIStore } from "@/lib/ui-store.ts";
import { apiError, B1, button, field, json, makeMe, mount, typeInto } from "@/test/dom.tsx";
import type { PermissionKey } from "@/shared/permissions.ts";
import { CashBook } from "./CashBook.tsx";

const bills = vi.hoisted(() => ({ onChanged: undefined as unknown }));
// The bill has its own tests; here only when it is on screen.
vi.mock("@/components/feature/bills/BillView.tsx", () => ({
  BillView: ({ billId, onClose, onChanged }: { billId: string; onClose: () => void; onChanged?: () => void }) => {
    bills.onChanged = onChanged;
    return (
      <div role="dialog">
        <p>{`view of ${billId}`}</p>
        <button onClick={onClose}>Close view</button>
      </div>
    );
  },
}));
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
  supplierPaymentId: null,
  countNo: null,
  checkId: null,
  moveId: null,
  undoes: null,
  undone: false,
  covers: null,
  canUndo: false,
  balance: "7900.00",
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
  const all: Record<string, unknown> = {
    "GET /cashbook/here": here,
    "GET /cashbook/drawer": drawer,
    "GET /cashbook/counts": { counts: [], more: false },
    "GET /cashbook/banks": { accounts: [] },
    "POST /cashbook/lines/search": { lines: [], more: false, totalIn: "0.00", totalOut: "0.00", sales: "0.00", expenses: "0.00" },
    ...answers,
  };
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
const part = (name: string) => document.querySelector(`section[aria-label="${name}"]`)?.textContent ?? null;
// The large figure of the dark panel first, then its blocks.
const tiles = () => {
  const panel = document.querySelector('section[aria-label="Balances"]');
  if (!panel) return [];
  return [[panel.querySelector("h2")!, panel.querySelector("p")!], ...[...panel.querySelectorAll("[data-figure]")].map((t) => [...t.lastElementChild!.children])].map((parts) => parts.map((c) => c.textContent).join(": "));
};

const bank = { id: here.upiAccountId, name: "HDFC current", archived: false, balance: "80000.00", lastCheck: null };
const figures = (sales: string, expenses: string) => ({ lines: [line], more: false, totalIn: "500.00", totalOut: "0.00", sales, expenses });

describe("the page", () => {
  it("shows the tiles, today's drawer and bank, and the lines together, with no tabs", async () => {
    await render(["cashbook.view", "cashbook.entry", "cashbook.close", "cashbook.bank", "expense.view"], {
      "GET /cashbook/banks": { accounts: [bank] },
      "GET /cashbook/counts": { counts: [{ ...count, at: drawer.since }], more: false },
      "POST /cashbook/lines/search": figures("11000.00", "50.00"),
    });
    for (const name of ["Drawer", "Bank", "All lines", "Counts"]) expect(has(name), name).toBe(false);
    expect(tiles()).toEqual(["Cash in hand: ₹7,900", "Bank balance: ₹80,000", "Money from sales: ₹11,000: All time", "Expenses: ₹50: All time"]);
    expect(text()).toContain("Today, 25 Dec");
    expect(part("Cash")).toContain("Expected in drawer₹7,900");
    expect(part("Cash")).toContain("Last counted₹12,350 · Thu 9:00 pm");
    expect(part("Cash")).toContain("Difference then− ₹50");
    expect(part("HDFC current")).toContain("Per the book₹80,000");
    expect(part("HDFC current")).toContain("Last checkedNot checked yet");
    expect(text()).toContain("Bill MN/1");
    expect(text()).toContain("Balance ₹7,900");
    expect(document.querySelector<HTMLAnchorElement>('a[href="/expenses"]')!.textContent).toBe("Expenses");
    for (const name of ["Count drawer", "All counts", "Money in / out", "Move money"]) expect(has(name), name).toBe(true);
  });

  it("sums the accounts in one tile, with a block for each", async () => {
    await render(["cashbook.bank"], { "GET /cashbook/banks": { accounts: [bank, { ...bank, id: "77777777-7777-4777-8777-777777777777", name: "SBI", balance: "-500.50" }] } });
    expect(tiles()).toEqual(["Bank balance: ₹79,499.50"]);
    expect(part("HDFC current")).toContain("₹80,000");
    expect(part("SBI")).toContain("− ₹500.50");
    // Only the bank: no drawer, and the table has no drawer to choose.
    expect(part("Cash")).toBeNull();
    expect(text()).not.toContain("Count drawer");
    expect([...document.querySelectorAll("#lines-place option")].map((o) => o.textContent)).toEqual(["All bank accounts", "HDFC current"]);
    expect(vi.mocked(fetch).mock.calls.map(([url]) => url)).not.toContain("/api/cashbook/drawer");
    expect(document.querySelector('a[href="/expenses"]')).toBeNull();
  });

  it("labels sales and expenses with the dates, which alone change them", async () => {
    await render(["cashbook.view"], {
      "POST /cashbook/lines/search": ({ body }: Call) => json(200, body!.from === "2026-12-25" ? figures("200.00", "20.00") : figures("11000.00", "50.00")),
    });
    await choose("In or out", "out");
    expect(tiles()).toContain("Money from sales: ₹11,000: All time");
    await press("Filters (1)");
    await type("From", "2026-12-25");
    await type("To", "2026-12-25");
    expect(tiles()).toEqual(["Cash in hand: ₹7,900", "Money from sales: ₹200: Today", "Expenses: ₹20: Today"]);
  });

  it("is a table with eight headings on a wide screen, each line with its balance", async () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener() {}, removeEventListener() {} }));
    await render(["cashbook.view", "cashbook.entry"], {
      "POST /cashbook/lines/search": { ...figures("0.00", "0.00"), lines: [{ ...line, canUndo: true }, { ...line, id: "44444444-4444-4444-8444-444444444444", branchId: "annex", branchName: "Annex", balance: null, onDate: "2026-12-20" }] },
    });
    expect([...document.querySelectorAll("th")].map((h) => h.textContent)).toEqual(["Date", "Type", "Details", "Where", "By", "Amount", "Balance", "Undo"]);
    const rows = [...document.querySelectorAll("tbody tr")].map((r) => [...r.querySelectorAll("td")].map((c) => c.textContent));
    expect(rows[0]).toEqual(["25 Dec 20262:30 pm", "Bill", "Bill MN/1", "Drawer", "Asha", "+ ₹500", "₹7,900", "Undo"]);
    expect(rows[1]![0]).toBe("20 Dec 2026recorded 25 Dec 2026, 2:30 pm");
    expect(rows[1]![3]).toBe("Drawer · Annex");
    expect(rows[1]![6]).toBe("—");
  });

  it("reads everything again when the window gets the focus back", async () => {
    const calls = await render(["cashbook.view", "cashbook.bank"]);
    calls.length = 0;
    await act(async () => {
      window.dispatchEvent(new Event("focus"));
    });
    expect(calls.map((c) => c.path).sort()).toEqual(["/cashbook/banks", "/cashbook/counts", "/cashbook/drawer", "/cashbook/here", "/cashbook/lines/search"]);
  });

  it("keeps the older counts and the older-lines button while it reads again", async () => {
    const { start: _s, moved: _m, after: _a, afterSum: _f, ...row } = count;
    let held: ((r: Response) => void) | null = null;
    let hold = false;
    const page = () => json(200, { lines: [line], more: true, totalIn: "500.00", totalOut: "0.00", sales: "500.00", expenses: "0.00" });
    await render(["cashbook.view"], {
      "GET /cashbook/counts": () => json(200, { counts: [row], more: true }),
      "GET /cashbook/counts?before=3": { counts: [{ ...row, no: 2, by: "Older" }], more: false },
      "POST /cashbook/lines/search": () => (hold ? new Promise<Response>((done) => (held = done)) : page()),
    });
    const olderLines = button(document.body, "Show older lines");
    await press("All counts");
    await press("Show older counts");
    expect(text()).toContain("Older");
    hold = true;
    await act(async () => void window.dispatchEvent(new Event("focus")));
    expect(olderLines.isConnected).toBe(true);
    expect(olderLines.getAttribute("aria-disabled")).toBe("true");
    await act(async () => held!(page()));
    expect(olderLines.isConnected).toBe(true);
    expect(olderLines.getAttribute("aria-disabled")).toBe("false");
    expect(text()).toContain("Older");
  });

  it("goes from All counts to a count and back, the focus on that count and then on All counts", async () => {
    await render(["cashbook.view"], { "GET /cashbook/counts": { counts: [count], more: false }, "GET /cashbook/counts/3": { ...count, later: [], lines: [], moreLines: false } });
    await press("All counts");
    await act(async () => document.querySelector<HTMLButtonElement>('[role="dialog"] li button')!.click());
    expect(dialogs()).toBe(1);
    expect(text()).toContain("Should be there₹12,400");
    await press("Close");
    expect(dialogs()).toBe(1);
    expect(document.activeElement!.textContent).toContain("Counted ₹12,350");
    await press("Close");
    expect(dialogs()).toBe(0);
    expect(document.activeElement!.textContent).toBe("All counts");
  });
});

describe("the drawer", () => {
  it("shows no amounts before the first count", async () => {
    await render(["cashbook.view", "cashbook.close"], { "GET /cashbook/drawer": { counted: false }, "GET /cashbook/here": { ...here, lastCountAt: null } });
    expect(part("Cash")).toContain("Count the drawer to start.");
    expect(part("Cash")).not.toContain("₹");
    expect(tiles()[0]).toBe("Cash in hand: Not counted yet");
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
    expect(text()).toContain("Per the book");
    expect(has("Check against the bank")).toBe(false);
    expect(text()).toContain("Owner put in");
    expect(has("Undo")).toBe(false);
  });
});

describe("someone who only counts", () => {
  it("has the form and their results, and never asks for what should be there", async () => {
    const calls = await render(["cashbook.close"], { "POST /cashbook/counts": count });
    expect(has("Money in / out")).toBe(false);
    expect(has("All counts")).toBe(true);
    expect(tiles()).toEqual([]);
    expect(document.querySelector("#lines-place")).toBeNull();
    // When it was counted, and no amount of that count.
    expect(part("Cash")).toContain("Last countedThu 9:00 pm");
    expect(text()).not.toContain("₹");
    expect(calls.map((c) => c.path)).toEqual(["/cashbook/here"]);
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
    expect(calls.map((c) => c.path)).not.toContain("/cashbook/lines/search");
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
    expect(calls.find((c) => c.path === "/cashbook/money")!.body).toMatchObject({ kind: "owner_out", amount: "9000.00", accountId: null, date: "2026-12-23", cash: "before" });
    expect(text()).toContain("More goes out than the book shows");
  });
});

describe("lines", () => {
  const search = { sales: "0.00", expenses: "0.00", lines: [line, { ...line, id: "44444444-4444-4444-8444-444444444444", kind: "owner_in", ref: null, billId: null, canUndo: true }], more: false, totalIn: "1000.00", totalOut: "0.00" };

  it("opens the source only for a person who may", async () => {
    await render(["cashbook.view"], { "POST /cashbook/lines/search": search });
    expect(text()).toContain("In ₹1,000");
    expect(text()).toContain("Bill MN/1");
    expect(has("Bill MN/1")).toBe(false);
    expect(has("Undo")).toBe(false);
  });

  it("opens a supplier's payment, only with suppliers.financial", async () => {
    const paid = { ...line, kind: "supplier", amount: "-500.00", billId: null, ref: "MN/SP/1", note: "Sharma Traders", supplierPaymentId: "77777777-7777-4777-8777-777777777777" };
    const routes = { "POST /cashbook/lines/search": { ...search, lines: [paid] } };
    await render(["cashbook.view"], routes);
    expect(text()).toContain("Supplier paid");
    expect(has("MN/SP/1")).toBe(false);
    mounted!.unmount();
    const calls = await render(["cashbook.view", "suppliers.financial"], routes);
    await press("MN/SP/1");
    expect(calls.some((c) => c.path === `/supplier-payments/${paid.supplierPaymentId}`)).toBe(true);
  });

  it("leads from a staff line to the person, only where the line says whose it is", async () => {
    const paid = { ...line, kind: "staff_pay", amount: "-500.00", billId: null, ref: "MN/PY/1", note: "", staffPaymentId: "77777777-7777-4777-8777-777777777777", personId: null };
    await render(["cashbook.view"], { "POST /cashbook/lines/search": { ...search, lines: [paid] } });
    expect(text()).toContain("Staff pay");
    expect(text()).toContain("MN/PY/1");
    expect(document.querySelector('a[href^="/staff"]')).toBeNull();
    mounted!.unmount();
    const person = "88888888-8888-4888-8888-888888888888";
    await render(["cashbook.view", "salary.view"], { "POST /cashbook/lines/search": { ...search, lines: [{ ...paid, note: "Ravi", personId: person }] } });
    expect(document.querySelector('a[href^="/staff"]')!.getAttribute("href")).toBe(`/staff?tab=people&person=${person}`);
  });

  it("opens a bill, and asks the question when an undo is refused for it", async () => {
    let n = 0;
    const calls = await render(["cashbook.view", "cashbook.entry", "bill.history"], {
      "POST /cashbook/lines/search": search,
      [`POST /cashbook/lines/44444444-4444-4444-8444-444444444444/undo`]: () =>
        n++ === 0 ? json(409, { error: { code: "CASH_QUESTION", message: "Say.", details: { lastCountAt: here.lastCountAt } } }) : json(201, { lines: [], belowZero: false }),
    });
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

const dialogs = () => document.querySelectorAll('[role="dialog"]').length;

describe("opening what a line belongs to", () => {
  const page = (lines: object[], more: boolean) => ({ lines, more, totalIn: "0.00", totalOut: "0.00" });
  const older = { ...line, id: "55555555-5555-4555-8555-555555555555", onDate: "2026-12-24", ref: "MN/0", billId: "66666666-6666-4666-8666-666666666666" };

  it("keeps the opened view when the list is read again without its line", async () => {
    let asked = 0;
    await render(["cashbook.view", "bill.history"], {
      "POST /cashbook/lines/search": (call: Call) => json(200, call.body!.before ? page([older], false) : page([line], asked++ === 0)),
    });
    await press("Show older lines");
    await press("Bill MN/0");
    // What a cancel inside the view does: the list is read again from the newest.
    await act(async () => (bills.onChanged as () => void)());
    expect(text()).not.toContain("Bill MN/0");
    expect(text()).toContain(`view of ${older.billId}`);
    expect(dialogs()).toBe(1);
  });

  it("takes the count dialog's place and gives it back, never one over the other", async () => {
    await render(["cashbook.view", "bill.history"], {
      "GET /cashbook/counts": { counts: [count], more: false },
      "GET /cashbook/counts/3": { ...count, later: [], lines: [line], moreLines: true },
    });
    await press("All counts");
    await act(async () => document.querySelector<HTMLButtonElement>('[role="dialog"] li button')!.click());
    expect(text()).toContain("Only the newest 500 lines are shown. See the cash book for the rest.");
    await press("Bill MN/1");
    expect(dialogs()).toBe(1);
    expect(text()).toContain(`view of ${line.billId}`);
    await press("Close view");
    expect(dialogs()).toBe(1);
    expect(text()).toContain("Lines of this count");
    expect(document.activeElement!.textContent).toBe("Bill MN/1");
  });

  it("does the same from the result of a count", async () => {
    await render(["cashbook.close", "bill.history"], { "POST /cashbook/counts": count });
    await press("Count drawer");
    await type("Cash in the drawer", "12350");
    await press("Save count");
    await press("Bill MN/1");
    expect(dialogs()).toBe(1);
    await press("Close view");
    expect(text()).toContain("Saved. Missing ₹50.");
  });
});

describe("a count made while a form was open", () => {
  it("reads here again and asks, with nothing chosen and everything typed kept", async () => {
    let counted = false;
    const calls = await render(["cashbook.entry"], {
      "GET /cashbook/here": () => json(200, { ...here, lastCountAt: counted ? "2026-12-25T09:59:00.000Z" : null }),
      "POST /cashbook/money": (call: Call) => {
        counted = true;
        return call.body!.cash ? json(201, { lines: [], belowZero: false }) : json(409, { error: { code: "CASH_QUESTION", message: "A drawer count already covers this cash." } });
      },
    });
    await press("Money in / out");
    await choose("What is it?", "owner_out");
    await type("Amount", "50");
    await press("Save");
    const before = () => field(document.body, "Since the last count") as HTMLInputElement;
    expect(before().checked).toBe(false);
    expect((field(document.body, "Amount") as HTMLInputElement).value).toBe("50");
    await press("Save");
    expect(calls.filter((c) => c.method === "POST")).toHaveLength(1);
    expect(text()).toContain("Say when the cash moved.");
    await act(async () => before().click());
    await press("Save");
    const [first, second] = calls.filter((c) => c.method === "POST");
    // What the form showed goes with each send, so the server can tell that a count came in between.
    expect(first!.body).toMatchObject({ lastCountAt: null });
    expect(second!.body).toMatchObject({ amount: "50.00", cash: "now", lastCountAt: "2026-12-25T09:59:00.000Z" });
  });

  it("keeps the older lines that were loaded when the list is read again", async () => {
    const at = (n: number) => ({ ...line, id: `00000000-0000-4000-8000-00000000000${n}`, ref: `MN/${n}`, note: `line ${n}` });
    let first = 0;
    // The second time, one new line has come in on top.
    const pages: Record<string, object> = { "": { lines: [at(2)], more: true }, [at(2).id]: { lines: [at(1)], more: false }, again: { lines: [at(3)], more: true }, [at(3).id]: { lines: [at(2)], more: true } };
    await render(["cashbook.view", "bill.history"], {
      "POST /cashbook/lines/search": ({ body }: Call) => json(200, { totalIn: "0.00", totalOut: "0.00", ...pages[(body!.before as string | undefined) ?? (first++ === 0 ? "" : "again")] }),
    });
    await press("Show older lines");
    expect(text()).toContain("line 1");
    await press("Bill MN/1");
    await act(async () => (bills.onChanged as () => void)());
    await press("Close view");
    expect(["line 3", "line 2", "line 1"].filter((l) => !text().includes(l))).toEqual([]);
  });

  it("names another branch's drawer that an undone move touched", async () => {
    const moved = { ...line, kind: "move", amount: "-150.00", ref: null, billId: null, moveId: "55555555-5555-4555-8555-555555555555", canUndo: true };
    const written = { belowZero: false, lines: [{ ...moved, amount: "150.00", kind: "undo" }, { ...moved, branchId: "annex", branchName: "Annex", amount: "-150.00", kind: "undo" }] };
    await render(["cashbook.view", "cashbook.entry"], {
      "POST /cashbook/lines/search": { lines: [moved], more: false, totalIn: "0.00", totalOut: "-150.00" },
      [`POST /cashbook/lines/${moved.id}/undo`]: () => json(201, written),
    });
    await press("Undo");
    await type("Reason", "typed twice");
    await act(async () => button(document.querySelector('[role="dialog"]')!, "Undo").click());
    expect(useUIStore.getState().message).toBe("Undone. ₹150 out of the drawer of Annex");
  });
});

describe("an asset sold", () => {
  const sale = { ...line, kind: "asset_sold", ref: "A-0008", billId: null, personId: null, note: "Old fridge", amount: "5000.00" };
  const undone = { ...sale, id: "99999999-9999-4999-8999-999999999999", kind: "asset_sold_undone", amount: "-5000.00" };
  const answers = { "POST /cashbook/lines/search": { lines: [sale, undone], more: false, totalIn: "5000.00", totalOut: "-5000.00" } };

  it("says so, and opens the asset", async () => {
    await render(["cashbook.view", "assets.view"], answers);
    expect(text()).toContain("Asset sold");
    expect(text()).toContain("Asset sale undone");
    const link = [...document.querySelectorAll("a")].find((a) => a.textContent === "A-0008")!;
    expect(link.getAttribute("href")).toBe("/assets?search=A-0008");
  });

  it("gives the number alone without assets.view", async () => {
    await render(["cashbook.view"], answers);
    expect(text()).toContain("A-0008");
    expect([...document.querySelectorAll("a")].some((a) => a.textContent === "A-0008")).toBe(false);
  });
});

describe("Today", () => {
  it("stands in a white card of its own, apart from the figures and the lines", async () => {
    await render(["cashbook.view", "cashbook.entry", "cashbook.close", "cashbook.bank", "expense.view"], {
      "GET /cashbook/banks": { accounts: [bank] },
      "GET /cashbook/counts": { counts: [{ ...count, at: drawer.since }], more: false },
      "POST /cashbook/lines/search": figures("11000.00", "50.00"),
    });
    const today = [...document.querySelectorAll("h2")].find((h) => h.textContent?.startsWith("Today"))!.parentElement!;
    expect(today.className).toBe(card);
    expect(today.closest(".dark-panel")).toBeNull();
    expect(today.querySelector("[data-figure]")).toBeNull();
    expect(today.contains(document.querySelector("#lines-place"))).toBe(false);
  });
});
