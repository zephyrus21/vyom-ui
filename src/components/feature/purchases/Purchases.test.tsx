// @vitest-environment jsdom
import { act, type ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { apiError, button, field, json, typeInto } from "@/test/dom.tsx";
import { branchRow } from "@/test/dom.tsx";
import { B1, B2, down, id, makeMe, P, pick, renderStock, scan, settle, shoeDetail, shoeRow, stockRoutes, server, V } from "@/test/stock.tsx";
import type { Reply } from "@/test/products.tsx";
import { todayIn } from "@/shared/stock-rules.ts";
import type { PurchaseDetail } from "@/lib/purchase-form.ts";
import { ROLE_PRESETS } from "@/shared/permissions.ts";
import { BELOW_ZERO } from "@/components/feature/expenses/ExpenseForm.tsx";
import { StockInModal } from "@/components/feature/stock/StockInModal.tsx";
import { Purchases } from "./Purchases.tsx";

vi.mock("@/lib/image.ts", async (orig) => ({ ...(await orig<typeof import("@/lib/image.ts")>()), shrinkToLimit: vi.fn(async (file: Blob) => file) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }), usePathname: () => "/purchases" }));

const today = todayIn("Asia/Kolkata");
const SUPPLIER = id(90);
const BUY = id(91);
const product = shoeDetail({ tracksExpiry: false, variants: shoeDetail().variants.map((v) => ({ ...v, costPrice: "100.00", price: "125.00" })) });
const branches = [branchRow({ id: B1, name: "Main", code: "MN" })];
const line = (o: object = {}): PurchaseDetail["lines"][number] => ({
  lineNo: 1, variantId: V.black6, productId: P.shoe, name: "Running shoe (6, Black)", qty: "10", inPieces: false, unitName: "pair", pieceName: null, packSize: null,
  gstRate: "5.00", expiryDate: null, onHand: "10", gone: "0", settled: "0", price: "120.00", net: "1200.00", gst: "60.00", total: "1260.00", value: "1260.00", ...o,
});
const detail = (o: Partial<PurchaseDetail> = {}): PurchaseDetail => ({
  id: BUY, number: "MN/P2627/0001", kind: "purchase", branchId: B1, branchName: "Main", supplierId: SUPPLIER, supplierName: "Sharma Traders", billNo: "1187", billState: "has",
  billDate: today, pricesWithGst: false, costWithGst: true, note: "", reason: "", actorName: "Asha", at: `${today}T10:00:00Z`, version: 3,
  cancelled: false, pricesMissing: false, somePriced: true, billMissing: false, stillToCome: false,
  amounts: { discount: "0.00", charges: "0.00", typedTotal: null, net: "1200.00", gst: "60.00", sum: "1260.00", rounding: "0.00", total: "1260.00", final: true },
  lines: [line()], photos: [], payments: [], returns: [], history: [], ...o,
});
const row = (o: object = {}) => ({
  id: BUY, number: "MN/P2627/0001", kind: "purchase", supplierId: SUPPLIER, supplierName: "Sharma Traders", billNo: "1187", billState: "has", billDate: today,
  cancelled: false, pricesMissing: false, billMissing: false, stillToCome: false, total: "1260.00", ...o,
});

let view: ReturnType<typeof renderStock> | null = null;
let sent: ReturnType<typeof server>["sent"] = [];
const owner = () => makeMe({ branches: [{ id: B1, name: "Main", code: "MN", isOpen: true }] });
const storekeeper = () => ({ ...owner(), user: { ...owner().user, role: "Staff" as const, permissions: ROLE_PRESETS.Storekeeper } });

async function show(routes: Record<string, Reply> = {}, me = owner(), ui: ReactNode = <Purchases />) {
  const api = server(
    stockRoutes(
      {
        "GET /products": json(200, { total: 1, items: [{ ...shoeRow(), matchedBarcode: true }] }),
        "GET /branches": json(200, branches),
        "GET /shop/settings": json(200, { pricesIncludeGst: true }),
        "GET /suppliers": json(200, { total: 1, items: [{ id: SUPPLIER, name: "Sharma Traders", contact: "", phone: "", archived: false, money: { balance: "42000.00", overdue: "0.00", final: true } }] }),
        "GET /suppliers/:id": json(200, { money: { balance: "0.00", overdue: "0.00", final: true, advance: "0.00", bills: [] } }),
        "GET /purchases/form": json(200, { pricesWithGst: false, products: [] }),
        "GET /purchases/unpriced": json(200, { count: 0 }),
        "POST /purchases/search": json(200, { rows: [row()], more: false, total: "1260.00" }),
        "POST /purchases": json(201, detail()),
        "GET /purchases/:id": json(200, detail()),
        ...routes,
      },
      product,
    ),
  );
  sent = api.sent;
  vi.stubGlobal("fetch", api.fetchMock);
  view = renderStock(ui, me);
  await settle();
}

const dialog = () => [...document.querySelectorAll('[role="dialog"]')].at(-1)!;
const click = async (e: HTMLElement) => {
  act(() => e.click());
  await settle();
};
const press = (name: string, within: ParentNode = document.body) => click(button(within, name));
const type = (label: string, value: string) => act(() => typeInto(field(dialog(), label) as HTMLInputElement, value));
const named = (name: string) => document.querySelector<HTMLInputElement>(`[aria-label="${name}"]`)!;
const fill = (name: string, value: string) => act(() => typeInto(named(name), value));
const none = { count: 0, lines: [] };
const sold = (...of: [string, string, string][]) => ({ count: of.length, lines: of.map(([qty, unitName, name], i) => ({ lineNo: i + 1, name, qty, unitName })) });
const posts = () => sent.filter((s) => s.method === "POST" && s.path === "/purchases");
const scanIn = async (code = "SHOE-BLK-6") => {
  scan(code);
  await settle();
};
const NAME = "Running shoe (6, Black)";
async function newPurchase(routes: Record<string, Reply> = {}, me = owner()) {
  await show(routes, me);
  await press("New purchase");
  pick(field(dialog(), "Supplier") as unknown as HTMLSelectElement, SUPPLIER);
  await settle();
  type("Bill number", "1187");
  (document.activeElement as HTMLElement).blur();
  await scanIn();
}
const text = () => dialog().textContent!;

afterEach(() => {
  view?.unmount();
  view = null;
  vi.unstubAllGlobals();
});

describe("a new purchase", () => {
  it("counts scans on one line, also from a field, and keeps the code out of it", async () => {
    await newPurchase();
    act(() => named(`Price of ${NAME}`).focus());
    await scanIn();
    expect([named(`Quantity of ${NAME}`).value, named(`Price of ${NAME}`).value]).toEqual(["2", ""]);
    expect(text()).toContain("You owe them ₹42,000");
  });

  it("shows a cost that went up beside the selling price, with Change price only for who may", async () => {
    await newPurchase();
    fill(`Price of ${NAME}`, "120");
    expect(text()).toContain("Cost ₹100 → ₹126, you sell at ₹125");
    expect(text()).toContain("A new price is for every branch.");
    expect(text()).toContain("Total ₹126");
    view!.unmount();
    await newPurchase({}, { ...owner(), user: { ...owner().user, role: "Staff", permissions: ["suppliers.view", "purchases.create", "items.cost", "stock.view"] } });
    fill(`Price of ${NAME}`, "120");
    expect(text()).toContain("you sell at ₹125");
    expect(() => button(dialog(), "Change price")).toThrow();
  });

  it("sends a bill that comes later", async () => {
    await newPurchase();
    await click([...dialog().querySelectorAll("label")].find((l) => l.textContent === "Comes later")!.querySelector("input")!);
    await press("Save purchase");
    expect(posts()[0]!.body).toMatchObject({ billState: "later", billNo: "", supplierId: SUPPLIER, lines: [{ variantId: V.black6, qty: "1", price: null }] });
  });

  it("shows no price or total to a Storekeeper", async () => {
    const without = { ...detail(), amounts: undefined, lines: [line({ price: undefined, total: undefined, value: undefined })] };
    await newPurchase({ "POST /purchases": json(201, without) }, storekeeper());
    expect(text()).toContain("The prices will be added by someone else.");
    expect(text()).not.toMatch(/₹(?!42)|Price of|Total|Their bill says|Discount|Other charges/);
    expect(named(`Price of ${NAME}`)).toBeNull();
    await press("Save purchase");
    expect(JSON.stringify(posts()[0]!.body)).not.toMatch(/price"|discount|charges|typedTotal/);
  });

  it("keeps what was typed when the connection drops, and sends the same request again", async () => {
    let first = true;
    await newPurchase({ "POST /purchases": () => (first ? ((first = false), down()) : json(201, detail())) });
    fill(`Price of ${NAME}`, "120");
    await press("Save purchase");
    expect(text()).toContain("may or may not have been saved");
    expect([named(`Quantity of ${NAME}`).value, named(`Price of ${NAME}`).value]).toEqual(["1", "120"]);
    await press("Close", dialog().querySelector("form")!);
    expect(text()).toContain("may have gone through");
    await press("Keep open");
    await press("Try again");
    expect(posts()).toHaveLength(2);
    expect(posts()[1]!.body).toEqual(posts()[0]!.body);
  });

  it("asks in place about a total that differs and a bill entered twice, with the same key", async () => {
    await newPurchase({
      "POST /purchases": (init) => {
        const body = JSON.parse(String(init.body)) as { typedAnyway?: boolean; sameBillAnyway?: boolean };
        if (!body.typedAnyway) return json(409, { error: { code: "TOTAL_DIFFERS", message: "Their bill says 900.00, but the lines add up to 126.00. Save anyway?", details: { typed: "900.00", sum: "126.00" } }, requestId: "test" });
        if (!body.sameBillAnyway) return apiError(409, "PURCHASE_SAME_BILL", "Bill 1187 of this supplier is already entered: MN/P2627/0001. Save anyway?");
        return json(201, detail({ lines: [line({ settled: "3" })] }));
      },
    });
    fill(`Price of ${NAME}`, "120");
    type("Their bill says", "900");
    await press("Save purchase");
    expect(text()).toContain("Their bill says ₹900, but the lines add up to ₹126. Save anyway?");
    await press("Back");
    expect(named(`Price of ${NAME}`).value).toBe("120");
    await press("Save purchase");
    await press("Save anyway");
    await press("Save anyway");
    const [, second, , last] = posts().map((p) => p.body!);
    expect(last).toEqual({ ...second, typedAnyway: true, sameBillAnyway: true });
    // What was settled is said on the opened purchase.
    expect(document.body.textContent).toContain("3 pair went to sales that had waited for stock.");
  });

  it("asks before it closes with something typed", async () => {
    await newPurchase();
    await press("Cancel", dialog());
    expect(text()).toContain("Close without saving?");
    await press("Keep editing");
    expect(named(`Quantity of ${NAME}`)).not.toBeNull();
  });

  it("puts a product made on top of it on a line", async () => {
    await show({
      "GET /product-details/labels": json(200, { items: [] }),
      "POST /products": json(201, { id: P.shoe }),
      "GET /products/:id": json(200, { ...product, name: "Nails", variants: [{ ...product.variants[0]!, optionValues: [] }], optionNames: [] }),
    });
    await press("New purchase");
    await press("New product", dialog());
    type("Name", "Nails");
    type("Selling price (including GST)", "10");
    const gst = field(dialog(), "GST") as unknown as HTMLSelectElement;
    pick(gst, [...gst.options].find((o) => o.text === "5%")!.value);
    await press("Add product", dialog());
    expect(named("Quantity of Nails").value).toBe("1");
    expect(text()).toContain("New purchase");
  });

  it("makes a new product of a scanned barcode that nobody has, and puts it on a line", async () => {
    await newPurchase({
      "GET /products": (_i, url) => json(200, url.searchParams.get("search") === "SHOE-BLK-6" ? { total: 1, items: [{ ...shoeRow(), matchedBarcode: true }] } : { total: 0, items: [] }),
      "GET /product-details/labels": json(200, { items: [] }),
    });
    act(() => named(`Price of ${NAME}`).focus());
    await scanIn("8901234567890");
    expect(text()).toContain("No product has the barcode 8901234567890.");
    await press("New product with this barcode", dialog());
    expect((field(dialog(), "Barcode") as HTMLInputElement).value).toBe("8901234567890");
  });
});

describe("paid now", () => {
  const here = { now: `${today}T10:00:00Z`, today, lastCountAt: null, accounts: [{ id: id(8), name: "HDFC", archived: false }], upiAccountId: id(8), cardAccountId: id(8) };

  it("goes with the purchase, and asks about more than is owed with the same key", async () => {
    await newPurchase({
      "GET /cashbook/here": json(200, here),
      "POST /purchases": (init) =>
        (JSON.parse(String(init.body)) as { pay: { anyway?: boolean } }).pay.anyway ? json(201, detail()) : json(409, { error: { code: "MORE_THAN_OWED", message: "So far you owe them 200.00, so 400.00 would be an advance. Pay anyway?", details: { owed: "200.00", advance: "400.00" } }, requestId: "test" }),
    });
    fill(`Price of ${NAME}`, "120");
    type("Paid now (optional)", "100");
    await settle();
    expect(text()).toContain("Left to pay on this bill ₹26.");
    await press("Save purchase");
    expect(text()).toContain("With this bill you would owe them ₹200, so ₹400 of what you pay would be an advance. Save anyway?");
    await press("Save anyway");
    const [first, second] = posts().map((p) => p.body!);
    expect(first!.pay).toEqual({ amount: "100.00", date: today, parts: [{ way: "cash", accountId: null, amount: "100.00" }], lastCountAt: null });
    expect(second).toEqual({ ...first, pay: { ...(first!.pay as object), anyway: true } });
  });

  it("asks when the cash moved after a count, and keeps the key", async () => {
    let first = true;
    await newPurchase({
      "GET /cashbook/here": json(200, here),
      "POST /purchases": () => (first ? ((first = false), apiError(409, "CASH_QUESTION", "Answer the question about the cash, then save again.")) : json(201, detail())),
    });
    type("Paid now (optional)", "100");
    await press("Save purchase");
    expect(text()).toContain("Answer the question about the cash");
    await press("Save purchase");
    expect(posts()[1]!.body!.requestKey).toBe(posts()[0]!.body!.requestKey);
  });

  it("is not there without purchases.pay", async () => {
    await newPurchase({}, { ...owner(), user: { ...owner().user, role: "Staff", permissions: ["suppliers.view", "purchases.create", "items.cost", "stock.view"] } });
    expect(text()).not.toContain("Paid now");
  });
});

describe("made here", () => {
  it("has no supplier, bill or charges", async () => {
    await show({ "POST /purchases": json(201, detail({ kind: "made", supplierId: null, supplierName: "" })) });
    await press("Made here");
    await scanIn();
    expect(text()).not.toMatch(/Supplier|Bill number|Other charges|Their bill says/);
    fill(`Cost for one of ${NAME}`, "80");
    await press("Save", dialog());
    expect(Object.keys(posts()[0]!.body!).sort()).toEqual(["billDate", "kind", "lines", "note", "requestKey"]);
  });
});

describe("the list and one purchase", () => {
  const open = () => click(document.getElementById(`purchase-${BUY}`)!);

  it("filters by state, and shows what waits for prices", async () => {
    await show({ "GET /purchases/unpriced": json(200, { count: 2 }) });
    await press("2 waiting for prices. Show them");
    expect(sent.filter((s) => s.path === "/purchases/search").at(-1)!.body).toEqual({ state: "prices_missing" });
  });

  it("changes a purchase with its version and line numbers, and says what it did to sales", async () => {
    await show({ "PUT /purchases/:id": json(200, { purchase: detail({ version: 4 }), updatedSales: sold(["4", "pcs", "Rice"], ["2", "kg", "Dal"]), waitingAgain: none }) });
    await open();
    await press("Change");
    fill(`Price of ${NAME}`, "110");
    await press("Save changes");
    expect(sent.find((s) => s.method === "PUT")!.body).toMatchObject({ version: 3, lines: [{ lineNo: 1, price: "110.00", qty: "10" }] });
    expect(document.body.textContent).toContain("4 pcs of Rice and 2 kg of Dal already sold, their cost was updated.");
  });

  it("asks for their total again after a figure changes", async () => {
    await show({ "GET /purchases/:id": json(200, detail({ amounts: { ...detail().amounts!, typedTotal: "1260.00" } })) });
    await open();
    await press("Change");
    expect(field(dialog(), "Their bill says").value).toBe("1260.00");
    fill(`Quantity of ${NAME}`, "9");
    expect(field(dialog(), "Their bill says").value).toBe("");
    expect(text()).toContain("type their bill's total again");
  });

  it("cancels with a reason, and not once something is gone", async () => {
    await show({ "POST /purchases/:id/cancel": json(200, {}), [`POST /purchases/${BUY}/cancel`]: json(200, { purchase: detail({ cancelled: true, reason: "Wrong" }), updatedSales: none, waitingAgain: sold(["3", "pair", NAME]) }) });
    await open();
    await press("Cancel purchase");
    type("Reason", "Wrong");
    await press("Cancel purchase", dialog());
    expect(sent.find((s) => s.path.endsWith("/cancel"))!.body).toMatchObject({ version: 3, reason: "Wrong" });
    expect(document.body.textContent).toContain(`Sales of 3 pair of ${NAME} that had waited for this stock are waiting again.`);
    view!.unmount();
    await show({ "GET /purchases/:id": json(200, detail({ lines: [line({ gone: "3", onHand: "7" })] })) });
    await open();
    expect(document.body.textContent).toContain("can't be cancelled");
    expect(() => button(document.body, "Cancel purchase")).toThrow();
  });
});

describe("putting right", () => {
  const open = () => click(document.getElementById(`purchase-${BUY}`)!);

  it("keeps what was typed when it was changed by someone else, shows the new one, and never writes over it", async () => {
    let reads = 0;
    await show({
      "GET /purchases/:id": () => Response.json(detail(++reads === 1 ? {} : { version: 7, note: "Theirs" })),
      "PUT /purchases/:id": () => apiError(409, "PURCHASE_CHANGED", "Changed."),
    });
    await open();
    await press("Change");
    fill(`Price of ${NAME}`, "110");
    await press("Save changes");
    expect(text()).toContain("changed by someone else");
    expect(named(`Price of ${NAME}`).value).toBe("110");
    await press("Save changes");
    expect(sent.filter((s) => s.method === "PUT").map((s) => s.body!.version)).toEqual([3, 3]);
    await press("Look at what it says now");
    expect(text()).toContain("Note: Theirs");
  });

  it("sends an emptied due date as none", async () => {
    const owed = { owed: "1260.00", left: "1260.00", dueDate: "2027-01-31", state: "unpaid" as const };
    await show({ "GET /purchases/:id": json(200, detail({ money: owed })), "PUT /purchases/:id": json(200, { purchase: detail(), updatedSales: none, waitingAgain: none }) });
    await open();
    await press("Change");
    act(() => typeInto(field(dialog(), "Due date (optional)") as HTMLInputElement, ""));
    await press("Save changes");
    expect(sent.find((s) => s.method === "PUT")!.body!.dueDate).toBeNull();
  });

  it("offers to undo the payments picked for a cancelled purchase", async () => {
    const paid = { id: id(95), number: "MN/SP/0001", paidOn: today, amount: "500.00", branchName: "Main", opens: true, undone: false };
    await show({ "GET /purchases/:id": json(200, detail({ cancelled: true, payments: [paid, { ...paid, id: id(94), number: "MN/SP/0002", undone: true }] })) });
    await open();
    expect(document.body.textContent).toContain("If it never happened, undo it");
    expect(document.body.textContent).not.toContain("Invalid Date");
    expect(button(document.body, "Undo MN/SP/0001")).toBeTruthy();
    expect(() => button(document.body, "Undo MN/SP/0002")).toThrow();
  });
});

describe("Stock in", () => {
  it("leads to the purchase form for who may record one", async () => {
    await show({}, owner(), <StockInModal onClose={() => {}} onDone={() => {}} />);
    await press("Record a purchase");
    expect(text()).toContain("New purchase");
    view!.unmount();
    await show({}, makeMe({ role: "Staff", permissions: ["stock.in", "stock.view"] }), <StockInModal onClose={() => {}} onDone={() => {}} />);
    expect(document.body.textContent).not.toContain("Record a purchase");
  });
});

describe("from a purchase", () => {
  it("adds a new supplier and comes back with it chosen", async () => {
    await show({ "POST /suppliers": json(201, { id: id(96) }) });
    await press("New purchase");
    await press("New supplier", dialog());
    type("Name", "Gupta and Sons");
    await press("Save supplier", dialog());
    expect((field(dialog(), "Supplier") as unknown as HTMLSelectElement).value).toBe(id(96));
  });

  it("does not choose a put away supplier that looks the same, and offers to take them back", async () => {
    const same = () => json(409, { error: { code: "SUPPLIER_LOOKS_SAME", message: "Gupta looks the same.", details: { supplierId: id(97), name: "Gupta" } }, requestId: "test" });
    await show({
      "POST /suppliers": same(),
      "GET /suppliers/:id": json(200, { id: id(97), name: "Gupta", archived: true }),
      [`POST /suppliers/${id(97)}/archive`]: new Response(null, { status: 204 }),
    });
    await press("New purchase");
    await press("New supplier", dialog());
    type("Name", "Gupta");
    await press("Save supplier", dialog());
    await press("Use Gupta", dialog());
    expect(text()).toContain("Gupta is put away, so nothing can be bought from them.");
    await press("Take back", dialog());
    expect(sent.find((s) => s.path.endsWith("/archive"))!.body).toEqual({ archived: false });
    expect((field(dialog(), "Supplier") as unknown as HTMLSelectElement).value).toBe(id(97));
  });

  it("asks no opening stock for a new product", async () => {
    await show({ "GET /product-details/labels": json(200, { items: [] }) });
    await press("New purchase");
    await press("New product", dialog());
    expect(text()).toContain("Add product");
    expect(text()).not.toContain("Opening stock");
  });

  it("opens one of its payments", async () => {
    const paid = { id: id(95), number: "MN/SP/0001", paidOn: today, amount: "500.00", branchName: "Main", opens: true, undone: false };
    await show({
      "GET /purchases/:id": json(200, detail({ payments: [paid] })),
      "GET /supplier-payments/:id": json(200, {
        ...paid, supplierId: SUPPLIER, supplierName: "Sharma Traders", branchId: B1, note: "", actorName: "Asha", at: `${today}T10:00:00Z`, parts: [], bills: [], undone: null,
      }),
    });
    await click([...document.querySelectorAll("button")].find((b) => b.textContent!.includes("Sharma Traders"))!);
    await click([...document.querySelectorAll("button")].find((b) => b.textContent!.includes("MN/SP/0001"))!);
    expect(sent.some((s) => s.path === `/supplier-payments/${id(95)}`)).toBe(true);
    expect(button(dialog(), "Undo payment")).toBeTruthy();
  });
});

describe("returning goods", () => {
  const here = { now: `${today}T10:00:00Z`, today, lastCountAt: null, accounts: [{ id: id(8), name: "HDFC", archived: false }], upiAccountId: id(8), cardAccountId: id(8) };
  const RET = id(80);
  const row = (o: object = {}) => ({ id: RET, number: "MN/SR/0001", onDate: today, branchName: "Main", settle: "less" as const, value: "500.00", undone: false, undoneReason: "", undoes: "return" as "return" | "wontCome" | undefined, lines: [{ lineNo: 1, qty: "4", inPieces: false, arrived: "0", givenUp: "0", value: "504.00" }], ...o });
  const after = (o: object = {}) => detail({ lines: [line({ onHand: "6", gone: "4" })], returns: [row(o)] });
  const open = () => click(document.getElementById(`purchase-${BUY}`)!);
  const answer = (purchase: PurchaseDetail, status = 200) => json(status, { return: { id: RET, number: "MN/SR/0001" }, purchase });
  const sentTo = (end: string) => sent.filter((s) => s.method === "POST" && s.path.endsWith(end));
  const slipRoutes = {
    "GET /supplier-returns/:id": json(200, {
      ...row({ value: "504.00" }), purchaseId: BUY, purchaseNumber: "MN/P2627/0001", billNo: "1187", supplierId: SUPPLIER, supplierName: "Sharma Traders", branchId: B1,
      reason: "Damaged", note: "", actorName: "Asha", at: `${today}T10:00:00Z`, undoneReason: "", valueOff: "4.00", less: "500.00",
      lines: [{ lineNo: 1, qty: "4", inPieces: false, arrived: "0", givenUp: "0", variantId: V.black6, name: NAME, unitName: "pair", toCome: "0", value: "504.00" }],
    }),
  };
  const radio = (label: string) => click([...dialog().querySelectorAll("label")].find((l) => l.textContent === label)!.querySelector("input")!);
  const inDialog = (label: string, value: string) => act(() => typeInto(dialog().querySelector<HTMLInputElement>(`[aria-label="${label}"]`)!, value));

  it("sends the lines, what is taken off and how it is settled, then shows the slip with or without prices", async () => {
    await show({ ...slipRoutes, [`POST /purchases/${BUY}/returns`]: answer(after(), 201) });
    await open();
    await press("Return goods");
    inDialog(`Quantity of ${NAME} to return`, "4");
    expect(text()).toContain("These goods cost ₹504");
    type("They give less (optional)", "4");
    expect(text()).toContain("They give ₹500");
    await press("Return goods", dialog());
    expect(text()).toContain("Say why.");
    type("Reason", "Damaged");
    await press("Return goods", dialog());
    expect(sentTo("/returns")[0]!.body).toMatchObject({ lines: [{ lineNo: 1, qty: "4", inPieces: false }], reason: "Damaged", settle: "less", valueOff: "4.00", note: "" });
    const slip = () => dialog().querySelector(".receipt")!.textContent!;
    for (const part of ["MN/SR/0001", "Sharma Traders", "4 pair", NAME, "Damaged", "Value₹504", "They give₹500"]) expect(slip()).toContain(part);
    await click([...dialog().querySelectorAll("label")].find((l) => l.textContent === "With prices")!.querySelector("input")!);
    expect(slip()).not.toContain("₹");
  });

  it("takes money back with how it came", async () => {
    await show({ ...slipRoutes, "GET /cashbook/here": json(200, here), [`POST /purchases/${BUY}/returns`]: answer(after({ settle: "money", value: "504.00" }), 201) });
    await open();
    await press("Return goods");
    inDialog(`Quantity of ${NAME} to return`, "4");
    type("Reason", "Damaged");
    await radio("Money back");
    await press("Return goods", dialog());
    expect(sentTo("/returns")[0]!.body!.money).toEqual({ date: today, parts: [{ way: "cash", accountId: null, amount: "504.00" }], lastCountAt: null });
  });

  it("allows only a replacement while a price is missing, and nothing without the rights", async () => {
    const missing = detail({ pricesMissing: true, lines: [line({ price: null, total: "0.00", value: null })] });
    await show({ "GET /purchases/:id": json(200, missing) });
    await open();
    await press("Return goods");
    expect(text()).toContain("only a replacement");
    expect([...dialog().querySelectorAll('input[name="return-settle"]')]).toHaveLength(1);
    view!.unmount();
    await show({}, { ...owner(), user: { ...owner().user, role: "Staff", permissions: ["suppliers.view", "items.cost", "stock.view"] } });
    await open();
    expect(() => button(document.body, "Return goods")).toThrow();
  });

  it("takes in a replacement in parts with its date, gives up the rest, and can't undo once a part came", async () => {
    const waiting = after({ settle: "replacement" });
    const part = after({ settle: "replacement", undoes: undefined, lines: [{ lineNo: 1, qty: "4", inPieces: false, arrived: "1", givenUp: "0", value: "504.00" }] });
    await show({
      "GET /purchases/:id": json(200, waiting),
      [`GET /products/${P.shoe}`]: json(200, shoeDetail({ tracksExpiry: true })),
      [`POST /supplier-returns/${RET}/arrived`]: answer(part),
      [`POST /supplier-returns/${RET}/given-up`]: answer(after({ settle: "replacement", undoes: "wontCome", lines: [{ lineNo: 1, qty: "4", inPieces: false, arrived: "1", givenUp: "3", value: "504.00" }] })),
    });
    await open();
    expect(document.body.textContent).toContain(`Still to come: 4 pair of ${NAME}`);
    expect(button(document.body, "Undo return")).toBeTruthy();
    await press("It arrived");
    inDialog(`Quantity of ${NAME} that arrived`, "1");
    act(() => typeInto(dialog().querySelector<HTMLInputElement>(`[aria-label="Expiry date of ${NAME}"]`)!, "2030-01-31"));
    await press("Add to stock", dialog());
    expect(sentTo("/arrived")[0]!.body).toMatchObject({ lines: [{ lineNo: 1, qty: "1", inPieces: false, expiryDate: "2030-01-31" }] });
    expect(document.body.textContent).toContain(`Still to come: 3 pair of ${NAME}`);
    expect(() => button(document.body, "Undo return")).toThrow();
    await press("It won't come");
    expect(text()).toContain("₹378");
    await press("Settle it", dialog());
    expect(sentTo("/given-up")[0]!.body).toMatchObject({ settle: "less", valueOff: "0.00" });
    expect(() => button(document.body, "It arrived")).toThrow();
    expect(() => button(document.body, "Undo return")).toThrow();
    await press("Undo “It won't come”");
    expect(dialog().textContent).toContain("is waited for again");
  });

  it("undoes a return with a reason", async () => {
    await show({ "GET /purchases/:id": json(200, after()), [`POST /supplier-returns/${RET}/undo`]: json(200, { return: { id: RET }, purchase: after({ undone: true, undoes: undefined }), belowZero: true }) });
    await open();
    await press("Undo return");
    type("Reason", "Wrong goods");
    await press("Undo return", dialog());
    expect(sentTo("/undo")[0]!.body).toMatchObject({ reason: "Wrong goods" });
    expect(document.body.textContent).toContain("Undone");
    expect(document.body.textContent).toContain(BELOW_ZERO);
  });
});

describe("fixes after the review", () => {
  const open = () => click(document.getElementById(`purchase-${BUY}`)!);
  const without = (permission: string) => ({ ...owner(), user: { ...owner().user, role: "Staff" as const, permissions: ROLE_PRESETS.Manager.filter((p) => p !== permission) } });
  const nails = { ...product, name: "Nails", variants: [{ ...product.variants[0]!, optionValues: [] }], optionNames: [] };
  const RET = id(80);
  const waiting = (lines: { lineNo: number; qty: string }[]) =>
    detail({
      lines: lines.map((l) => line({ lineNo: l.lineNo, name: `Item ${l.lineNo}`, qty: l.qty })),
      returns: [{ id: RET, number: "MN/SR/0001", onDate: today, branchName: "Main", settle: "replacement", value: "1.00", undone: false, undoneReason: "", lines: lines.map((l) => ({ ...l, inPieces: false, arrived: "0", givenUp: "0" })) }],
    });

  it("fills in exactly what is still to come", async () => {
    const qtys = ["10", "20", "100", "1.5", "0.333"];
    await show({ "GET /purchases/:id": json(200, waiting(qtys.map((qty, i) => ({ lineNo: i + 1, qty })))) });
    await open();
    await press("It arrived");
    expect(qtys.map((_, i) => named(`Quantity of Item ${i + 1} that arrived`).value)).toEqual(qtys);
  });

  it("does not take goods in before it knows which of them have dates", async () => {
    let answer!: (r: Response) => void;
    await show({ "GET /purchases/:id": json(200, waiting([{ lineNo: 1, qty: "4" }])), [`GET /products/${P.shoe}`]: () => new Promise<Response>((done) => (answer = done)) });
    await open();
    await press("It arrived");
    await press("Add to stock", dialog());
    expect(text()).toContain("Still loading. Press Add to stock again.");
    expect(sent.filter((s) => s.path.endsWith("/arrived"))).toHaveLength(0);
    answer(json(200, shoeDetail({ tracksExpiry: true })).clone());
    await settle();
    expect(named("Expiry date of Item 1")).toBeTruthy();
  });

  it("puts a new product on one line although its photo failed and it was saved again", async () => {
    let tries = 0;
    await show({
      "GET /product-details/labels": json(200, { items: [] }),
      "POST /products": json(201, { id: P.shoe }),
      "PUT /products/:id": json(200, {}),
      "PUT /products/:id/photo": () => (tries++ === 0 ? apiError(400, "PHOTO_INVALID", "Please use a smaller picture.") : new Response(null, { status: 204 })),
      "GET /products/:id": json(200, nails),
    });
    await press("New purchase");
    await press("New product", dialog());
    type("Name", "Nails");
    type("Selling price (including GST)", "10");
    const gst = field(dialog(), "GST") as unknown as HTMLSelectElement;
    pick(gst, [...gst.options].find((o) => o.text === "5%")!.value);
    const input = dialog().querySelector<HTMLInputElement>("#product-photo")!;
    Object.defineProperty(input, "files", { value: [new File(["x"], "n.webp", { type: "image/webp" })], configurable: true });
    await act(async () => void input.dispatchEvent(new Event("change", { bubbles: true })));
    await settle();
    await press("Add product", dialog());
    await press("Save changes", dialog());
    expect(tries).toBe(2);
    expect(document.querySelectorAll('[aria-label="Quantity of Nails"]')).toHaveLength(1);
    expect(named("Quantity of Nails").value).toBe("1");
  });

  it("does not save while a scanned product is still on its way", async () => {
    let answer!: (r: Response) => void;
    await newPurchase({ [`GET /products/${P.shoe}`]: () => new Promise<Response>((done) => (answer = done)) });
    await press("Save purchase");
    expect(text()).toContain("Still adding a product. Press Save again.");
    expect(posts()).toHaveLength(0);
    answer(Response.json(product));
    await settle();
    await press("Save purchase");
    expect(posts()).toHaveLength(1);
  });

  it("says under Paid now what goes to other bills", async () => {
    await newPurchase({
      "GET /cashbook/here": json(200, { now: `${today}T10:00:00Z`, today, lastCountAt: null, accounts: [], upiAccountId: null, cardAccountId: null }),
      "GET /suppliers/:id": json(200, { money: { advance: "0.00", bills: [{ purchaseId: id(70), billDate: "2026-12-01", amount: "42000.00", left: "42000.00" }] } }),
    });
    fill(`Price of ${NAME}`, "120");
    type("Paid now (optional)", "500");
    await settle();
    expect(text()).toContain("₹374 goes to other bills.");
    expect(text()).not.toContain("paid ahead");
  });

  it("says nothing under Paid now to one who does not see the supplier's bills", async () => {
    await newPurchase({ "GET /cashbook/here": json(200, { today, lastCountAt: null, accounts: [] }) }, { ...owner(), user: { ...owner().user, role: "Staff", permissions: ["suppliers.view", "purchases.create", "purchases.pay", "items.cost", "stock.view"] } });
    fill(`Price of ${NAME}`, "120");
    type("Paid now (optional)", "500");
    await settle();
    expect(text()).not.toMatch(/Left to pay|paid ahead|other bills/);
    expect(sent.some((s) => s.path === `/suppliers/${SUPPLIER}`)).toBe(false);
  });

  it("says after Stock in what was saved, and shows the warning", async () => {
    const onClose = vi.fn();
    await show({ "POST /purchases": json(201, { ...detail(), belowZero: true }) }, owner(), <StockInModal onClose={onClose} onDone={() => {}} />);
    await press("Record a purchase");
    pick(field(dialog(), "Supplier") as unknown as HTMLSelectElement, SUPPLIER);
    await settle();
    type("Bill number", "1187");
    (document.activeElement as HTMLElement).blur();
    await scanIn();
    await press("Save purchase");
    expect(document.body.textContent).toContain("MN/P2627/0001");
    expect(dialog().querySelector('[role="alert"]')!.textContent).toBe(BELOW_ZERO);
    expect(onClose).not.toHaveBeenCalled();
  });

  it("offers to return goods that came as a replacement", async () => {
    await show({ "GET /purchases/:id": json(200, detail({ lines: [line({ onHand: "0", gone: "10", replacementOnHand: "2" })] })) });
    await open();
    await press("Return goods");
    expect(text()).toContain("On hand: 2 pair");
  });

  it("offers Change on a priced purchase only to who sees prices", async () => {
    await show({}, without("items.cost"));
    await open();
    expect(() => button(document.body, "Change")).toThrow();
    expect(document.body.textContent).toContain("only someone who sees prices can change it");
    view!.unmount();
    await show({ "GET /purchases/:id": json(200, detail({ pricesMissing: true, somePriced: false })) }, without("items.cost"));
    await open();
    expect(button(document.body, "Change")).toBeTruthy();
    view!.unmount();
    // A price is missing but another is entered: the save would be refused.
    await show({ "GET /purchases/:id": json(200, detail({ pricesMissing: true })) }, without("items.cost"));
    await open();
    expect(() => button(document.body, "Change")).toThrow();
  });

  it("words the history", async () => {
    const what = [
      { line: 1, name: NAME, field: "inPieces", old: false, new: true },
      { line: 2, name: "Nails", field: "line", old: null, new: "Nails" },
      { line: 3, name: "Glue", field: "line", old: "Glue", new: null },
      { field: "billState", old: "later", new: "has" },
      { field: "pricesWithGst", old: false, new: true },
      { field: "billDate", old: "2026-12-01", new: "2026-12-02" },
      { field: "cancelled", old: null, new: "Wrong" },
    ];
    await show({ "GET /purchases/:id": json(200, detail({ history: [{ at: `${today}T10:00:00Z`, actorName: "Asha", what }] })) });
    await open();
    const t = document.body.textContent!;
    for (const part of [`${NAME} · Counted in pieces: no → yes`, "Added: Nails", "Removed: Glue", "Bill: comes later → has a number", "Prices include GST: no → yes", "Bill date: 1 Dec 2026 → 2 Dec 2026", "Cancelled: Wrong"]) expect(t).toContain(part);
    expect(t).not.toMatch(/Line \d|inPieces|nothing → Wrong|true|2026-12-0/);
  });

  it("brings their total back when a changed figure is changed back", async () => {
    await show({ "GET /purchases/:id": json(200, detail({ amounts: { ...detail().amounts!, typedTotal: "1260.00" } })) });
    await open();
    await press("Change");
    fill(`Quantity of ${NAME}`, "9");
    fill(`Quantity of ${NAME}`, "10");
    expect(field(dialog(), "Their bill says").value).toBe("1260.00");
  });

  it("does not turn Prices include GST over once a price is typed", async () => {
    await show({ "GET /purchases/form": json(200, { pricesWithGst: true, products: [] }) });
    await press("New purchase");
    await scanIn();
    fill(`Price of ${NAME}`, "120");
    pick(field(dialog(), "Supplier") as unknown as HTMLSelectElement, SUPPLIER);
    await settle();
    expect(([...dialog().querySelectorAll("label")].find((l) => l.textContent === "Prices include GST")!.querySelector("input")!).checked).toBe(false);
  });

  it("can filter by a put away supplier, and reads the list again after a change", async () => {
    await show({
      "GET /suppliers": (_init: RequestInit, url: URL) =>
        json(200, { total: 1, items: [url.searchParams.get("archived") === "true" ? { id: id(92), name: "Old Stores", contact: "", phone: "", archived: true } : { id: SUPPLIER, name: "Sharma Traders", contact: "", phone: "", archived: false }] }).clone(),
    });
    expect([...document.querySelector("#purchases-supplierId")!.querySelectorAll("option")].map((o) => o.textContent)).toEqual(["All suppliers", "Old Stores", "Sharma Traders"]);
  });
});

describe("last fixes", () => {
  const open = () => click(document.getElementById(`purchase-${BUY}`)!);

  it("says what is owed to a supplier added from the form", async () => {
    await show({ "POST /suppliers": json(201, { id: id(96) }), "GET /suppliers/:id": json(200, { id: id(96), archived: false, money: { balance: "750.00", overdue: "0.00", advance: "0.00", final: true, bills: [] } }) });
    await press("New purchase");
    await press("New supplier", dialog());
    type("Name", "Gupta and Sons");
    await press("Save supplier", dialog());
    expect(text()).toContain("You owe them ₹750");
  });

  it("puts the focus on a passed expiry date, not on the quantity", async () => {
    await newPurchase({ [`GET /products/${P.shoe}`]: json(200, shoeDetail({ tracksExpiry: true })) });
    const date = named(`Expiry date of ${NAME}`);
    act(() => typeInto(date, "2020-01-01"));
    await press("Save purchase", dialog());
    expect(document.activeElement).toBe(date);
    expect(date.getAttribute("aria-invalid")).toBe("true");
    expect(named(`Quantity of ${NAME}`).getAttribute("aria-invalid")).toBeNull();
  });

  it("speaks of cost for goods made here", async () => {
    await show({ "GET /purchases/:id": json(200, detail({ kind: "made", pricesMissing: true, lines: [line({ price: null })] })) });
    await open();
    expect(document.body.textContent).toContain("cost missing");
    expect(document.body.textContent).toContain("Costs missing");
    expect(document.body.textContent).not.toContain("price missing");
    await press("Cancel purchase");
    expect(text()).toContain("Its stock goes.");
  });

  it("goes back to what was said after a cancel", async () => {
    await show({ [`POST /purchases/${BUY}/cancel`]: json(200, { purchase: detail({ cancelled: true }), updatedSales: none, waitingAgain: none }) });
    await open();
    await press("Cancel purchase");
    type("Reason", "Wrong");
    await press("Cancel purchase", dialog());
    expect(document.activeElement!.textContent).toBe("Cancelled.");
  });

  it("goes back to the purchase when the button of an undone payment is gone", async () => {
    const paid = { id: id(95), number: "MN/SP/0001", paidOn: today, amount: "500.00", branchName: "Main", opens: true, undone: false };
    const full = { ...paid, supplierId: SUPPLIER, supplierName: "Sharma Traders", branchId: B1, note: "", actorName: "Asha", at: `${today}T10:00:00Z`, parts: [], bills: [], undone: null };
    let undone = false;
    await show({
      "GET /purchases/:id": () => json(200, detail({ cancelled: true, payments: [{ ...paid, undone }] })),
      "GET /supplier-payments/:id": json(200, full),
      [`POST /supplier-payments/${id(95)}/undo`]: () => ((undone = true), json(200, { ...full, undone: { by: "Asha", at: full.at, reason: "Never paid" } })),
    });
    await open();
    await press("Undo MN/SP/0001");
    await press("Undo payment", dialog());
    type("Reason", "Never paid");
    await press("Undo payment", dialog());
    await click(dialog().querySelector<HTMLButtonElement>('[aria-label="Close"]')!);
    expect(document.activeElement!.textContent).toContain("Sharma Traders");
  });

  const returned = (o: object = {}) => ({
    id: id(80), number: "MN/SR/0001", onDate: today, branchName: "Main", settle: "less" as const, value: "90.00", less: "80.00", undoneReason: "", undone: false, undoes: "return" as const,
    lines: [{ lineNo: 1, qty: "4", inPieces: false, arrived: "0", givenUp: "0", value: "90.00" }], ...o,
  });

  it("shows on a return what was really given, and why one was undone", async () => {
    await show({ "GET /purchases/:id": json(200, detail({ returns: [returned(), returned({ id: id(81), number: "MN/SR/0002", undone: true, undoes: undefined, undoneReason: "Wrong goods" })] })) });
    await open();
    expect(document.body.textContent).toContain("They give ₹80");
    expect(document.body.textContent).toContain("Undone: Wrong goods");
    expect(document.body.textContent!.split("They give")).toHaveLength(2);
  });

  it("says to undo the return before a cancel", async () => {
    await show({ "GET /purchases/:id": json(200, detail({ lines: [line({ gone: "4", onHand: "6" })], returns: [returned()] })) });
    await open();
    expect(document.body.textContent).toContain("It can't be cancelled before the return is undone.");
    expect(() => button(document.body, "Cancel purchase")).toThrow();
  });

  it("offers the purchase form only with suppliers.view as well", async () => {
    const only = makeMe({ role: "Staff", permissions: ["stock.in", "stock.view", "purchases.create"] });
    await show({}, only, <StockInModal onClose={() => {}} onDone={() => {}} />);
    expect(document.body.textContent).not.toContain("Record a purchase");
    view!.unmount();
    await show({}, only);
    expect(() => button(document.body, "New purchase")).toThrow();
    expect(() => button(document.body, "Made here")).toThrow();
  });
});

describe("a purchase with what is for own use", () => {
  const bag = () => ({ ...shoeRow(), id: id(92), name: "Carry bag", ownUse: true });
  const products = (_i: RequestInit | undefined, url: URL) => json(200, url.searchParams.get("use") === "own" ? { total: 1, items: [bag()] } : { total: 0, items: [] });

  it("searches goods for sale and own use, and marks own use", async () => {
    await show({ "GET /products": products });
    await press("New purchase");
    type("Product or barcode", "bag");
    await act(async () => void field(dialog(), "Product or barcode")!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
    await settle();
    expect(sent.filter((s) => s.path.startsWith("/products?")).map((s) => s.path.includes("use=own"))).toEqual([false, true]);
    expect(text()).toContain("For own use");
  });
});

describe("a purchase of assets", () => {
  const ASSET = id(95);
  const bought = (o: Partial<PurchaseDetail> = {}) =>
    detail({
      kind: "assets", lines: [], billNo: "55",
      assetLines: [{ lineNo: 1, name: "Fridge", howMany: 1, gstRate: "18.00", assets: [{ id: ASSET, no: 8 }], price: "36000.00", net: "30508.47", gst: "5491.53", total: "36000.00" }],
      amounts: { discount: "0.00", charges: "0.00", typedTotal: null, net: "30508.47", gst: "5491.53", sum: "36000.00", rounding: "0.00", total: "36000.00", final: true },
      ...o,
    });
  const routes = (p: PurchaseDetail) => ({ "POST /purchases/search": json(200, { rows: [row({ kind: "assets", total: "36000.00" })], more: false, total: "36000.00" }), "GET /purchases/:id": json(200, p) });
  const openRow = () => click(document.getElementById(`purchase-${BUY}`)!);
  const links = () => [...dialog().querySelectorAll("a")].map((a) => [a.textContent, a.getAttribute("href")]);

  it("has its mark in the list, and its view opens it in Assets instead of the goods form", async () => {
    await show(routes(bought()));
    expect(document.getElementById(`purchase-${BUY}`)!.textContent).toContain("Assets");
    await openRow();
    expect(dialog().textContent).toContain("Assets bought");
    expect(dialog().textContent).toContain("Fridge");
    expect(dialog().textContent).toContain("Assets₹30,508.47");
    expect(links()).toEqual([["Open in Assets", "/assets?search=A-0008"]]);
    for (const name of ["Change", "Cancel purchase", "Return goods"]) expect([...dialog().querySelectorAll("button")].some((b) => b.textContent!.trim() === name)).toBe(false);
  });

  it("links each of several by its number", async () => {
    const line = bought().assetLines![0]!;
    await show(routes(bought({ assetLines: [{ ...line, howMany: 2, assets: [{ id: ASSET, no: 8 }, { id: id(96), no: 9 }] }] })));
    await openRow();
    expect(links()).toEqual([["Open A-0008 in Assets", "/assets?search=A-0008"], ["Open A-0009 in Assets", "/assets?search=A-0009"]]);
  });

  it("says how to change or cancel it only to who can", async () => {
    const hint = "To change or cancel this purchase, open one of its assets.";
    const me = owner();
    const viewer = { ...me, user: { ...me.user, role: "Staff" as const, permissions: ["suppliers.view" as const, "assets.view" as const] } };
    const recorder = { ...viewer, user: { ...viewer.user, permissions: [...viewer.user.permissions, "purchases.create" as const] } };
    for (const [who, said] of [[viewer, false], [recorder, true], [{ ...recorder, branches: [{ id: B2, name: "Annex", code: "AN", isOpen: true }] }, false], [{ ...recorder, branches: [{ id: B1, name: "Main", code: "MN", isOpen: false }] }, false]] as [ReturnType<typeof owner>, boolean][]) {
      await show(routes(bought()), who);
      await openRow();
      expect(links()).toEqual([["Open in Assets", "/assets?search=A-0008"]]);
      expect(dialog().textContent!.includes(hint)).toBe(said);
      view!.unmount();
    }
  });

  it("names no asset to who may not see them", async () => {
    await show(routes(bought({ assetLines: [{ lineNo: 1, name: "Assets", howMany: 1, gstRate: "18.00", assets: [] }] })), storekeeper());
    await openRow();
    expect(links()).toEqual([]);
    expect(dialog().textContent).not.toContain("Change or cancel");
  });
});
