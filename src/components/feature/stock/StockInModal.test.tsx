// @vitest-environment jsdom
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useUIStore } from "@/lib/ui-store.ts";
import { B2, apiError, button, errorFor, field, typeInto, makeMe } from "@/test/dom.tsx";
import { P, V, choice, down, pick, renderStock, screwDetail, sentTo, server, settle, shoeRow, stockRoutes, switchBranch, wireDetail } from "@/test/stock.tsx";
import { StockInModal } from "./StockInModal.tsx";

const SAVE = "Save stock in";
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }), usePathname: () => "/stock" }));

let unmount: (() => void) | undefined;
let sent: ReturnType<typeof server>["sent"];

function fake(routes: Record<string, Parameters<typeof server>[0][string]>) {
  const s = server(routes);
  vi.stubGlobal("fetch", s.fetchMock);
  sent = s.sent;
}
// The shoe has two variants: a test that is not about the choice picks the first one.
const pickVariant = (c: ParentNode) => {
  const select = c.querySelector<HTMLSelectElement>("select#stock-variant");
  if (select && select.value === "") pick(select, V.black6);
};
const qty = (c: ParentNode) => field(c, "Quantity") as HTMLInputElement;
const save = (c: ParentNode) => act(() => button(c, SAVE).click());
beforeEach(() => {
  useUIStore.setState({ message: null, nonce: 0 });
});
afterEach(() => {
  unmount?.();
  unmount = undefined;
  vi.unstubAllGlobals();
});

function open(props: Partial<Parameters<typeof StockInModal>[0]> = {}, routes = stockRoutes(), me = makeMe()) {
  fake(routes);
  const onClose = props.onClose ?? vi.fn();
  const onDone = props.onDone ?? vi.fn();
  const m = renderStock(<StockInModal productId={P.shoe} onClose={onClose} onDone={onDone} {...props} />, me);
  unmount = m.unmount;
  return { c: m.container, onClose, onDone, container: m.container };
}

describe("Stock in for a product", () => {
  it("offers the variant choice only when the product has more than one variant", async () => {
    const { c } = open();
    await settle();
    pickVariant(c);
    expect(field(c, "Size and Colour")).toBeDefined();
    unmount?.();
    fake(stockRoutes({}, screwDetail()));
    const m = renderStock(<StockInModal productId={screwDetail().id} onClose={vi.fn()} onDone={vi.fn()} />);
    unmount = m.unmount;
    await settle();
    pickVariant(c);
    expect(m.container.querySelector("select")).toBeNull();
    expect(choice(m.container, "box").type).toBe("radio");
    expect(choice(m.container, "pcs").type).toBe("radio");
  });

  it("refuses decimals for a unit that takes whole numbers, beside the quantity", async () => {
    const { c } = open();
    await settle();
    pickVariant(c);
    typeInto(qty(c), "2.5");
    save(c);
    await settle();
    pickVariant(c);
    expect(errorFor(qty(c))).toBe("Enter a whole number, such as 2. “pair” can't be split.");
    expect(sentTo(sent, "POST", "/stock/in")).toHaveLength(0);
  });

  it("refuses decimals in packs, which are never split", async () => {
    const { c } = open({ productId: screwDetail().id }, stockRoutes({}, screwDetail()));
    await settle();
    pickVariant(c);
    typeInto(qty(c), "1.5");
    save(c);
    await settle();
    pickVariant(c);
    expect(errorFor(qty(c))).toBe("Enter a whole number, such as 2. To count loose pcs, choose pcs above.");
  });

  it("asks for an expiry date, and sends no date only when the person chooses no date, with the meaning explained", async () => {
    const { c } = open({ productId: wireDetail().id }, stockRoutes({ "POST /stock/in": Response.json({ variantId: V.wire, stock: { packs: "120", loose: "0" }, status: "ok" }) }, wireDetail()));
    await settle();
    pickVariant(c);
    typeInto(qty(c), "1.5");
    save(c);
    await settle();
    pickVariant(c);
    expect(errorFor(field(c, "Expiry date"))).toBe("Enter an expiry date, or choose no expiry date.");
    expect(c.textContent).toContain("Stock without a date is used after dated stock.");
    choice(c, "This stock has no expiry date").click();
    save(c);
    await settle();
    pickVariant(c);
    expect(sentTo(sent, "POST", "/stock/in")[0].body).toMatchObject({ expiryDate: null, qty: "1.5" });
  });

  it("shows the API's refusal in the form's alert", async () => {
    const { c } = open({ productId: wireDetail().id }, stockRoutes({ "POST /stock/in": apiError(400, "VALIDATION", "That date has passed. Enter today or a later date.") }, wireDetail()));
    await settle();
    pickVariant(c);
    typeInto(qty(c), "2");
    typeInto(field(c, "Expiry date"), "2099-01-01");
    save(c);
    await settle();
    pickVariant(c);
    expect(sentTo(sent, "POST", "/stock/in")).toHaveLength(1);
    expect(c.querySelector('[role="alert"]')?.textContent).toBe("That date has passed. Enter today or a later date.");
  });

  it("sends the same key again when the answer was lost and the form did not change", async () => {
    let calls = 0;
    const { c, onClose } = open({}, stockRoutes({ "POST /stock/in": () => (calls++ === 0 ? down() : Response.json({ variantId: V.black6, stock: { packs: "6", loose: "0" }, status: "ok" })) }));
    await settle();
    pickVariant(c);
    typeInto(qty(c), "2");
    save(c);
    await settle();
    pickVariant(c);
    act(() => button(c, "Try again").click());
    await settle();
    pickVariant(c);
    const bodies = sentTo(sent, "POST", "/stock/in").map((s) => s.body);
    expect(bodies).toHaveLength(2);
    expect(bodies[1]!.requestKey).toBe(bodies[0]!.requestKey);
    expect(onClose).toHaveBeenCalled();
  });

  it("after a save for a product, the form closes and the list is reloaded", async () => {
    const { c, onClose, onDone } = open();
    await settle();
    pickVariant(c);
    typeInto(qty(c), "2");
    save(c);
    await settle();
    pickVariant(c);
    expect(useUIStore.getState().message).toBe("Added 2 pair of Running shoe, 6 / Black. Now 12 pair in stock.");
    expect(onDone).toHaveBeenCalled();
    expect(onClose).toHaveBeenCalled();
  });

  it("asks before closing with typed input, and closes when the person confirms", async () => {
    const { c, onClose } = open();
    await settle();
    pickVariant(c);
    typeInto(qty(c), "2");
    act(() => (c.querySelector('button[aria-label="Close"]') as HTMLButtonElement).click());
    await settle();
    pickVariant(c);
    expect(c.textContent).toContain("Close without saving? Your changes will be lost.");
    expect(onClose).not.toHaveBeenCalled();
    act(() => button(c, "Close without saving").click());
    expect(onClose).toHaveBeenCalled();
  });

  it("closes with a message when the active branch changes while it is open", async () => {
    const shop = makeMe().shop.id;
    const { onClose } = open();
    await settle();
    switchBranch(B2, shop);
    await settle();
    expect(onClose).toHaveBeenCalled();
    expect(useUIStore.getState().message).toBe("Branch changed. Please start again.");
  });

  it("keeps the form and shows the message when the branch was closed meanwhile", async () => {
    const { c, onClose } = open({}, stockRoutes({ "POST /stock/in": apiError(409, "BRANCH_CLOSED", "This branch is closed. Open it to change its stock.") }));
    await settle();
    pickVariant(c);
    typeInto(qty(c), "2");
    save(c);
    await settle();
    pickVariant(c);
    expect(c.querySelector('[role="alert"]')?.textContent).toBe("This branch is closed. Open it to change its stock.");
    expect(qty(c).value).toBe("2");
    expect(onClose).not.toHaveBeenCalled();
  });
});

describe("Stock in from the header", () => {
  it("finds the product through the search, with the variant choice, then keeps the form open and ready for the next product", async () => {
    const { c, onClose, onDone } = open({ productId: undefined }, stockRoutes());
    await settle(260);
    typeInto(field(c, "Product or barcode"), "Running");
    await settle(260);
    act(() => [...c.querySelectorAll("button")].find((b) => b.textContent?.includes("Running shoe"))!.click());
    await settle();
    pickVariant(c);
    pick(c.querySelector("select")!, V.black6);
    typeInto(qty(c), "12");
    save(c);
    await settle();
    pickVariant(c);
    expect(c.querySelector('form [role="status"]')?.textContent).toBe("Added 12 pair of Running shoe, 6 / Black. Now 12 pair in stock.");
    expect(onDone).toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    expect(c.textContent).toContain("Product or barcode");
    expect(document.activeElement).toBe(field(c, "Product or barcode"));
  });

  it("chooses the product and the variant that a scanned barcode belongs to", async () => {
    const { c } = open({ productId: undefined }, stockRoutes({ "GET /products": Response.json({ total: 1, items: [{ ...shoeRow(), matchedBarcode: true }] }) }));
    await settle();
    pickVariant(c);
    typeInto(field(c, "Product or barcode"), "SHOE-BLK-6");
    act(() => field(c, "Product or barcode").dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })));
    await settle();
    pickVariant(c);
    expect(c.querySelector("select")).toBeNull();
    expect(c.textContent).toContain("6 / Black");
    expect(c.textContent).not.toContain("6 / White");
  });
});

describe("Stock in: keyboard and focus rules", () => {
  it("after a refused save, focus goes to the first field with a problem", async () => {
    const { c } = open();
    await settle();
    pickVariant(c);
    typeInto(qty(c), "2.5");
    save(c);
    await settle();
    expect(document.activeElement).toBe(qty(c));
  });

  it("Enter in a field, as a scanner sends it, never saves", async () => {
    const { c } = open();
    await settle();
    pickVariant(c);
    typeInto(qty(c), "2");
    const enter = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });
    act(() => {
      qty(c).dispatchEvent(enter);
    });
    await settle();
    expect(enter.defaultPrevented).toBe(true);
    expect(sentTo(sent, "POST", "/stock/in")).toHaveLength(0);
  });

  it("asks before closing above the buttons, and takes the focus", async () => {
    const { c } = open();
    await settle();
    pickVariant(c);
    typeInto(qty(c), "2");
    act(() => (c.querySelector('button[aria-label="Close"]') as HTMLButtonElement).click());
    await settle();
    const keep = button(c, "Keep editing");
    expect(document.activeElement).toBe(keep);
    expect(keep.closest("div.space-y-3")?.nextElementSibling?.textContent).toContain("Save stock in");
  });

  it("compares amounts as parsed values: '2' and '2.000' are the same form, so a retry keeps its key", async () => {
    let calls = 0;
    const { c } = open({}, stockRoutes({ "POST /stock/in": () => (calls++ === 0 ? down() : Response.json({ variantId: V.black6, stock: { packs: "6", loose: "0" }, status: "ok" })) }));
    await settle();
    pickVariant(c);
    typeInto(qty(c), "2");
    save(c);
    await settle();
    typeInto(qty(c), "2.000");
    await settle();
    expect(c.textContent).not.toContain("Your last save may have gone through.");
    act(() => button(c, "Try again").click());
    await settle();
    const bodies = sentTo(sent, "POST", "/stock/in").map((x) => x.body);
    expect(bodies).toHaveLength(2);
    expect(bodies[1]!.requestKey).toBe(bodies[0]!.requestKey);
    expect(bodies[1]!.qty).toBe("2");
  });
});

describe("Stock in: once per press, and a new key for each line", () => {
  it("a second press while the save is running sends nothing more", async () => {
    let release: (r: Response) => void = () => {};
    const { c } = open({}, stockRoutes({ "POST /stock/in": () => new Promise<Response>((r) => (release = r)) }));
    await settle();
    pickVariant(c);
    typeInto(qty(c), "2");
    save(c);
    save(c);
    await act(async () => release(Response.json({ variantId: V.black6, stock: { packs: "6", loose: "0" }, status: "ok" })));
    await settle();
    expect(sentTo(sent, "POST", "/stock/in")).toHaveLength(1);
  });

  it("after a saved line, the next line from the header has its own key", async () => {
    const { c } = open({ productId: undefined }, stockRoutes());
    await settle(260);
    typeInto(field(c, "Product or barcode"), "Running");
    await settle(260);
    act(() => [...c.querySelectorAll("button")].find((b) => b.textContent?.includes("Running shoe"))!.click());
    await settle();
    pickVariant(c);
    typeInto(qty(c), "12");
    save(c);
    await settle();
    typeInto(field(c, "Product or barcode"), "Running");
    await settle(260);
    act(() => [...c.querySelectorAll("button")].find((b) => b.textContent?.includes("Running shoe"))!.click());
    await settle();
    pickVariant(c);
    typeInto(qty(c), "12");
    save(c);
    await settle();
    const bodies = sentTo(sent, "POST", "/stock/in").map((x) => x.body);
    expect(bodies).toHaveLength(2);
    expect(bodies[1]!.requestKey).not.toBe(bodies[0]!.requestKey);
  });
});

describe("Stock in: variant required", () => {
  it("asks for a variant when the product has several and none is chosen", async () => {
    const { c } = open();
    await settle();
    typeInto(qty(c), "2");
    save(c);
    await settle();
    expect(errorFor(document.getElementById("stock-variant")!)).toBe("Choose Size and Colour.");
    expect(sentTo(sent, "POST", "/stock/in")).toHaveLength(0);
  });
});
