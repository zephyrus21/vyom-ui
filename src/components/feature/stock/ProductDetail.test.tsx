// @vitest-environment jsdom
import { act, useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { apiError, branchRow, button, errorFor, field, json, makeMe, typeInto } from "@/test/dom.tsx";
import { staff } from "@/test/products.tsx";
import { B1, P, V, choice, down, held, renderStock, screwDetail, server, settle, shoeDetail, stockRoutes } from "@/test/stock.tsx";
import { ProductDetail } from "./ProductDetail.tsx";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }), usePathname: () => "/stock" }));

let unmount: (() => void) | undefined;
afterEach(() => {
  unmount?.();
  unmount = undefined;
  vi.unstubAllGlobals();
});

const B = { one: "00000000-0000-4000-8000-000000000501", two: "00000000-0000-4000-8000-000000000502" };
const BATCHES = {
  items: [
    { id: B.one, variantId: V.black6, packs: "4", loose: "0", expiryDate: "2027-04-01", version: 3 },
    { id: B.two, variantId: V.black6, packs: "0", loose: "0", expiryDate: null, version: 1 },
  ],
};
const MOVE = (id: string, type: string, extra: Record<string, unknown> = {}) => ({
  id,
  variantLabel: "Running shoe (6, Black)",
  type,
  qty: "2",
  inPieces: false,
  reason: null,
  isLoss: false,
  source: "",
  notes: "",
  actorName: "Owner Person",
  billNumber: null,
  createdAt: "2026-12-24T18:30:00.000Z",
  ...extra,
});

function open(me: ReturnType<typeof makeMe>, routes: Record<string, Parameters<typeof server>[0][string]>, product = shoeDetail()) {
  const s = server({ ...stockRoutes({}, product), ...routes });
  vi.stubGlobal("fetch", s.fetchMock);
  const onClose = vi.fn();
  const onDone = vi.fn();
  const m = renderStock(<ProductDetail productId={P.shoe} onClose={onClose} onDone={onDone} />, me);
  unmount = m.unmount;
  return { c: m.container, sent: s.sent, onClose, onDone };
}

describe("Product details: stock", () => {
  it("lists the stock of each variant and the other branches", async () => {
    const product = shoeDetail({
      otherBranches: [{ branchName: "Annex", variantId: V.black6, packs: "9", loose: "0" }],
    });
    const { c } = open(makeMe(), { [`GET /products/${P.shoe}/batches`]: json(200, BATCHES), [`GET /products/${P.shoe}/history`]: json(200, { items: [], next: null }) }, product);
    await settle();
    expect(c.textContent).toContain("6 / Black");
    expect(c.textContent).toContain("4 pair");
    expect(c.textContent).toContain("Other branches");
    expect(c.textContent).toContain("Annex");
    expect(c.textContent).toContain("9 pair");
  });

  it("shows cost only when the server sent it", async () => {
    const withCost = shoeDetail({ variants: shoeDetail().variants.map((v) => ({ ...v, costPrice: "1200.00" })) });
    const a = open(makeMe(), { [`GET /products/${P.shoe}/batches`]: json(200, BATCHES), [`GET /products/${P.shoe}/history`]: json(200, { items: [], next: null }) }, withCost);
    await settle();
    expect(a.c.textContent).toContain("Cost");
    unmount?.();
    const b = open(makeMe(), { [`GET /products/${P.shoe}/batches`]: json(200, BATCHES), [`GET /products/${P.shoe}/history`]: json(200, { items: [], next: null }) }, shoeDetail());
    await settle();
    expect(b.c.textContent).not.toContain("Cost");
  });

  it("shows no history section without activity.view", async () => {
    const { c, sent } = open(staff(["stock.view"]), { [`GET /products/${P.shoe}/batches`]: json(200, BATCHES) });
    await settle();
    expect(c.textContent).not.toContain("History");
    expect(sent.some((s) => s.path.includes("/history"))).toBe(false);
  });
});

describe("Product details: history", () => {
  it("shows who, what and when in the shop's timezone, with signed quantities and loss values only when sent", async () => {
    const items = [
      MOVE("m1", "in", { createdAt: "2026-12-24T18:30:00.000Z" }),
      MOVE("m2", "out", { qty: "1", reason: "Damaged", isLoss: true, lossValue: "1999.00" }),
      MOVE("m3", "write_off", { qty: "4", isLoss: true }),
      MOVE("m4", "expiry_change", { qty: "4", notes: "2027-04-01 to 2027-05-01" }),
      MOVE("m5", "opening", {}),
    ];
    const { c } = open(makeMe(), { [`GET /products/${P.shoe}/batches`]: json(200, BATCHES), [`GET /products/${P.shoe}/history`]: json(200, { items, next: null }) });
    await settle();
    expect(c.textContent).toContain("25 Dec 2026");
    expect(c.textContent).toContain("Stock in");
    expect(c.textContent).toContain("+2");
    expect(c.textContent).toContain("−1");
    expect(c.textContent).toContain("Written off");
    expect(c.textContent).toContain("Expiry date changed");
    expect(c.textContent).toContain("Opening stock");
    expect(c.textContent).toContain("Loss value ₹1,999");
    expect(c.textContent).toContain("Owner Person");
  });

  it("names the return that brought stock back, not a bill", async () => {
    const items = [MOVE("m6", "sale_return", { billNumber: "MN/NC2627/0001" }), MOVE("m7", "sale", { billNumber: "MN/N2627/0042" })];
    const { c } = open(makeMe(), { [`GET /products/${P.shoe}/batches`]: json(200, BATCHES), [`GET /products/${P.shoe}/history`]: json(200, { items, next: null }) });
    await settle();
    expect(c.textContent).toContain("Return MN/NC2627/0001");
    expect(c.textContent).not.toContain("Bill MN/NC2627/0001");
    expect(c.textContent).toContain("Bill MN/N2627/0042");
  });

  it("hides loss values when the server did not send them", async () => {
    const items = [MOVE("m2", "out", { qty: "1", reason: "Damaged", isLoss: true })];
    const { c } = open(makeMe(), { [`GET /products/${P.shoe}/batches`]: json(200, BATCHES), [`GET /products/${P.shoe}/history`]: json(200, { items, next: null }) });
    await settle();
    expect(c.textContent).toContain("Damaged");
    expect(c.textContent).not.toContain("Loss value");
  });

  it("loads the next page with the cursor from next", async () => {
    const first = { items: [MOVE("m1", "in")], next: "00000000-0000-4000-8000-000000000001" };
    const second = { items: [MOVE("m0", "out")], next: null };
    let pages = 0;
    const { c, sent } = open(makeMe(), {
      [`GET /products/${P.shoe}/batches`]: json(200, BATCHES),
      [`GET /products/${P.shoe}/history`]: () => json(200, pages++ === 0 ? first : second),
    });
    await settle();
    act(() => button(c, "Load more").click());
    await settle();
    const calls = sent.filter((s) => s.path.includes("/history"));
    expect(calls[1].path).toContain("before=00000000-0000-4000-8000-000000000001");
    expect(c.textContent).toContain("Stock out");
  });
});

describe("Product details: batches", () => {
  it("offers Change date and Write off only with stock.expiry", async () => {
    const without = open(staff(["stock.view", "activity.view"]), { [`GET /products/${P.shoe}/batches`]: json(200, BATCHES), [`GET /products/${P.shoe}/history`]: json(200, { items: [], next: null }) });
    await settle();
    expect(without.c.textContent).not.toContain("Change date");
    expect(without.c.textContent).not.toContain("Write off");
    unmount?.();
    const withRight = open(staff(["stock.view", "stock.expiry", "activity.view"]), { [`GET /products/${P.shoe}/batches`]: json(200, BATCHES), [`GET /products/${P.shoe}/history`]: json(200, { items: [], next: null }) });
    await settle();
    expect(withRight.c.textContent).toContain("Change date");
    expect(withRight.c.textContent).toContain("Write off");
  });

  it("asks for confirmation before a write-off, with the amount and date, and says it counts as a loss", async () => {
    const { c, sent } = open(makeMe(), {
      [`GET /products/${P.shoe}/batches`]: json(200, BATCHES),
      [`GET /products/${P.shoe}/history`]: json(200, { items: [], next: null }),
      [`POST /stock/batches/${B.one}/write-off`]: new Response(null, { status: 204 }),
    });
    await settle();
    const writeOff = [...c.querySelectorAll("button")].filter((b) => b.textContent === "Write off")[0];
    act(() => writeOff.focus());
    act(() => writeOff.click());
    await settle();
    expect(c.textContent).toContain("Write off 4 pair from the batch that expires 1 Apr 2027? It counts as a loss.");
    expect(document.activeElement?.textContent).toBe("Keep it");
    expect(sent.filter((s) => s.method === "POST")).toHaveLength(0);
    act(() => button(c, "Yes, write off").click());
    await settle();
    const call = sent.find((s) => s.method === "POST" && s.path.endsWith("/write-off"));
    expect(call?.body).toEqual({ version: 3 });
  });

  it("says the stock changed and reloads the batches when the batch changed meanwhile", async () => {
    let batchCalls = 0;
    const { c } = open(makeMe(), {
      [`GET /products/${P.shoe}/batches`]: () => json(200, batchCalls++ === 0 ? BATCHES : { items: [] }),
      [`GET /products/${P.shoe}/history`]: json(200, { items: [], next: null }),
      [`PATCH /stock/batches/${B.one}`]: apiError(409, "STOCK_CHANGED", "The stock changed while you were working. Check the amounts and try again."),
    });
    await settle();
    act(() => [...c.querySelectorAll("button")].find((b) => b.textContent === "Change date")!.click());
    await settle();
    typeInto(field(c, "New expiry date"), "2027-06-01");
    act(() => button(c, "Save date").click());
    await settle();
    expect(c.textContent).toContain("The stock changed meanwhile.");
    expect(batchCalls).toBeGreaterThanOrEqual(2);
  });

  it("says the batch is gone when a date change finds it removed, and reloads the batches", async () => {
    let batchCalls = 0;
    const { c } = open(makeMe(), {
      [`GET /products/${P.shoe}/batches`]: () => json(200, batchCalls++ === 0 ? BATCHES : { items: [] }),
      [`GET /products/${P.shoe}/history`]: json(200, { items: [], next: null }),
      [`PATCH /stock/batches/${B.one}`]: apiError(404, "NOT_FOUND", "We couldn't find that. It may have been removed."),
    });
    await settle();
    act(() => [...c.querySelectorAll("button")].find((b) => b.textContent === "Change date")!.click());
    await settle();
    typeInto(field(c, "New expiry date"), "2027-06-01");
    act(() => button(c, "Save date").click());
    await settle();
    expect(c.textContent).toContain("The stock changed meanwhile.");
    expect(batchCalls).toBeGreaterThanOrEqual(2);
  });
});

const NO_HISTORY = { [`GET /products/${P.shoe}/history`]: json(200, { items: [], next: null }) };
const screwRoutes = { [`GET /products/${P.screw}/batches`]: json(200, { items: [] }), [`GET /products/${P.screw}/history`]: json(200, { items: [], next: null }) };
const FOR_SHOE = (extra: Record<string, Parameters<typeof server>[0][string]>) => ({ [`GET /products/${P.shoe}/batches`]: json(200, BATCHES), ...NO_HISTORY, ...extra });
const section = (c: ParentNode, title: string) => [...c.querySelectorAll("section")].find((s) => s.querySelector("h3")?.textContent === title)!;

describe("Product details: headings and the branch", () => {
  it("names the option names over the stock, and says In this branch when the product has none", async () => {
    const { c } = open(makeMe(), FOR_SHOE({}));
    await settle();
    expect(c.querySelector("h3")?.textContent).toBe("Stock by Size and Colour");
    unmount?.();
    open(makeMe(), { [`GET /products/${P.screw}/batches`]: json(200, { items: [] }), [`GET /products/${P.screw}/history`]: json(200, { items: [], next: null }) }, screwDetail());
    await settle();
    expect(document.querySelector("h3")?.textContent).toBe("In this branch");
  });

  it("on a closed branch, staff see no Change date and no Write off, but the Owner still does", async () => {
    const closed = [branchRow({ id: B1, name: "Main", code: "M", isOpen: false })];
    const staffMe = makeMe({ role: "Staff", permissions: ["stock.view", "stock.expiry", "activity.view"], branches: closed });
    const { c } = open(staffMe, FOR_SHOE({}));
    await settle();
    expect(c.textContent).not.toContain("Change date");
    expect(c.textContent).not.toContain("Write off");
    unmount?.();
    const { c: owner } = open(makeMe({ branches: closed }), FOR_SHOE({}));
    await settle();
    expect(owner.textContent).toContain("Change date");
  });
});

describe("Product details: history", () => {
  it("shows an expiry change as a range of dates, and the variant without the product name", async () => {
    const items = [MOVE("m4", "expiry_change", { notes: "2026-12-27 to 2027-01-23" })];
    const { c } = open(makeMe(), FOR_SHOE({ [`GET /products/${P.shoe}/history`]: json(200, { items, next: null }) }));
    await settle();
    const history = section(c, "History");
    expect(history.textContent).toContain("27 Dec 2026 → 23 Jan 2027");
    expect(history.textContent).toContain("6 / Black");
    expect(history.textContent).not.toContain("Running shoe");
  });

  it("names the bill of a sale and of its cancel in plain words, and shows nothing for a movement without one", async () => {
    const items = [MOVE("s1", "sale", { billNumber: "MN/N2627/0004" }), MOVE("s2", "sale_cancel", { billNumber: "MN/N2627/0004" }), MOVE("s3", "in")];
    const { c } = open(makeMe(), FOR_SHOE({ [`GET /products/${P.shoe}/history`]: json(200, { items, next: null }) }));
    await settle();
    const history = section(c, "History");
    expect(history.textContent.split("Bill MN/N2627/0004")).toHaveLength(3);
    expect(history.querySelector("a")).toBeNull();
  });

  it("counts a movement in pieces with the piece unit", async () => {
    const { c } = open(makeMe(), { [`GET /products/${P.screw}/batches`]: json(200, { items: [] }), [`GET /products/${P.screw}/history`]: json(200, { items: [MOVE("p1", "out", { qty: "30", inPieces: true, variantLabel: "Wood screw 1in" })], next: null }) }, screwDetail());
    await settle();
    expect(section(c, "History").textContent).toContain("−30 pcs");
  });

  it("counts each movement in the unit it was recorded with, or the present unit when it has none", async () => {
    const items = [MOVE("u1", "out", { qty: "4", unitName: "box" }), MOVE("u2", "out", { qty: "12", inPieces: true, unitName: "nos" }), MOVE("u3", "in", { qty: "5", unitName: null })];
    const { c } = open(makeMe(), FOR_SHOE({ [`GET /products/${P.shoe}/history`]: json(200, { items, next: null }) }));
    await settle();
    const history = section(c, "History").textContent;
    expect(history).toContain("−4 box");
    expect(history).toContain("−12 nos");
    expect(history).toContain("+5 pair");
  });

  it("the last Load more keeps focus in the History section, not on the page", async () => {
    let page = 0;
    const { c } = open(makeMe(), FOR_SHOE({ [`GET /products/${P.shoe}/history`]: () => json(200, page++ === 0 ? { items: [MOVE("a", "in")], next: "cursor" } : { items: [MOVE("b", "in")], next: null }) }));
    await settle();
    act(() => button(c, "Load more").click());
    await settle();
    expect(c.textContent).not.toContain("Load more");
    expect(document.activeElement?.textContent).toBe("History");
  });
});

describe("Product details: changing a batch", () => {
  it("an unchanged date sends nothing and closes the panel", async () => {
    const { c, sent } = open(makeMe(), FOR_SHOE({ [`PATCH /stock/batches/${B.one}`]: new Response(null, { status: 204 }) }));
    await settle();
    [...c.querySelectorAll("button")].filter((b) => b.textContent === "Change date")[0]!.click();
    await settle();
    act(() => button(c, "Save date").click());
    await settle();
    expect(sent.filter((s) => s.method === "PATCH")).toHaveLength(0);
    expect(c.textContent).not.toContain("Save date");
  });

  it("a refused date shows its message beside the date", async () => {
    const { c } = open(makeMe(), FOR_SHOE({ [`PATCH /stock/batches/${B.one}`]: apiError(400, "VALIDATION", "Pick a date that is later than today.") }));
    await settle();
    [...c.querySelectorAll("button")].filter((b) => b.textContent === "Change date")[0]!.click();
    await settle();
    typeInto(field(c, "New expiry date"), "2027-05-01");
    act(() => button(c, "Save date").click());
    await settle();
    expect(errorFor(field(c, "New expiry date"))).toBe("Pick a date that is later than today.");
  });

  it("a batch that moved meanwhile reloads the stock and the history behind the dialog", async () => {
    let history = 0;
    const { c, onDone } = open(makeMe(), FOR_SHOE({ [`PATCH /stock/batches/${B.one}`]: apiError(409, "STOCK_CHANGED", "x"), [`GET /products/${P.shoe}/history`]: () => { history++; return json(200, { items: [], next: null }); } }));
    await settle();
    const before = history;
    [...c.querySelectorAll("button")].filter((b) => b.textContent === "Change date")[0]!.click();
    await settle();
    typeInto(field(c, "New expiry date"), "2027-05-01");
    act(() => button(c, "Save date").click());
    await settle();
    expect(c.textContent).toContain("The stock changed meanwhile. The batches have been reloaded.");
    expect(onDone).toHaveBeenCalled();
    expect(history).toBeGreaterThan(before);
  });

  it("after a lost answer, says the change may have been saved, and reloads the batches", async () => {
    let batches = 0;
    const { c, onDone } = open(makeMe(), FOR_SHOE({ [`PATCH /stock/batches/${B.one}`]: () => down(), [`GET /products/${P.shoe}/batches`]: () => { batches++; return json(200, BATCHES); } }));
    await settle();
    const reads = batches;
    [...c.querySelectorAll("button")].filter((b) => b.textContent === "Change date")[0]!.click();
    await settle();
    typeInto(field(c, "New expiry date"), "2027-05-01");
    act(() => button(c, "Save date").click());
    await settle();
    expect(c.textContent).toContain("The connection dropped, so this may have been saved. The batches have been reloaded.");
    expect(batches).toBeGreaterThan(reads);
    expect(onDone).toHaveBeenCalled();
  });

  it("after Save date, focus stays in the Batches section", async () => {
    const { c } = open(makeMe(), FOR_SHOE({ [`PATCH /stock/batches/${B.one}`]: new Response(null, { status: 204 }) }));
    await settle();
    [...c.querySelectorAll("button")].filter((b) => b.textContent === "Change date")[0]!.click();
    await settle();
    typeInto(field(c, "New expiry date"), "2027-05-01");
    act(() => button(c, "Save date").click());
    await settle();
    expect(document.activeElement?.textContent).toBe("Batches");
  });

  it("a write-off refreshes the screen behind the dialog", async () => {
    const { c, onDone } = open(makeMe(), FOR_SHOE({ [`POST /stock/batches/${B.one}/write-off`]: new Response(null, { status: 204 }) }));
    await settle();
    [...c.querySelectorAll("button")].filter((b) => b.textContent === "Write off")[0]!.click();
    await settle();
    act(() => button(c, "Yes, write off").click());
    await settle();
    expect(onDone).toHaveBeenCalled();
  });
});


describe("Product details: focus and dates", () => {
  const dated = (extra: Parameters<typeof server>[0] = {}) => open(makeMe(), FOR_SHOE({ [`PATCH /stock/batches/${B.one}`]: new Response(null, { status: 204 }), ...extra }));
  const first = (c: ParentNode, name: string) => [...c.querySelectorAll("button")].find((b) => b.textContent === name)!;

  it.each([
    ["Change date", "Save date"],
    ["Change date", "Cancel"],
    ["Write off", "Keep it"],
  ])("after %s then %s the focus is on the button that opened it", async (opener, closer) => {
    const { c, sent } = dated();
    await settle();
    act(() => first(c, opener).click());
    await settle();
    act(() => button(c, closer).focus());
    act(() => button(c, closer).click());
    expect(document.activeElement).toBe(first(c, opener));
    expect(sent.filter((s) => s.method !== "GET")).toHaveLength(0);
  });

  it("opening Change date again clears the old date problem", async () => {
    const { c } = dated({ [`PATCH /stock/batches/${B.one}`]: apiError(400, "VALIDATION", "Pick another date.") });
    await settle();
    act(() => first(c, "Change date").click());
    typeInto(field(c, "New expiry date"), "2027-05-01");
    act(() => button(c, "Save date").click());
    await settle();
    expect(c.textContent).toContain("Pick another date.");
    act(() => button(c, "Cancel").click());
    act(() => first(c, "Change date").click());
    expect(c.textContent).not.toContain("Pick another date.");
  });

  it("a date changed to no date sends null", async () => {
    const { c, sent } = dated();
    await settle();
    act(() => first(c, "Change date").click());
    act(() => choice(c, "No expiry date").click());
    act(() => button(c, "Save date").click());
    await settle();
    expect(sent.find((s) => s.method === "PATCH")?.body).toEqual({ version: 3, expiryDate: null });
  });

  it("two presses of Yes, write off send one request", async () => {
    const wait = held();
    const { c, sent } = dated({ [`POST /stock/batches/${B.one}/write-off`]: () => wait.answer });
    await settle();
    act(() => first(c, "Write off").click());
    act(() => {
      button(c, "Yes, write off").click();
      button(c, "Yes, write off").click();
    });
    act(() => button(c, "Yes, write off").click());
    expect(sent.filter((s) => s.method === "POST")).toHaveLength(1);
    await wait.release(new Response(null, { status: 204 }));
  });

  it("history says No date in words on either side of a change", async () => {
    const items = [MOVE("a", "expiry_change", { notes: "no date to 2027-05-05" }), MOVE("b", "expiry_change", { notes: "2026-12-27 to no date" })];
    const { c } = open(makeMe(), FOR_SHOE({ [`GET /products/${P.shoe}/history`]: json(200, { items, next: null }) }));
    await settle();
    expect(c.textContent).toContain("No date → 5 May 2027");
    expect(c.textContent).toContain("27 Dec 2026 → no date");
  });
});

describe("Product details: reading again", () => {
  function Again() {
    const [n, setN] = useState(0);
    return (
      <>
        <button type="button" onClick={() => setN(n + 1)}>
          again
        </button>
        <ProductDetail productId={P.shoe} reloadKey={n} onClose={() => {}} onDone={() => {}} />
      </>
    );
  }
  const show = (read: () => Response | Promise<Response>) => {
    vi.stubGlobal("fetch", server({ ...stockRoutes(), [`GET /products/${P.shoe}`]: read, "GET /products/:id": read, [`GET /products/${P.shoe}/batches`]: () => json(200, BATCHES), [`GET /products/${P.shoe}/history`]: () => json(200, { items: [], next: null }) }).fetchMock);
    const m = renderStock(<Again />, makeMe());
    unmount = m.unmount;
    return m.container;
  };

  it("clears the error once a later read succeeds", async () => {
    let reads = 0;
    const c = show(() => (reads++ === 0 ? apiError(500, "INTERNAL", "Something went wrong.") : json(200, shoeDetail())));
    await settle();
    expect(c.textContent).toContain("Something went wrong.");
    act(() => button(c, "again").click());
    await settle();
    expect(c.textContent).not.toContain("Something went wrong.");
  });

  it("never shows an older answer over a newer one", async () => {
    const first = held();
    let reads = 0;
    const c = show(() => (reads++ === 0 ? first.answer : json(200, shoeDetail({ name: "New name" }))));
    await settle();
    act(() => button(c, "again").click());
    await settle();
    await first.release(json(200, shoeDetail({ name: "Old name" })));
    await settle();
    expect(c.querySelector("h2")?.textContent).toBe("New name");
  });
});

describe("Product details: deliveries", () => {
  const D = (n: number, extra: object = {}) => ({
    id: `00000000-0000-4000-8000-0000000006${String(n).padStart(2, "0")}`, day: "2026-12-12", kind: "purchase", variantId: V.black6, name: "Running shoe (6, Black)",
    supplierName: "Sharma Traders", purchaseId: B.one, number: "MN/P2627/0001", qty: "10", left: "7", unitName: "pair", pieceName: null, packSize: null,
    expiryDates: ["2027-04-01"], cost: "126.00", ...extra,
  });
  const routes = (items: object[], more = false) => ({
    [`GET /products/${P.shoe}/batches`]: json(200, BATCHES),
    [`GET /products/${P.shoe}/history`]: json(200, { items: [], next: null }),
    [`GET /products/${P.shoe}/deliveries`]: json(200, { items, more }),
  });
  const list = (c: HTMLElement) => c.querySelector('[aria-labelledby="deliveries-title"]')!.textContent!;

  it("lists day, supplier or kind, quantity, what is left, cost and expiry, and more on request", async () => {
    const items = [D(1), D(2, { kind: "made", supplierName: "", purchaseId: null, cost: null, expiryDates: [] }), D(3, { kind: "in", supplierName: "", purchaseId: null, cost: undefined })];
    const { c, sent } = open(makeMe(), {
      ...routes(items, true),
      [`GET /products/${P.shoe}/deliveries`]: (_init: RequestInit, url: URL) => Response.json(url.search ? { items: [D(4, { kind: "opening", supplierName: "", purchaseId: null })], more: false } : { items, more: true }),
    });
    await settle();
    for (const part of ["12 Dec 2026", "Sharma Traders", "7 pair left of 10 pair", "Cost ₹126 per pair", "Expires 1 Apr 2027", "Made here", "Cost not known yet", "Stock in"]) expect(list(c)).toContain(part);
    await act(async () => button(c, "Show more").click());
    await settle();
    expect(sent.at(-1)!.path).toBe(`/products/${P.shoe}/deliveries?before=${items[2]!.id}`);
    expect(list(c)).toContain("Opening stock");
  });

  it("opens a row's purchase only for who may see purchases, and shows a cost only when sent", async () => {
    const a = open(makeMe(), routes([D(1)]));
    await settle();
    expect(button(a.c, "12 Dec 2026 · Sharma Traders")).toBeTruthy();
    unmount?.();
    const b = open(staff(["stock.view"]), routes([D(1, { cost: undefined, supplierName: undefined })]));
    await settle();
    expect(list(b.c)).toContain("12 Dec 2026 · Purchase");
    expect(list(b.c)).not.toContain("Cost");
    expect(b.c.querySelector('[aria-labelledby="deliveries-title"] button')).toBeNull();
  });
});

describe("Product details: batches with the same date", () => {
  it("says when each came", async () => {
    const twin = (n: string, cameOn: string) => ({ id: n, variantId: V.black6, packs: "2", loose: "0", expiryDate: null, version: 1, cameOn });
    const { c } = open(staff(["stock.view"]), { [`GET /products/${P.shoe}/batches`]: json(200, { items: [twin(B.one, "2026-12-12"), twin(B.two, "2026-12-20")] }) });
    await settle();
    expect(c.textContent).toContain("came 12 Dec 2026");
    expect(c.textContent).toContain("came 20 Dec 2026");
  });
});

describe("Product details: putting back a use", () => {
  const used = MOVE("u1", "used", { qty: "6", left: "5", unitName: "pair", reason: "Used in the shop" });

  it("puts back what is left of a use of goods for sale, and only with stock.out", async () => {
    const routes = { [`GET /products/${P.shoe}/batches`]: json(200, BATCHES), [`GET /products/${P.shoe}/history`]: json(200, { items: [used], next: null }) };
    const without = open(staff(["stock.view", "activity.view"]), routes);
    await settle();
    expect(without.c.textContent).toContain("Used");
    expect(without.c.textContent).not.toContain("Put back");
    unmount?.();

    const { c, sent } = open(makeMe(), { ...routes, "POST /stock/uses/u1/put-back": json(200, { variantId: V.black6, stock: { packs: "15", loose: "0" }, status: "ok" }) });
    await settle();
    expect(c.textContent).toContain("5 pair can still be put back");
    act(() => button(c, "Put back").click());
    await settle();
    act(() => button(document.body, "Save put back").click());
    await settle();
    expect(sent.find((s) => s.method === "POST")?.body).toMatchObject({ qty: "5", notes: "" });
  });
});

describe("Product details: put back after a lost answer", () => {
  it("reads the history again when it is closed", async () => {
    let reads = 0;
    const { c, sent } = open(makeMe(), {
      [`GET /products/${P.shoe}/batches`]: json(200, BATCHES),
      [`GET /products/${P.shoe}/history`]: () => json(200, { items: [MOVE("u1", "used", { qty: "6", left: reads++ === 0 ? "5" : "3", unitName: "pair" })], next: null }),
      "POST /stock/uses/u1/put-back": () => down(),
    });
    await settle();
    act(() => button(c, "Put back").click());
    await settle();
    act(() => button(document.body, "Save put back").click());
    await settle();
    for (let i = 0; i < 2; i++) {
      act(() => [...document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')].filter((b) => b.textContent?.trim() === "Close").pop()!.click());
      await settle();
    }
    expect(sent.filter((s) => s.path.includes("/history"))).toHaveLength(2);
    expect(c.textContent).toContain("3 pair can still be put back");
  });
});

describe("Product details: put back closed with nothing sent", () => {
  it("does not read the history again", async () => {
    const { c, sent } = open(makeMe(), {
      [`GET /products/${P.shoe}/batches`]: json(200, BATCHES),
      [`GET /products/${P.shoe}/history`]: json(200, { items: [MOVE("u1", "used", { qty: "6", left: "5", unitName: "pair" })], next: null }),
    });
    await settle();
    act(() => button(c, "Put back").click());
    await settle();
    act(() => button(document.querySelector('[role="dialog"]')!, "Cancel").click());
    await settle();
    expect(sent.filter((s) => s.path.includes("/history"))).toHaveLength(1);
  });
});
