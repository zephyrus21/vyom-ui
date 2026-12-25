// @vitest-environment jsdom
import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { apiError, button, field, json, typeInto } from "@/test/dom.tsx";
import { server } from "@/test/products.tsx";
import { B1, makeMe, renderStock, settle } from "@/test/stock.tsx";
import { todayIn } from "@/shared/stock-rules.ts";
import { Expenses } from "./Expenses.tsx";
import { ExpenseView } from "./ExpenseView.tsx";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }), usePathname: () => "/expenses" }));
// jsdom has no canvas: the shrinking is lib/image's own test.
vi.mock("@/lib/image.ts", async (real) => ({ ...(await real<typeof import("@/lib/image.ts")>()), shrinkToLimit: async (file: Blob) => file }));

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const today = todayIn("Asia/Kolkata");
const expense = {
  id: id(50), number: "MN/E2627/0001", branchId: B1, branchName: "Main", categoryId: id(1), categoryName: "Staff food", costDate: today, paidDate: today,
  amount: "50.00", payee: "", payeeBillNo: "", note: "", state: "paid", taken: false, recordedBy: "Asha", mine: true, gst: null, reason: "", decidedBy: "Asha",
  at: `${today}T10:00:00Z`, version: 1, parts: [], photos: [],
};

let view: ReturnType<typeof renderStock> | null = null;
const dialog = () => document.querySelector('[role="dialog"]')!;
const click = async (name: string) => {
  act(() => button(document.body, name).click());
  await settle();
};
const choose = async (name: string) => {
  const input = dialog().querySelector<HTMLInputElement>('input[type="file"]')!;
  Object.defineProperty(input, "files", { configurable: true, value: [new File([name], name, { type: "image/png" })] });
  await act(async () => void input.dispatchEvent(new Event("change", { bubbles: true })));
};

afterEach(() => {
  view?.unmount();
  view = null;
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe("photos of an expense", () => {
  it("takes three, drops one, and a failed one is tried again without saving the expense again", async () => {
    let second = 0;
    const api = server({
      "GET /cashbook/here": json(200, { now: `${today}T10:00:00Z`, today, lastCountAt: null, accounts: [], upiAccountId: id(8), cardAccountId: id(8) }),
      "GET /expense-categories": json(200, { items: [{ id: id(1), name: "Staff food", archived: false }] }),
      "GET /expenses/payees": json(200, { payees: [] }),
      "POST /expenses/search": json(200, { items: [], next: null, total: "0.00", categories: [] }),
      "POST /expenses": json(201, { ...expense, sameBill: null }),
      "GET /expenses/:id": json(200, expense),
      [`PUT /expenses/${id(50)}/photos/1`]: new Response(null, { status: 204 }),
      [`PUT /expenses/${id(50)}/photos/2`]: () => (second++ === 0 ? apiError(500, "INTERNAL", "Something went wrong.") : new Response(null, { status: 204 })),
    });
    vi.stubGlobal("fetch", api.fetchMock);
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: (b: Blob) => `blob:${(b as File).name}`, revokeObjectURL: () => {} }));
    view = renderStock(<Expenses />, makeMe());
    await settle();

    await click("Add expense");
    act(() => typeInto(field(dialog(), "Amount") as HTMLInputElement, "50"));
    act(() => {
      const select = field(dialog(), "What was it for?") as unknown as HTMLSelectElement;
      select.value = id(1);
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    for (const name of ["a.png", "b.png", "c.png"]) await choose(name);
    expect(dialog().querySelector('input[type="file"]')).toBeNull();
    act(() => dialog().querySelectorAll("img")[2]!.parentElement!.querySelector("button")!.click());
    expect([...dialog().querySelectorAll("img")].map((i) => i.getAttribute("src"))).toEqual(["blob:a.png", "blob:b.png"]);
    await click("Save expense");

    expect(dialog().textContent).toContain("saved, but not every photo");
    await click("Try photo 2 again");
    const sent = api.sent.filter((s) => s.method !== "GET" && s.path !== "/expenses/search");
    expect(sent.map((s) => `${s.method} ${s.path.replace(id(50), "x")}`)).toEqual(["POST /expenses", "PUT /expenses/x/photos/1", "PUT /expenses/x/photos/2", "PUT /expenses/x/photos/2"]);
    expect(dialog().textContent).not.toContain("saved, but not every photo");
    expect(() => button(dialog(), "Try photo 2 again")).toThrow();
  });

  it("asks once before removing a photo, and keeps the warning", async () => {
    const api = server({
      "GET /cashbook/here": json(200, { now: `${today}T10:00:00Z`, today, lastCountAt: null, accounts: [], upiAccountId: id(8), cardAccountId: id(8) }),
      "GET /expenses/:id": json(200, { ...expense, photos: [{ no: 1, version: "a" }] }),
      [`DELETE /expenses/${id(50)}/photos/1`]: new Response(null, { status: 204 }),
    });
    vi.stubGlobal("fetch", api.fetchMock);
    view = renderStock(<ExpenseView expenseId={id(50)} notice="Same bill number." onClose={() => {}} onChanged={() => {}} />, makeMe());
    await settle();
    const deletes = () => api.sent.filter((s) => s.method === "DELETE");
    await click("Remove photo 1");
    expect(deletes()).toHaveLength(0);
    await click("Yes, remove photo 1");
    expect(deletes()).toHaveLength(1);
    expect(dialog().textContent).toContain("Same bill number.");
  });
});
