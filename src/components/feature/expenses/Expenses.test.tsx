// @vitest-environment jsdom
import { act, type ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { apiError, button, field, json, typeInto } from "@/test/dom.tsx";
import { server, type Reply } from "@/test/products.tsx";
import { B1, choice, makeMe, renderStock, scan, settle } from "@/test/stock.tsx";
import { todayIn } from "@/shared/stock-rules.ts";
import type { ExpenseDetail } from "@/shared/expense-schemas.ts";
import { Expenses } from "./Expenses.tsx";
import { useStore as useWaitingStore } from "./waiting.ts";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }), usePathname: () => "/expenses" }));

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const TEA = id(1);
const today = todayIn("Asia/Kolkata");
const here = (o: object = {}) => ({ now: `${today}T10:00:00Z`, today, lastCountAt: null, accounts: [{ id: id(8), name: "HDFC", archived: false }], upiAccountId: id(8), cardAccountId: id(8), ...o });
const detail = (o: Partial<ExpenseDetail> = {}): ExpenseDetail => ({
  id: id(50), number: "MN/E2627/0001", branchId: B1, branchName: "Main", categoryId: TEA, categoryName: "Staff food", costDate: today, paidDate: today,
  amount: "50.00", payee: "", payeeBillNo: "", note: "", state: "paid", taken: false, recordedBy: "Asha", mine: true, gst: null, months: null, reason: "", decidedBy: "Asha",
  at: `${today}T10:00:00Z`, version: 1, parts: [{ way: "cash", accountId: null, accountName: null, amount: "50.00" }], photos: [], ...o,
});

let view: ReturnType<typeof renderStock> | null = null;
let sent: ReturnType<typeof server>["sent"] = [];
const dialog = () => document.querySelector('[role="dialog"]')!;
const click = async (e: HTMLElement) => {
  act(() => e.click());
  await settle();
};
const type = (label: string, value: string) => act(() => typeInto(field(dialog(), label) as HTMLInputElement, value));
const pick = (label: string, value: string) =>
  act(() => {
    const select = field(dialog(), label) as unknown as HTMLSelectElement;
    select.value = value;
    select.dispatchEvent(new Event("change", { bubbles: true }));
  });
const submit = () => dialog().querySelector<HTMLButtonElement>('button[type="submit"]')!;
const posts = (path = "/expenses") => sent.filter((s) => s.method === "POST" && s.path === path);

async function show(routes: Record<string, Reply> = {}, me = makeMe()) {
  const row = detail();
  const api = server({
    "GET /cashbook/here": json(200, here()),
    "GET /expense-categories": json(200, { items: [{ id: TEA, name: "Staff food", archived: false }] }),
    "GET /expenses/payees": json(200, { payees: ["Ravi"] }),
    "POST /expenses/search": json(200, { items: [row], next: null, total: "50.00", categories: [{ id: TEA, name: "Staff food", total: "50.00" }] }),
    "POST /expenses": json(201, { ...row, sameBill: null }),
    "GET /expenses/:id": json(200, row),
    ...routes,
  });
  sent = api.sent;
  vi.stubGlobal("fetch", api.fetchMock);
  view = renderStock((<Expenses />) as ReactNode, me);
  await settle();
}
const open = () => click(button(document.body, "Add expense"));
const clerk = () => makeMe({ role: "Staff", permissions: ["expense.create"] });
const row = () => click([...document.querySelectorAll<HTMLButtonElement>("li button")][0]!);
const fill = () => {
  type("Amount", "50");
  pick("What was it for?", TEA);
};

afterEach(() => {
  view?.unmount();
  view = null;
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe("the list", () => {
  it("shows rows, totals and filters", async () => {
    await show();
    expect(document.body.textContent).toContain("MN/E2627/0001");
    expect(document.querySelector('section[aria-label="Total of these expenses"] p')!.textContent).toBe("₹50");
    // The sums per category are behind one line, so that the expenses are in view.
    const sums = document.querySelector("details")!;
    expect(sums.open).toBe(false);
    expect(sums.querySelector("summary")!.textContent).toBe("Total by category");
    expect(sums.textContent).toContain("Staff food₹50");
    await act(async () => {
      const state = field(document.body, "State") as unknown as HTMLSelectElement;
      state.value = "waiting";
      state.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await settle();
    expect(posts("/expenses/search").at(-1)!.body).toEqual({ state: "waiting" });
  });
});

describe("adding", () => {
  it("shows amount, category, way and day, saves cash today, and offers that category again", async () => {
    await show();
    await open();
    expect(field(dialog(), "GST in the amount (optional)").closest("[hidden]")).not.toBeNull();
    expect(choice(dialog(), "Cash").checked).toBe(true);
    expect((field(dialog(), "Day") as HTMLInputElement).value).toBe(today);
    fill();
    await click(submit());
    expect(posts()[0]!.body).toMatchObject({ amount: "50.00", categoryId: TEA, costDate: today, pay: { date: today, parts: [{ way: "cash", accountId: null, amount: "50.00" }] } });
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    await open();
    await click(button(dialog(), "Staff food"));
    expect((field(dialog(), "What was it for?") as unknown as HTMLSelectElement).value).toBe(TEA);
  });

  it("without the pay right sends for approval, with the drawer tick", async () => {
    await show({}, clerk());
    await open();
    expect(submit().textContent).toBe("Send for approval");
    fill();
    await click(choice(dialog(), "Already paid from the drawer"));
    await click(submit());
    expect(posts()[0]!.body).toMatchObject({ pay: { parts: [{ way: "cash", accountId: null, amount: "50.00" }] } });
  });

  it("opens More when a field in it is wrong", async () => {
    await show();
    await open();
    fill();
    await click(button(dialog(), "More"));
    type("GST in the amount (optional)", "60");
    await click(button(dialog(), "Less"));
    await click(submit());
    expect(dialog().textContent!.split("The GST must be less than the amount.")).toHaveLength(2);
    expect(posts()).toHaveLength(0);
  });

  it("asks for the account only when the shop has several", async () => {
    await show({ "GET /cashbook/here": json(200, here({ accounts: [{ id: id(8), name: "HDFC", archived: false }, { id: id(9), name: "SBI", archived: false }] })) });
    await open();
    expect(dialog().textContent).not.toContain("Account");
    await click(choice(dialog(), "UPI"));
    expect((field(dialog(), "Account") as unknown as HTMLSelectElement).value).toBe(id(8));
  });

  it("says once what is wrong with a split, in money", async () => {
    await show();
    await open();
    fill();
    await click(button(dialog(), "Split"));
    expect(dialog().textContent).toContain("The parts must add up to ₹50.");
    await click(submit());
    expect(dialog().textContent!.split("Enter an amount for each part.")).toHaveLength(2);
  });

  it("adds a category without leaving the form", async () => {
    await show({ "POST /expense-categories": json(201, { id: id(2) }) });
    await open();
    type("Amount", "50");
    pick("What was it for?", "new");
    type("Name of the new category", "Snacks");
    await click(button(dialog(), "Add category"));
    expect(posts("/expense-categories")[0]!.body).toEqual({ name: "Snacks" });
    expect((field(dialog(), "Amount") as HTMLInputElement).value).toBe("50");
  });

  it("saves and warns about the same bill number", async () => {
    await show({ "POST /expenses": json(201, { ...detail(), sameBill: { id: id(49), number: "MN/E2627/0000" } }) });
    await open();
    fill();
    await click(submit());
    expect(dialog().textContent).toContain("MN/E2627/0000 has the same bill number");
  });

  it("freezes on a cut answer, and Try again sends the same key", async () => {
    await show({ "POST /expenses": () => new Response('{"id":"', { status: 201 }) });
    await open();
    fill();
    await click(submit());
    await click(button(dialog(), "Try again"));
    expect(posts()).toHaveLength(2);
    expect(posts()[1]!.body).toEqual(posts()[0]!.body);
  });

  it("keeps what was typed through a scan and a lost connection, and sends the same key again", async () => {
    let calls = 0;
    await show({
      "POST /expenses": () => {
        if (calls++ === 0) throw new TypeError("offline");
        return json(201, { ...detail(), sameBill: null });
      },
    });
    await open();
    fill();
    act(() => field(dialog(), "Amount").focus());
    await act(async () => scan("8901234567890"));
    expect((field(dialog(), "Amount") as HTMLInputElement).value).toBe("50");
    expect(posts()).toHaveLength(0);
    await click(submit());
    expect((field(dialog(), "Amount") as HTMLInputElement).value).toBe("50");
    await click(button(dialog(), "Try again"));
    expect(posts()[1]!.body).toEqual(posts()[0]!.body);
  });
});

describe("the waiting ones", () => {
  it("shows them without the other filters", async () => {
    await show({ "GET /cashbook/here": json(200, here({ waitingExpenses: 2 })) });
    await act(async () => {
      const way = field(document.body, "Paid by") as unknown as HTMLSelectElement;
      way.value = "upi";
      way.dispatchEvent(new Event("change", { bubbles: true }));
    });
    act(() => useWaitingStore.setState({ count: 2 }));
    await click(button(document.body, "2 waiting for approval. Show them"));
    expect(posts("/expenses/search").at(-1)!.body).toEqual({ state: "waiting" });
  });
});

describe("a count made while the form is open", () => {
  const AT = `${today}T09:00:00Z`;
  const refusal = json(409, { error: { code: "CASH_QUESTION", message: "The drawer was counted.", details: { lastCountAt: AT } } });
  const counted = () => {
    let reads = 0;
    return { "GET /cashbook/here": () => json(200, here({ lastCountAt: reads++ === 0 ? null : AT })) };
  };

  it("is asked about when adding, and what was typed stays", async () => {
    let calls = 0;
    await show({ ...counted(), "POST /expenses": () => (calls++ === 0 ? refusal.clone() : json(201, { ...detail(), sameBill: null, belowZero: true })) });
    await open();
    fill();
    await click(submit());
    expect(posts()[0]!.body).toMatchObject({ pay: { lastCountAt: null } });
    expect((field(dialog(), "Amount") as HTMLInputElement).value).toBe("50");
    expect(choice(dialog(), "Since the last count").checked).toBe(false);
    await click(submit());
    expect(posts()).toHaveLength(1);
    await click(choice(dialog(), "Since the last count"));
    await click(submit());
    expect(posts()[1]!.body).toMatchObject({ pay: { cash: "now", lastCountAt: AT } });
    expect(dialog().textContent).toContain("More goes out than the book shows");
  });

  it("is asked about when approving", async () => {
    let calls = 0;
    const path = `/expenses/${id(50)}/pay`;
    await show({
      ...counted(),
      "GET /expenses/:id": json(200, detail({ state: "waiting", paidDate: null, parts: [], mine: false })),
      [`POST ${path}`]: () => (calls++ === 0 ? refusal.clone() : json(200, { ...detail(), belowZero: true })),
    });
    await row();
    await click(button(dialog(), "Approve and pay"));
    await click(submit());
    await click(choice(dialog(), "Since the last count"));
    await click(submit());
    expect(posts(path)[1]!.body).toMatchObject({ pay: { cash: "now", lastCountAt: AT } });
    expect(dialog().textContent).toContain("More goes out than the book shows");
  });
});

describe("one expense", () => {
  it("of a branch that is gone can still be cancelled", async () => {
    await show({ "GET /expenses/:id": json(200, detail({ branchId: id(99), branchName: "Old" })) });
    await row();
    expect(() => button(dialog(), "Cancel expense")).not.toThrow();
    expect(dialog().textContent).not.toContain("Switch to that branch");
  });

  it("shows which fields of a paid one can still be changed", async () => {
    await show();
    await row();
    await click(button(dialog(), "Edit"));
    expect(dialog().textContent).toContain("can't be changed");
    expect(() => field(dialog(), "Amount")).toThrow();
    expect(() => field(dialog(), "Note (optional)")).not.toThrow();
  });

  it("takes how many months a new one covers", async () => {
    await show();
    await open();
    fill();
    await click(button(dialog(), "More"));
    type("Covers months (optional)", "12");
    await click(submit());
    expect(posts()[0]!.body).toMatchObject({ months: 12 });
  });

  it("says over how many months, and changes it on a paid one, the cash book untouched", async () => {
    const path = `/expenses/${id(50)}/months`;
    await show({ "GET /expenses/:id": json(200, detail({ months: 12 })), [`PATCH ${path}`]: json(200, detail({ months: null, version: 2 })) });
    await row();
    expect(dialog().textContent).toContain("over 12 months");
    await click(button(dialog(), "Change months"));
    expect(dialog().textContent).toContain("The cash book isn't changed.");
    type("Covers months (optional)", "");
    await click(submit());
    expect(sent.find((s) => s.method === "PATCH" && s.path === path)!.body).toEqual({ version: 1, months: null });
    expect(dialog().textContent).not.toContain("over 12 months");
    expect(() => button(dialog(), "Spread over months")).not.toThrow();
  });

  it("offers no change of months without the pay right", async () => {
    await show({ "GET /expenses/:id": json(200, detail({ months: 12, state: "waiting", paidDate: null, parts: [] })) }, clerk());
    await row();
    expect(dialog().textContent).toContain("over 12 months");
    expect(() => button(dialog(), "Change months")).toThrow();
  });

  it("approves and pays a waiting one", async () => {
    await show({ "GET /expenses/:id": json(200, detail({ state: "waiting", paidDate: null, parts: [], mine: false })), [`POST /expenses/${id(50)}/pay`]: json(200, detail()) });
    await row();
    await click(button(dialog(), "Approve and pay"));
    await click(submit());
    expect(posts(`/expenses/${id(50)}/pay`)[0]!.body).toMatchObject({ version: 1, pay: { date: today, parts: [{ way: "cash", accountId: null, amount: "50.00" }] } });
  });

  it("asks about the cash when a cancel needs it, and keeps the reason", async () => {
    let calls = 0;
    await show({
      [`POST /expenses/${id(50)}/cancel`]: () =>
        calls++ === 0 ? json(409, { error: { code: "CASH_QUESTION", message: "Say what happened to the cash.", details: { lastCountAt: `${today}T09:00:00Z` } } }) : json(200, detail({ state: "cancelled" })),
    });
    await row();
    await click(button(dialog(), "Cancel expense"));
    type("Reason", "Entered twice");
    await click(submit());
    await click(choice(dialog(), "No, it was entered wrong"));
    expect(dialog().textContent).not.toContain("goes back");
    expect(dialog().textContent).toContain("No cash is expected back.");
    await click(submit());
    const [first, second] = posts(`/expenses/${id(50)}/cancel`);
    expect(second!.body).toEqual({ ...(first!.body as object), requestKey: expect.any(String), cashBack: "wrong" });
  });

  it("refuses with a reason", async () => {
    await show({ "GET /expenses/:id": json(200, detail({ state: "waiting", paidDate: null, parts: [], mine: false })), [`POST /expenses/${id(50)}/refuse`]: apiError(409, "EXPENSE_CHANGED", "This expense was changed. Open it again.") });
    await row();
    await click(button(dialog(), "Refuse"));
    await click(submit());
    expect(dialog().textContent).toContain("Say why.");
    type("Reason", "No bill");
    await click(submit());
    expect(dialog().textContent).toContain("This expense was changed.");
  });
});

describe("on a wide screen", () => {
  it("opens an expense beside the list, and what is asked from it over that", async () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener() {}, removeEventListener() {} }));
    const cancelled = detail({ state: "cancelled", version: 2, reason: "typed twice" });
    await show({ [`POST /expenses/${id(50)}/cancel`]: json(200, cancelled) });
    await row();
    const region = () => document.querySelector('[role="region"][aria-labelledby]:not([aria-label])')!;
    expect(region().textContent).toContain("MN/E2627/0001");
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(document.querySelector("li button")!.getAttribute("aria-current")).toBe("true");
    await click(button(region(), "Cancel expense"));
    expect(dialog().textContent).toContain("Cancel MN/E2627/0001");
    expect(region().textContent).toContain("Recorded by");
    await click(button(dialog(), "Cancel"));
    expect(document.activeElement!.textContent).toBe("Cancel expense");
    // Done: the button is gone, so the focus goes to what the expense now says instead of falling to the body.
    await click(button(region(), "Cancel expense"));
    type("Reason", "typed twice");
    await click(submit());
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(document.activeElement!.textContent).toBe("₹50");
    expect(region().contains(document.activeElement)).toBe(true);
  });
});

describe("an expense of an asset", () => {
  const of = (asset: ExpenseDetail["asset"]) => ({
    "POST /expenses/search": json(200, { items: [detail({ asset })], next: null, total: "50.00", categories: [] }),
    "GET /expenses/:id": json(200, detail({ asset })),
  });

  it("names it, in the list and in the view, where it opens it", async () => {
    await show(of({ id: id(90), no: 8, name: "Fridge" }));
    expect(document.querySelector("li button")!.textContent).toContain("A-0008 Fridge");
    await row();
    const link = dialog().querySelector("a")!;
    expect([link.textContent, link.getAttribute("href")]).toEqual(["A-0008 Fridge", "/assets?search=A-0008"]);
  });

  it("gives only its number, and no link, without assets.view", async () => {
    await show(of({ id: id(90), no: 8 }), makeMe({ role: "Staff", permissions: ["expense.view"] }));
    await row();
    expect(dialog().textContent).toContain("AssetA-0008");
    expect(dialog().querySelector("a")).toBeNull();
  });
});
