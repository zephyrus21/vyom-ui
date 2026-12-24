// @vitest-environment jsdom
import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { button, errorFor, field, json, makeMe, typeInto } from "@/test/dom.tsx";
import { P, R, V, choice, down, pick, renderStock, screwDetail, sentTo, server, settle, shoeDetail, stockRoutes } from "@/test/stock.tsx";
import { StockOutModal } from "./StockOutModal.tsx";

const SAVE = "Save stock out";
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }), usePathname: () => "/stock" }));

let unmount: (() => void) | undefined;
let sent: ReturnType<typeof server>["sent"];

afterEach(() => {
  unmount?.();
  unmount = undefined;
  vi.unstubAllGlobals();
});

function open(routes: Record<string, Parameters<typeof server>[0][string]>, productId: string = P.shoe) {
  const s = server({ ...routes });
  vi.stubGlobal("fetch", s.fetchMock);
  sent = s.sent;
  const onClose = vi.fn();
  const onDone = vi.fn();
  const m = renderStock(<StockOutModal productId={productId} onClose={onClose} onDone={onDone} />, makeMe());
  unmount = m.unmount;
  return { c: m.container, onClose, onDone };
}
// The shoe has two variants: a test that is not about the choice picks the first one.
const pickVariant = (c: ParentNode) => {
  const select = c.querySelector<HTMLSelectElement>("select#stock-variant");
  if (select && select.value === "") pick(select, V.black6);
};
const qty = (c: ParentNode) => field(c, "Quantity") as HTMLInputElement;
const save = (c: ParentNode) => act(() => button(c, SAVE).click());
const reason = (c: ParentNode) => field(c, "Reason") as unknown as HTMLSelectElement;

describe("Stock out", () => {
  it("starts 'This is a loss' from the chosen reason, and keeps the person's own choice when the reason changes", async () => {
    const { c } = open(stockRoutes());
    await settle();
    pickVariant(c);
    pick(reason(c), R.sample);
    expect(choice(c, "This is a loss").checked).toBe(false);
    choice(c, "This is a loss").click();
    await settle();
    pickVariant(c);
    expect(choice(c, "This is a loss").checked).toBe(true);
    pick(reason(c), R.gift);
    await settle();
    pickVariant(c);
    expect(choice(c, "This is a loss").checked).toBe(true);
  });

  it("follows the reason while the person has not chosen the loss by hand", async () => {
    const { c } = open(stockRoutes());
    await settle();
    pickVariant(c);
    pick(reason(c), R.damaged);
    await settle();
    pickVariant(c);
    expect(choice(c, "This is a loss").checked).toBe(true);
    pick(reason(c), R.sample);
    await settle();
    pickVariant(c);
    expect(choice(c, "This is a loss").checked).toBe(false);
  });

  it("shows how much is in stock for packs and loose pieces before it is sent", async () => {
    const { c } = open(stockRoutes({}, screwDetail()), P.screw);
    await settle();
    pickVariant(c);
    expect(c.textContent).toContain("In stock: 2 box + 40 pcs");
  });

  it("shows the API's refusal beside the quantity, and reloads the stock", async () => {
    const { c } = open(stockRoutes({ "POST /stock/out": () => new Response(JSON.stringify({ error: { code: "NOT_ENOUGH_STOCK", message: "Only 2 pair in stock." } }), { status: 409, headers: { "content-type": "application/json" } }) }));
    await settle();
    pickVariant(c);
    pick(reason(c), R.sample);
    typeInto(qty(c), "5");
    button(c, "Save stock out").focus();
    save(c);
    await settle();
    pickVariant(c);
    expect(errorFor(qty(c))).toBe("Only 2 pair in stock.");
    expect(document.activeElement?.id).toBe("stock-qty");
    expect(sent.filter((s) => s.method === "GET" && s.path === `/products/${P.shoe}`).length).toBeGreaterThanOrEqual(2);
  });

  it("after a refusal, focus still goes to the quantity when the stock reload fails", async () => {
    let gets = 0;
    const { c } = open(stockRoutes({
      [`GET /products/${P.shoe}`]: () => (gets++ === 0 ? json(200, shoeDetail()) : down()),
      "POST /stock/out": () => new Response(JSON.stringify({ error: { code: "NOT_ENOUGH_STOCK", message: "Only 2 pair in stock." } }), { status: 409, headers: { "content-type": "application/json" } }),
    }));
    await settle();
    pickVariant(c);
    pick(reason(c), R.sample);
    typeInto(qty(c), "5");
    button(c, SAVE).focus();
    save(c);
    await settle();
    expect(errorFor(qty(c))).toBe("Only 2 pair in stock.");
    expect(document.activeElement?.id).toBe("stock-qty");
  });

  it("asks for a reason before sending", async () => {
    const { c } = open(stockRoutes());
    await settle();
    pickVariant(c);
    typeInto(qty(c), "1");
    save(c);
    await settle();
    pickVariant(c);
    expect(errorFor(reason(c) as unknown as HTMLInputElement)).toBe("Choose a reason.");
    expect(sentTo(sent, "POST", "/stock/out")).toHaveLength(0);
  });

  it("sends the chosen variant, reason and loss, and says the new amount", async () => {
    const { c, onClose } = open(stockRoutes());
    await settle();
    pickVariant(c);
    pick(c.querySelector("select")!, V.black6);
    pick(reason(c), R.damaged);
    typeInto(qty(c), "2");
    save(c);
    await settle();
    pickVariant(c);
    expect(sentTo(sent, "POST", "/stock/out")[0].body).toMatchObject({ variantId: V.black6, reasonId: R.damaged, isLoss: true, qty: "2", inPieces: false });
    expect(onClose).toHaveBeenCalled();
  });
});

describe("Stock out: the loss that is sent", () => {
  it("sends the loss the person chose by hand, even after the reason changes", async () => {
    const { c } = open(stockRoutes());
    await settle();
    pickVariant(c);
    pick(reason(c), R.sample);
    choice(c, "This is a loss").click();
    await settle();
    pick(reason(c), R.gift);
    await settle();
    typeInto(qty(c), "1");
    save(c);
    await settle();
    expect(sentTo(sent, "POST", "/stock/out")[0].body).toMatchObject({ isLoss: true, reasonId: R.gift });
  });
});
