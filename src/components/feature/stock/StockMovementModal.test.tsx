// @vitest-environment jsdom
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useUIStore } from "@/lib/ui-store.ts";
import { B1, B2, apiError, branchRow, button, field, makeMe, typeInto } from "@/test/dom.tsx";
import { B1 as BRANCH_ONE, P, R, U, V, choice, down, pick, renderStock, screwDetail, sentTo, server, settle, shoeDetail, shoeRow, stockRoutes } from "@/test/stock.tsx";
import { StockInModal } from "./StockInModal.tsx";
import { StockOutModal } from "./StockOutModal.tsx";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }), usePathname: () => "/stock" }));

const LOST = "The connection dropped, so this may or may not have been saved. Press Try again. It won't be counted twice.";
const LOST_CLOSE = "Your last save may have gone through. Close and check the stock before you enter it again.";
const PAST = "That date has passed. Stock with a past date can't be added.";
const OK = { variantId: V.black6, stock: { packs: "12", loose: "0" }, status: "ok" };

let unmount: (() => void) | undefined;
let sent: ReturnType<typeof server>["sent"];

function fake(routes: Parameters<typeof server>[0]) {
  const s = server(routes);
  vi.stubGlobal("fetch", s.fetchMock);
  sent = s.sent;
}
type Props = Partial<Parameters<typeof StockInModal>[0]>;
function open(routes: Parameters<typeof server>[0], props: Props = {}, me = makeMe(), Modal = StockInModal, branch = B1) {
  fake(routes);
  const onClose = (props.onClose ?? vi.fn()) as () => void;
  const onDone = (props.onDone ?? vi.fn()) as () => void;
  const m = renderStock(<Modal {...{ productId: P.shoe, ...props }} onClose={onClose} onDone={onDone} />, me, branch);
  unmount = m.unmount;
  return { c: m.container, onClose, onDone };
}
const saveIn = (c: ParentNode) => act(() => button(c, "Save stock in").click());
const variantSelect = (c: ParentNode) => c.querySelector<HTMLSelectElement>("select#stock-variant");
const chooseVariant = (c: ParentNode) => pick(variantSelect(c)!, V.black6);
const enter = (el: Element) => act(() => el.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })));
const search = (c: ParentNode) => field(c, "Product or barcode");
// Types a search and clicks the result with this name.
async function chooseFromSearch(c: ParentNode, text: string, name: string) {
  typeInto(search(c), text);
  await settle(260);
  act(() => [...c.querySelectorAll("button")].find((b) => b.textContent?.includes(name))!.click());
  await settle();
}

const screwRow = () => ({ ...shoeRow(), id: P.screw, name: "Wood screw 1in", unitName: "box", pieceUnitName: "pcs", packSize: "100", optionNames: [], variants: screwDetail().variants });
const byId = (_init: RequestInit, url: URL) => Response.json(url.pathname.endsWith(P.screw) ? screwDetail() : shoeDetail());
// The header search with both products. `extra` comes last, so a test can replace any route.
const headerRoutes = (extra: Parameters<typeof server>[0] = {}) => ({
  ...stockRoutes(),
  "GET /products": Response.json({ total: 2, items: [shoeRow(), screwRow()] }),
  "GET /products/:id": byId,
  ...extra,
});

beforeEach(() => {
  useUIStore.setState({ message: null, nonce: 0 });
});
afterEach(() => {
  unmount?.();
  unmount = undefined;
  vi.unstubAllGlobals();
});

describe("a lost answer freezes the line", () => {
  it("turns the fields and Save off, and Try again sends the same body with the same key", async () => {
    let calls = 0;
    const { c, onDone } = open(
      stockRoutes({
        "POST /stock/in": () => {
          calls++;
          if (calls === 1) down();
          return Response.json(OK);
        },
      }),
    );
    await settle();
    chooseVariant(c);
    typeInto(field(c, "Quantity"), "2");
    saveIn(c);
    await settle();
    expect(c.textContent).toContain(LOST);
    expect(c.querySelector("fieldset")?.disabled).toBe(true);
    expect(button(c, "Save stock in").getAttribute("aria-disabled")).toBe("true");
    expect(c.textContent).not.toContain("Check again");
    act(() => button(c, "Try again").click());
    await settle();
    const posts = sentTo(sent, "POST", "/stock/in");
    expect(posts).toHaveLength(2);
    expect(posts[1]!.body).toEqual(posts[0]!.body);
    expect(onDone).toHaveBeenCalled();
  });

  it("Close asks first; Keep open returns to the frozen line, and Close closes and reloads the list", async () => {
    const { c, onClose, onDone } = open(stockRoutes({ "POST /stock/in": () => down() }));
    await settle();
    chooseVariant(c);
    typeInto(field(c, "Quantity"), "2");
    saveIn(c);
    await settle();
    act(() => button(c, "Close").click());
    expect(c.textContent).toContain(LOST_CLOSE);
    act(() => button(c, "Keep open").click());
    expect(c.textContent).not.toContain(LOST_CLOSE);
    expect(c.querySelector("fieldset")?.disabled).toBe(true);
    // The Modal's own X is also labelled Close, so the panel's button is found by its text.
    const panelClose = () => [...c.querySelectorAll("button")].filter((b) => b.textContent?.trim() === "Close").pop()!;
    act(() => panelClose().click());
    act(() => panelClose().click());
    expect(onDone).toHaveBeenCalled();
    expect(onClose).toHaveBeenCalled();
  });

  it("while frozen, only Try again and Close are offered, not Cancel", async () => {
    open(stockRoutes({ "POST /stock/in": () => down() }));
    await settle();
    const c = document.querySelector('[role="dialog"]')!.parentElement!;
    chooseVariant(c);
    typeInto(field(c, "Quantity"), "2");
    saveIn(c);
    await settle();
    expect([...c.querySelectorAll("button")].some((b) => b.textContent?.trim() === "Cancel")).toBe(false);
  });

  it("BUSY shows the API's message and Try again sends the same body and key", async () => {
    let calls = 0;
    const { c } = open(
      stockRoutes({
        "POST /stock/in": () => {
          calls++;
          return calls === 1 ? apiError(503, "BUSY", "Stock is being counted. Try again in a moment.") : Response.json(OK);
        },
      }),
    );
    await settle();
    chooseVariant(c);
    typeInto(field(c, "Quantity"), "2");
    saveIn(c);
    await settle();
    expect(c.textContent).toContain("Stock is being counted. Try again in a moment.");
    act(() => button(c, "Try again").click());
    await settle();
    const posts = sentTo(sent, "POST", "/stock/in");
    expect(posts).toHaveLength(2);
    expect(posts[1]!.body).toEqual(posts[0]!.body);
  });
});

describe("the form's rules before sending", () => {
  it("refuses a past expiry date beside the date and sends nothing", async () => {
    const { c } = open(stockRoutes({}, { ...shoeDetail(), tracksExpiry: true, variants: shoeDetail().variants.slice(0, 1) }));
    await settle();
    typeInto(field(c, "Quantity"), "2");
    typeInto(field(c, "Expiry date"), "2020-01-01");
    saveIn(c);
    await settle();
    expect(c.textContent).toContain(PAST);
    expect(sentTo(sent, "POST", "/stock/in")).toHaveLength(0);
  });

  it("sends no expiry date when the person chooses no date", async () => {
    const { c } = open(stockRoutes({}, { ...shoeDetail(), tracksExpiry: true, variants: shoeDetail().variants.slice(0, 1) }));
    await settle();
    typeInto(field(c, "Quantity"), "2");
    typeInto(field(c, "Expiry date"), "2099-01-01");
    act(() => choice(c, "This stock has no expiry date").click());
    saveIn(c);
    await settle();
    expect(sentTo(sent, "POST", "/stock/in")[0]!.body).toMatchObject({ expiryDate: null });
  });

  it("counts by the piece in the piece unit, and that unit's decimals decide", async () => {
    const { c } = open(stockRoutes({}, screwDetail({ pieceUnitId: U.m, pieceUnitName: "m" })), {}, makeMe(), StockOutModal);
    await settle();
    act(() => choice(c, "m").click());
    typeInto(field(c, "Quantity"), "2.5");
    pick(c.querySelector("select#stock-reason")!, R.gift);
    act(() => button(c, "Save stock out").click());
    await settle();
    expect(sentTo(sent, "POST", "/stock/out")[0]!.body).toMatchObject({ qty: "2.5", inPieces: true });
  });

  it("refuses decimals for a piece unit that takes whole numbers, and sends nothing", async () => {
    const { c } = open(stockRoutes({}, screwDetail()), {}, makeMe(), StockOutModal);
    await settle();
    act(() => choice(c, "pcs").click());
    typeInto(field(c, "Quantity"), "2.5");
    pick(c.querySelector("select#stock-reason")!, R.gift);
    act(() => button(c, "Save stock out").click());
    await settle();
    expect(c.textContent).toContain("Enter a whole number, such as 2. “pcs” can't be split.");
    expect(sentTo(sent, "POST", "/stock/out")).toHaveLength(0);
  });
});

describe("the variant choice", () => {
  it("shows each variant with its stock", async () => {
    const { c } = open(stockRoutes());
    await settle();
    const options = [...(variantSelect(c)?.options ?? [])].map((o) => o.textContent);
    expect(options).toEqual(["Choose Size and Colour.", "6 / Black (4 pair)", "6 / White (0 pair)"]);
  });
});

describe("the product's arrival and the keys", () => {
  it("puts focus on the variant choice when the product has several, and on the quantity when it has one", async () => {
    const { c } = open(stockRoutes());
    await settle();
    expect(document.activeElement).toBe(variantSelect(c));
    unmount?.();
    open(stockRoutes({}, screwDetail()));
    await settle();
    expect(document.activeElement?.id).toBe("stock-qty");
  });

  it("Enter in the quantity moves to Save, and Enter on Save sends the line", async () => {
    const { c } = open(stockRoutes({}, screwDetail()));
    await settle();
    typeInto(field(c, "Quantity"), "2");
    enter(field(c, "Quantity"));
    expect(document.activeElement).toBe(button(c, "Save stock in"));
    act(() => (document.activeElement as HTMLButtonElement).click());
    await settle();
    expect(sentTo(sent, "POST", "/stock/in")).toHaveLength(1);
  });

  it("a printable key on Save goes to the quantity, so a scan is not lost", async () => {
    const { c } = open(stockRoutes({}, screwDetail()));
    await settle();
    act(() => button(c, "Save stock in").focus());
    act(() => button(c, "Save stock in").dispatchEvent(new KeyboardEvent("keydown", { key: "4", bubbles: true })));
    expect(document.activeElement).toBe(field(c, "Quantity"));
  });

  it("with no product chosen, a printable key from the body goes to the search box", async () => {
    const { c } = open(stockRoutes(), { productId: undefined });
    await settle();
    act(() => (document.activeElement as HTMLElement).blur());
    act(() => document.dispatchEvent(new KeyboardEvent("keydown", { key: "W", bubbles: true })));
    expect(document.activeElement).toBe(search(c));
  });
});

describe("the header search", () => {
  it("keeps only the newest product choice: an older failure that lands late is not shown", async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const { c } = open(
      headerRoutes({
        "GET /products/:id": async (_init, url) => {
          if (url.pathname.endsWith(P.shoe)) {
            await gate;
            return apiError(500, "INTERNAL", "Something went wrong");
          }
          return Response.json(screwDetail());
        },
      }),
      { productId: undefined },
    );
    await settle(260);
    await chooseFromSearch(c, "Run", "Running shoe");
    expect(c.textContent).toContain("Loading…");
    await chooseFromSearch(c, "Wood", "Wood screw 1in");
    release();
    await settle();
    expect(c.textContent).not.toContain("Something went wrong");
    expect(c.textContent).toContain("Wood screw 1in");
  });

  it("after a scanned variant, Change product frees the variant choice again", async () => {
    const { c } = open(stockRoutes({ "GET /products": Response.json({ total: 1, items: [{ ...shoeRow(), matchedBarcode: true }] }) }), { productId: undefined });
    await settle();
    typeInto(search(c), "SHOE-BLK-6");
    enter(search(c));
    await settle();
    expect(variantSelect(c)).toBeNull();
    act(() => button(c, "Change product").click());
    await chooseFromSearch(c, "Run", "Running shoe");
    expect(variantSelect(c)).not.toBeNull();
  });

  it("'Count in' goes back to packs when the product changes", async () => {
    const { c } = open(headerRoutes(), { productId: undefined });
    await settle();
    await chooseFromSearch(c, "Wood", "Wood screw 1in");
    act(() => choice(c, "pcs").click());
    expect(choice(c, "pcs").checked).toBe(true);
    act(() => button(c, "Change product").click());
    await chooseFromSearch(c, "Wood", "Wood screw 1in");
    expect(choice(c, "box").checked).toBe(true);
  });

  it("after a save from the header, the source stays for the next line and the notes do not", async () => {
    const { c } = open(headerRoutes(), { productId: undefined });
    await settle();
    await chooseFromSearch(c, "Wood", "Wood screw 1in");
    typeInto(field(c, "Quantity"), "2");
    typeInto(field(c, "Supplier or source"), "Supplier A");
    typeInto(field(c, "Notes"), "Dented box");
    saveIn(c);
    await settle();
    await chooseFromSearch(c, "Wood", "Wood screw 1in");
    expect((field(c, "Supplier or source") as HTMLInputElement).value).toBe("Supplier A");
    expect((field(c, "Notes") as HTMLInputElement).value).toBe("");
  });

  it("after a save from the header, the search box has focus with its text selected", async () => {
    const { c } = open(headerRoutes(), { productId: undefined });
    await settle();
    await chooseFromSearch(c, "Wood", "Wood screw 1in");
    typeInto(field(c, "Quantity"), "2");
    saveIn(c);
    await settle();
    const box = search(c) as HTMLInputElement;
    expect(document.activeElement).toBe(box);
    expect(box.selectionStart).toBe(0);
    expect(box.selectionEnd).toBe(box.value.length);
  });

  it("the title names the branch when there is more than one", async () => {
    const me = makeMe({ branches: [branchRow({ id: B1, name: "Main", code: "M" }), branchRow({ id: B2, name: "Annex", code: "A" })] });
    const { c } = open(stockRoutes(), {}, me, StockInModal, BRANCH_ONE);
    await settle();
    expect(c.querySelector("h2")?.textContent).toBe("Stock in · Main");
  });
});

describe("closing an untouched form", () => {
  it("does not ask when only the one variant was chosen for it", async () => {
    const { c, onClose } = open(stockRoutes({}, screwDetail()));
    await settle();
    act(() => button(c, "Cancel").click());
    expect(c.textContent).not.toContain("Close without saving?");
    expect(onClose).toHaveBeenCalled();
  });
});

describe("a refused stock out", () => {
  it("shows the refusal beside the quantity, in place of the amount in stock", async () => {
    const { c } = open(stockRoutes({ "POST /stock/out": apiError(409, "NOT_ENOUGH_STOCK", "Only 1 in stock.") }), {}, makeMe(), StockOutModal);
    await settle();
    chooseVariant(c);
    typeInto(field(c, "Quantity"), "9");
    pick(c.querySelector("select#stock-reason")!, R.gift);
    act(() => button(c, "Save stock out").click());
    await settle();
    expect(c.textContent).toContain("Only 1 in stock.");
    expect(c.textContent).not.toContain("In stock:");
  });
});
