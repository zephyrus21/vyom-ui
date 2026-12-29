// @vitest-environment jsdom
import { act, type ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { apiError, button, field, json, typeInto } from "@/test/dom.tsx";
import { B1, down, id, makeMe, renderStock, settle, stockRoutes, server, choice } from "@/test/stock.tsx";
import type { Reply } from "@/test/products.tsx";
import { todayIn } from "@/shared/stock-rules.ts";
import { ROLE_PRESETS } from "@/shared/permissions.ts";
import { SideMenu } from "@/components/layout/SideMenu.tsx";
import { useUnpricedStore, purchasesChanged } from "@/components/feature/purchases/unpriced.ts";
import { previewPayment } from "@/lib/supplier.ts";
import { Suppliers } from "./Suppliers.tsx";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }), usePathname: () => "/purchases" }));

const today = todayIn("Asia/Kolkata");
const SUPPLIER = id(90);
const PAYMENT = id(95);
const bill = (n: number, o: object = {}) => ({
  purchaseId: id(100 + n), number: `MN/P/000${n}`, billNo: `B${n}`, branchName: "Main", opens: true, billDate: `2026-12-0${n}`,
  dueDate: null, amount: "3000.00", left: "3000.00", state: "unpaid", final: true, ...o,
});
const BUY_TO_COME = "00000000-0000-4000-8000-000000000777";
const payment = (o: object = {}) => ({ id: PAYMENT, number: "MN/SP/0001", paidOn: today, amount: "500.00", branchName: "Main", opens: true, undone: false, ...o });
const supplier = (money: object | null = {}, o: object = {}) => ({
  id: SUPPLIER, name: "Sharma Traders", contact: "Ravi", phone: "9876500000", email: "", address: "", stateCode: "", gstin: "", daysToPay: 15, note: "", archived: false, version: 2,
  products: [{ variantId: id(1), productId: id(2), name: "Running shoe", inPieces: false, unitName: "pair", on: "2026-12-02", price: "120.00" }],
  ...(money && {
    money: {
      balance: "5000.00", overdue: "2000.00", advance: "0.00", final: false, opening: null,
      bills: [bill(2), bill(1, { left: "2000.00", state: "overdue", dueDate: "2026-12-16" })],
      payments: [payment(), payment({ id: id(96), number: "CT/SP/0002", branchName: "City", opens: false })],
      ...money,
    },
  }),
  ...o,
});
const paid = (o: object = {}) => ({
  id: PAYMENT, number: "MN/SP/0001", supplierId: SUPPLIER, supplierName: "Sharma Traders", branchId: B1, branchName: "Main", paidOn: today, amount: "500.00", note: "", actorName: "Asha",
  at: `${today}T10:00:00Z`, parts: [{ way: "cash", accountId: null, accountName: null, amount: "500.00" }], bills: [], undone: null, belowZero: false, ...o,
});
const listed = (money = true) => ({
  total: 1,
  items: [{ id: SUPPLIER, name: "Sharma Traders", contact: "", phone: "9876500000", archived: false, ...(money && { money: { balance: "5000.00", overdue: "2000.00", final: true } }) }],
});

let view: ReturnType<typeof renderStock> | null = null;
let sent: ReturnType<typeof server>["sent"] = [];
const owner = () => makeMe({ branches: [{ id: B1, name: "Main", code: "MN", isOpen: true }] });
const staff = (permissions: readonly string[]) => ({ ...owner(), user: { ...owner().user, role: "Staff" as const, permissions: permissions as never } });
const payer = () => staff(["suppliers.view", "purchases.pay"]);

async function show(routes: Record<string, Reply> = {}, me = owner(), ui: ReactNode = <Suppliers />) {
  const api = server(
    stockRoutes({
      "GET /suppliers": json(200, listed()),
      "GET /suppliers/:id": json(200, supplier()),
      [`GET /suppliers/${SUPPLIER}/entries`]: json(200, { items: [], next: null }),
      "GET /cashbook/here": json(200, { today, lastCountAt: null, accounts: [], upiAccountId: null, cardAccountId: null, waitingExpenses: 0 }),
      "GET /purchases/unpriced": json(200, { count: 3 }),
      "GET /supplier-payments/:id": json(200, paid()),
      [`POST /suppliers/${SUPPLIER}/payments`]: json(201, paid()),
      ...routes,
    }),
  );
  sent = api.sent;
  vi.stubGlobal("fetch", api.fetchMock);
  view = renderStock(ui, me);
  await settle();
}

const dialog = () => [...document.querySelectorAll('[role="dialog"]')].at(-1)!;
const text = () => dialog().textContent!;
const click = async (e: HTMLElement) => {
  act(() => e.click());
  await settle();
};
const press = (name: string, within: ParentNode = document.body) => click(button(within, name));
const type = (label: string, value: string) => act(() => typeInto(field(dialog(), label) as HTMLInputElement, value));
const open = async () => click([...document.querySelectorAll("button")].find((b) => b.textContent?.includes("Sharma Traders"))!);
const posts = (end: string) => sent.filter((s) => s.method === "POST" && s.path.endsWith(end));
const submit = async (name: string) => press(name, dialog());

afterEach(() => {
  view?.unmount();
  view = null;
  vi.unstubAllGlobals();
  useUnpricedStore.setState({ of: null, count: 0, stale: 0 });
});

describe("the list", () => {
  it("shows owed and overdue only with suppliers.financial", async () => {
    await show();
    expect(document.body.textContent).toContain("You owe them ₹5,000");
    expect(document.body.textContent).toContain("Overdue ₹2,000");
    view!.unmount();
    await show({ "GET /suppliers": json(200, listed(false)) }, staff(["suppliers.view"]));
    expect(document.body.textContent).toContain("9876500000");
    expect(document.body.textContent).not.toContain("₹");
    expect(document.querySelector("#suppliers-sort")).toBeNull();
  });
});

describe("a supplier", () => {
  it("shows what is owed, not final, bills, and another branch's payment closed", async () => {
    await show();
    await open();
    const t = document.body.textContent!;
    expect(t).toContain("not final");
    expect(t).toContain("₹2,000 left of ₹3,000");
    expect(t).toContain("Overdue");
    expect(t).toContain("CT/SP/0002");
    expect([...document.querySelectorAll("button")].some((b) => b.textContent!.includes("MN/SP/0001"))).toBe(true);
    expect([...document.querySelectorAll("button")].some((b) => b.textContent!.includes("CT/SP/0002"))).toBe(false);
  });

  it("says they owe the shop, with the advance", async () => {
    await show({ "GET /suppliers/:id": json(200, supplier({ balance: "-500.00", overdue: "0.00", advance: "500.00", final: true, bills: [] })) });
    await open();
    expect(document.body.textContent).toContain("They owe you ₹500");
    expect(document.body.textContent).toContain("Advance ₹500");
  });
});

describe("paying", () => {
  const bills = [bill(2), bill(1, { left: "2000.00" })];

  it("works out which bills get paid, oldest first or picked first", () => {
    expect(previewPayment(bills as never, "2500", []).bills.map((b) => [b.number, b.pays, b.left])).toEqual([
      ["MN/P/0001", "2000.00", "0.00"],
      ["MN/P/0002", "500.00", "2500.00"],
    ]);
    expect(previewPayment(bills as never, "2500", [id(102)]).bills.map((b) => [b.number, b.pays])).toEqual([["MN/P/0002", "2500.00"]]);
    expect(previewPayment(bills as never, "5400", []).advance).toBe("400.00");
  });

  it("starts empty, previews, takes picked bills and sends them", async () => {
    await show();
    await open();
    await press("Pay");
    expect((field(dialog(), "Amount") as HTMLInputElement).value).toBe("");
    await press("Pay all ₹5,000", dialog());
    expect((field(dialog(), "Amount") as HTMLInputElement).value).toBe("5000.00");
    type("Amount", "2500");
    expect(text()).toContain("₹2,000 to MN/P/0001");
    await click(dialog().querySelector<HTMLInputElement>(`#pick-${id(102)}`)!);
    expect(text()).toContain("₹2,500 to MN/P/0002");
    await submit("Pay");
    expect(posts("/payments")[0]!.body).toMatchObject({ amount: "2500.00", date: today, parts: [{ way: "cash", amount: "2500.00" }], picks: [id(102)], note: "" });
  });

  it("asks before paying more than is owed", async () => {
    let n = 0;
    await show({ [`POST /suppliers/${SUPPLIER}/payments`]: () => (n++ === 0 ? json(409, { error: { code: "MORE_THAN_OWED", message: "So far you owe them 5000.00, so 100.00 would be an advance. Pay anyway?", details: { owed: "5000.00", advance: "100.00" } }, requestId: "test" }) : json(201, paid())) });
    await open();
    await press("Pay");
    type("Amount", "5100");
    await submit("Pay");
    expect(text()).toContain("So far you owe them ₹5,000, so ₹100 would be an advance. Pay anyway?");
    await submit("Pay anyway");
    expect(posts("/payments")[1]!.body).toMatchObject({ amount: "5100.00", anyway: true });
  });

  it("asks when the cash moved after a count", async () => {
    let n = 0;
    const here = { today, lastCountAt: `${today}T03:00:00Z`, accounts: [], upiAccountId: null, cardAccountId: null, waitingExpenses: 0 };
    await show({ "GET /cashbook/here": () => json(200, here), [`POST /suppliers/${SUPPLIER}/payments`]: () => (n++ === 0 ? apiError(409, "CASH_QUESTION", "Answer the question about the cash.") : json(201, paid())) });
    await open();
    await press("Pay");
    type("Amount", "100");
    await submit("Pay");
    await click(choice(dialog(), "Since the last count"));
    await submit("Pay");
    expect(posts("/payments")[1]!.body).toMatchObject({ cash: "now" });
  });

  it("repeats a lost payment with the same key, keeping what was typed", async () => {
    let n = 0;
    await show({ [`POST /suppliers/${SUPPLIER}/payments`]: () => (n++ === 0 ? down() : json(201, paid())) });
    await open();
    await press("Pay");
    type("Amount", "100");
    await submit("Pay");
    expect((field(dialog(), "Amount") as HTMLInputElement).value).toBe("100");
    await submit("Try again");
    expect(posts("/payments")[1]!.body).toEqual(posts("/payments")[0]!.body);
  });

  it("shows nothing but this payment without suppliers.financial", async () => {
    await show({ "GET /suppliers": json(200, listed(false)), "GET /suppliers/:id": json(200, supplier(null)) }, payer());
    await open();
    await press("Pay");
    type("Amount", "500");
    expect(text()).not.toContain("Pay all");
    expect(text()).not.toContain("MN/P/0001");
    await submit("Pay");
    expect(text()).toContain("MN/SP/0001");
    expect(text()).toContain("₹500");
    expect(posts("/payments")[0]!.body).toMatchObject({ picks: [] });
  });
});

describe("undoing a payment", () => {
  it("wants a reason, and asks about the drawer", async () => {
    let n = 0;
    await show({
      [`POST /supplier-payments/${PAYMENT}/undo`]: () =>
        n++ === 0 ? apiError(409, "CASH_QUESTION", "A count covers this.") : json(200, paid({ undone: { at: `${today}T11:00:00Z`, reason: "Wrong supplier", by: "Asha" } })),
    });
    await open();
    await click([...document.querySelectorAll("button")].find((b) => b.textContent!.includes("MN/SP/0001"))!);
    await press("Undo payment");
    await submit("Undo payment");
    expect(text()).toContain("Say why.");
    expect(posts("/undo")).toHaveLength(0);
    type("Reason", "Wrong supplier");
    await submit("Undo payment");
    await click(choice(dialog(), "Yes"));
    await submit("Undo payment");
    expect(posts("/undo")[1]!.body).toMatchObject({ reason: "Wrong supplier", cashBack: "now" });
    expect(text()).toContain("Undone by Asha");
  });
});

describe("a new supplier", () => {
  it("names the one that looks the same, and saves anyway when asked", async () => {
    let n = 0;
    await show({
      "POST /suppliers": () =>
        n++ === 0 ? json(409, { error: { code: "SUPPLIER_LOOKS_SAME", message: 'Another supplier, "Sharma Traders", has the same name. Save anyway?', details: { supplierId: SUPPLIER, name: "Sharma Traders" } } }) : json(201, { id: id(91) }),
    });
    await press("New supplier");
    type("Name", "Sharma Traders");
    type("Owed before Vyom (optional)", "700");
    await submit("Save supplier");
    expect(button(dialog(), "Open Sharma Traders")).toBeTruthy();
    await submit("Save anyway");
    expect(posts("/suppliers")[1]!.body).toMatchObject({ name: "Sharma Traders", anyway: true, opening: { amount: "700.00", date: today } });
  });
});

describe("a new supplier after a lost answer", () => {
  it("is sent again with the same key", async () => {
    let n = 0;
    await show({ "POST /suppliers": () => (n++ === 0 ? down() : json(201, { id: id(91) })) });
    await press("New supplier");
    type("Name", "Gupta");
    await submit("Save supplier");
    await press("Try again", dialog());
    const [first, second] = posts("/suppliers").map((p) => p.body!);
    expect(first!.requestKey).toBeTruthy();
    expect(second).toEqual(first);
  });
});

describe("the number waiting for prices in the menu", () => {
  const menu = async (me: ReturnType<typeof owner>, routes: Record<string, Reply> = {}) => show(routes, me, <SideMenu />);
  const read = () => document.querySelector('[aria-label$="waiting for prices"]')?.getAttribute("aria-label");

  it("is shown only with items.cost, and asked again after a purchase changed", async () => {
    await menu(owner());
    expect(read()).toBe("3 purchases waiting for prices");
    act(() => purchasesChanged());
    await settle();
    expect(sent.filter((s) => s.path === "/purchases/unpriced")).toHaveLength(2);
    view!.unmount();
    useUnpricedStore.setState({ of: null, count: 0, stale: 0 });
    await menu(staff(ROLE_PRESETS.Storekeeper));
    expect(read()).toBeUndefined();
    expect(sent.filter((s) => s.path === "/purchases/unpriced")).toHaveLength(0);
  });

  it("shows nothing when it can't be loaded", async () => {
    await menu(owner(), { "GET /purchases/unpriced": () => down() });
    expect(read()).toBeUndefined();
  });
});

describe("goods still to come", () => {
  it("are listed on the supplier's page and lead to their purchase", async () => {
    const owed = { purchaseId: BUY_TO_COME, number: "MN/P2627/0009", returnId: PAYMENT, lineNo: 1, name: "Rice", qty: "4", unitName: "kg", opens: true };
    await show({ "GET /suppliers/:id": json(200, supplier({}, { toCome: [owed] })) });
    await open();
    expect(document.body.textContent).toContain("Goods still to come");
    expect(button(document.body, "4 kg of Rice · MN/P2627/0009")).toBeTruthy();
  });
});

describe("deleting a used supplier that is already put away", () => {
  it("does not advise to put it away", async () => {
    await show({
      "GET /suppliers/:id": json(200, supplier({}, { archived: true })),
      [`DELETE /suppliers/${SUPPLIER}`]: apiError(409, "SUPPLIER_IN_USE", "This supplier has been used, so it can't be deleted. You can put it away instead."),
    });
    await open();
    await press("Delete");
    await submit("Delete");
    expect(text()).toContain("This supplier has been used, so it can't be deleted.");
    expect(text()).not.toContain("put it away");
  });
});
