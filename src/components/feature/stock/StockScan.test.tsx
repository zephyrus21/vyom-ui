// @vitest-environment jsdom
// Where a scan goes, what a refusal leaves behind, what is said after a save, and where the focus returns.
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useUIStore } from "@/lib/ui-store.ts";
import { apiError, button, errorFor, field, json, makeMe, typeInto } from "@/test/dom.tsx";
import { P, R, V, choice, down, held, key, keys, pick, renderStock, scan, screwDetail, sentTo, server, settle, shoeDetail, shoeRow, stockRoutes } from "@/test/stock.tsx";
import { StockInModal } from "./StockInModal.tsx";
import { StockOutModal } from "./StockOutModal.tsx";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }), usePathname: () => "/stock" }));

const BARCODE = "That looks like a barcode. Enter the quantity again.";
const USUAL = "Enter a quantity above zero, such as 2 or 2.5.";
const DOUBT = "Your first try may have been saved. Check the stock before you enter it again.";
const unused = (text: string) => `“${text}” was scanned but not used. Finish this line first, then scan it again.`;
const OK = () => json(200, { variantId: V.black6, stock: { packs: "14", loose: "0" }, status: "ok" });
const SCREW_OK = () => json(200, { variantId: V.screw, stock: { packs: "2", loose: "35" }, status: "ok" });

let unmount: (() => void) | undefined;
let sent: ReturnType<typeof server>["sent"];
type Routes = Parameters<typeof server>[0];

function open({ routes = stockRoutes(), productId, out = false }: { routes?: Routes; productId?: string; out?: boolean } = {}) {
  const s = server(routes);
  vi.stubGlobal("fetch", s.fetchMock);
  sent = s.sent;
  const onClose = vi.fn();
  const onDone = vi.fn();
  const onScanned = vi.fn();
  const Modal = out ? StockOutModal : StockInModal;
  const m = renderStock(<Modal productId={productId} onClose={onClose} onDone={onDone} onScanned={onScanned} />, makeMe());
  unmount = m.unmount;
  return { c: m.container, onClose, onDone, onScanned };
}

const screwRow = () => ({ ...shoeRow(), id: P.screw, name: "Wood screw 1in", unitName: "box", pieceUnitName: "pcs", packSize: "100", optionNames: [], variants: [{ ...screwDetail().variants[0], barcode: "SCREW" }] });
const shoeHit = () => ({ ...shoeRow(), matchedBarcode: true });
const screwHit = () => ({ ...screwRow(), matchedBarcode: true });
const found = (url: URL) => {
  const text = url.searchParams.get("search");
  const items = text === "SHOE-BLK-6" ? [shoeHit()] : text === "SCREW" ? [screwHit()] : [shoeRow()];
  return json(200, { total: items.length, items });
};
const byId = (url: URL) => json(200, url.pathname.endsWith(P.screw) ? screwDetail() : shoeDetail());
// The header search with two products, each found by its barcode.
const header = (extra: Routes = {}): Routes => ({ ...stockRoutes(), "GET /products": (_i, url) => found(url), "GET /products/:id": (_i, url) => byId(url), ...extra });

const box = (c: ParentNode) => field(c, "Product or barcode") as HTMLInputElement;
const qty = (c: ParentNode) => field(c, "Quantity") as HTMLInputElement;
const searches = () => sent.filter((s) => s.path.startsWith("/products?")).map((s) => new URLSearchParams(s.path.split("?")[1]).get("search"));
const posts = () => sent.filter((s) => s.method === "POST");
const selected = (input: HTMLInputElement) => input.value.slice(input.selectionStart!, input.selectionEnd!);
const panelClose = (c: ParentNode) => [...c.querySelectorAll("button")].filter((b) => b.textContent?.trim() === "Close").pop()!;

// A header line for the screw, ready to save: scanned, quantity typed, focus on Save.
async function screwLine(c: ParentNode, amount = "2") {
  scan("SCREW");
  await settle();
  scan(amount);
  expect(document.activeElement).toBe(button(c, "Save stock in"));
}

beforeEach(() => useUIStore.setState({ message: null, nonce: 0 }));
afterEach(() => {
  unmount?.();
  unmount = undefined;
  vi.unstubAllGlobals();
});

describe("a scan in the search box", () => {
  it("is searched at once, and the text stays selected so the next scan replaces it", async () => {
    const wait = held();
    const { c } = open({ routes: header({ "GET /products": () => wait.answer }) });
    await settle();
    scan("SCREW");
    expect(searches()).toEqual(["SCREW"]);
    expect(document.activeElement).toBe(box(c));
    expect(selected(box(c))).toBe("SCREW");
    scan("SHOE-BLK-6");
    expect(box(c).value).toBe("SHOE-BLK-6");
    expect(searches()).toEqual(["SCREW", "SHOE-BLK-6"]);
  });

  it("while a search is loading, the next scan wins", async () => {
    const first = held();
    const { c } = open({ routes: header({ "GET /products": (_i, url) => (url.searchParams.get("search") === "SCREW" ? first.answer : found(url)) }) });
    await settle();
    scan("SCREW");
    scan("SHOE-BLK-6");
    await settle();
    await first.release(json(200, { total: 1, items: [screwHit()] }));
    await settle();
    expect(c.textContent).toContain("Running shoe");
    expect(c.textContent).not.toContain("Wood screw");
    expect(sent.filter((s) => s.path === `/products/${P.screw}`)).toHaveLength(0);
  });

  it("while the chosen product is loading, the search box stays and takes the next scan", async () => {
    const first = held();
    const { c } = open({ routes: header({ "GET /products/:id": (_i, url) => (url.pathname.endsWith(P.screw) ? first.answer : byId(url)) }) });
    await settle();
    scan("SCREW");
    await settle();
    expect(c.textContent).toContain("Loading…");
    expect(document.activeElement).toBe(box(c));
    expect(selected(box(c))).toBe("SCREW");
    scan("SHOE-BLK-6");
    await settle();
    await first.release(json(200, screwDetail()));
    await settle();
    expect(c.textContent).toContain("Running shoe");
    expect(c.textContent).not.toContain("Wood screw");
  });

  it("a product that arrives in the middle of the next scan is dropped, and no character is lost", async () => {
    const first = held();
    const { c } = open({ routes: header({ "GET /products/:id": (_i, url) => (url.pathname.endsWith(P.screw) ? first.answer : byId(url)) }) });
    await settle();
    scan("SCREW");
    await settle();
    keys("SHOE-");
    await first.release(json(200, screwDetail()));
    scan("BLK-6");
    await settle();
    expect(searches().at(-1)).toBe("SHOE-BLK-6");
    expect(c.textContent).toContain("Running shoe");
    expect(c.textContent).not.toContain("Wood screw");
  });

  it("an older Enter cannot choose once the next scan is being typed", async () => {
    const first = held();
    const { c } = open({ routes: header({ "GET /products": (_i, url) => (url.searchParams.get("search") === "SCREW" ? first.answer : found(url)) }) });
    await settle();
    scan("SCREW");
    keys("SHOE-BLK-6");
    await first.release(json(200, { total: 1, items: [screwHit()] }));
    await settle();
    expect(sent.filter((s) => s.path === `/products/${P.screw}`)).toHaveLength(0);
    key("Enter");
    await settle();
    expect(c.textContent).toContain("Running shoe");
  });

  it("a product chosen by hand leaves the search box focused and selected while it loads", async () => {
    const first = held();
    const { c } = open({ routes: header({ "GET /products/:id": () => first.answer }) });
    await settle();
    keys("Run");
    await settle(260);
    act(() => [...c.querySelectorAll("button")].find((b) => b.textContent?.includes("Running shoe"))!.click());
    expect(c.textContent).toContain("Loading…");
    expect(document.activeElement).toBe(box(c));
    expect(selected(box(c))).toBe("Run");
  });
});

describe("a scan while a save is running", () => {
  it("is not typed into the line, and is searched when the save has succeeded", async () => {
    const save = held();
    const { c } = open({ routes: header({ "POST /stock/in": () => save.answer }) });
    await settle();
    await screwLine(c);
    key("Enter");
    expect(posts()).toHaveLength(1);
    scan("SHOE-BLK-6");
    expect(qty(c).value).toBe("2");
    expect(posts()).toHaveLength(1);
    expect(searches()).toEqual(["SCREW"]);
    await save.release(SCREW_OK());
    await settle();
    expect(searches()).toEqual(["SCREW", "SHOE-BLK-6"]);
    expect(c.textContent).toContain("6 / Black");
    expect(document.activeElement).toBe(qty(c));
  });

  it("keeps only the last of two", async () => {
    const save = held();
    const { c } = open({ routes: header({ "POST /stock/in": () => save.answer }) });
    await settle();
    await screwLine(c);
    key("Enter");
    scan("NOPE");
    scan("SHOE-BLK-6");
    await save.release(SCREW_OK());
    await settle();
    expect(searches()).toEqual(["SCREW", "SHOE-BLK-6"]);
  });

  it("that is only half in when the save succeeds ends up whole in the search box", async () => {
    const save = held();
    const { c } = open({ routes: header({ "POST /stock/in": () => save.answer }) });
    await settle();
    await screwLine(c);
    key("Enter");
    keys("SHOE-");
    await save.release(SCREW_OK());
    scan("BLK-6");
    await settle();
    expect(searches().at(-1)).toBe("SHOE-BLK-6");
    expect(c.textContent).toContain("6 / Black");
  });

  it.each([
    ["refused", () => apiError(409, "BRANCH_CLOSED", "This branch is closed.")],
    ["busy", () => apiError(503, "BUSY", "Vyom is busy.")],
    ["lost", () => apiError(500, "INTERNAL", "Something went wrong.")],
  ])("is named and not used when the save is %s", async (_name, answer) => {
    const save = held();
    const { c } = open({ routes: header({ "POST /stock/in": () => save.answer }) });
    await settle();
    await screwLine(c);
    key("Enter");
    scan("SHOE-BLK-6");
    await save.release(answer());
    await settle();
    expect(c.textContent).toContain(unused("SHOE-BLK-6"));
    expect(searches()).toEqual(["SCREW"]);
    expect(qty(c).value).toBe("2");
  });

  it("that is only half in when the save is lost is named whole, and its Enter does not press Try again", async () => {
    const save = held();
    const { c } = open({ routes: header({ "POST /stock/in": () => save.answer }) });
    await settle();
    await screwLine(c);
    key("Enter");
    keys("SHOE-");
    await save.release(apiError(500, "INTERNAL", "x"));
    scan("BLK-6");
    await settle();
    expect(c.textContent).toContain(unused("SHOE-BLK-6"));
    expect(posts()).toHaveLength(1);
  });

  it("that is only half in when the save is refused is named whole and never reaches the line", async () => {
    const save = held();
    const { c } = open({ routes: header({ "POST /stock/in": () => save.answer }) });
    await settle();
    await screwLine(c);
    key("Enter");
    keys("SHOE-");
    await save.release(apiError(409, "BRANCH_CLOSED", "Closed."));
    scan("BLK-6");
    await settle();
    expect(c.textContent).toContain(unused("SHOE-BLK-6"));
    expect(qty(c).value).toBe("2");
    expect(searches()).toEqual(["SCREW"]);
  });

  it("on a frozen line is named and not used, and Try again still answers to the keyboard", async () => {
    let calls = 0;
    const { c } = open({ routes: header({ "POST /stock/in": () => (calls++ === 0 ? down() : SCREW_OK()) }) });
    await settle();
    await screwLine(c);
    key("Enter");
    await settle();
    expect(document.activeElement).toBe(button(c, "Try again"));
    scan("SHOE BLK");
    expect(c.textContent).toContain(unused("SHOE BLK"));
    expect(posts()).toHaveLength(1);
    key("Enter");
    await settle();
    expect(posts()).toHaveLength(2);
    expect(c.textContent).not.toContain("was scanned but not used");
  });

  it("during Try again is searched when that succeeds", async () => {
    let calls = 0;
    const save = held();
    const { c } = open({ routes: header({ "POST /stock/in": () => (calls++ === 0 ? down() : save.answer) }) });
    await settle();
    await screwLine(c);
    key("Enter");
    await settle();
    key("Enter");
    scan("SHOE-BLK-6");
    await save.release(SCREW_OK());
    await settle();
    expect(searches().at(-1)).toBe("SHOE-BLK-6");
  });

  it.each(["a touch", "a Tab"])("stops being collected at %s, which no scanner makes", async (how) => {
    const save = held();
    const { c } = open({ routes: header({ "POST /stock/in": () => save.answer }) });
    await settle();
    await screwLine(c);
    key("Enter");
    key("x");
    await save.release(apiError(409, "BRANCH_CLOSED", "Closed."));
    await settle();
    if (how === "a touch") act(() => void qty(c).dispatchEvent(new Event("pointerdown", { bubbles: true })));
    else key("Tab");
    act(() => {
      qty(c).focus();
      qty(c).select();
    });
    keys("7");
    expect(qty(c).value).toBe("7");
  });

  it("that is only half in leaves the caret at its end", async () => {
    const save = held();
    const { c } = open({ routes: header({ "POST /stock/in": () => save.answer }) });
    await settle();
    await screwLine(c);
    key("Enter");
    keys("SHOE-");
    const range = vi.spyOn(HTMLInputElement.prototype, "setSelectionRange");
    await save.release(SCREW_OK());
    expect(range).toHaveBeenCalledWith(5, 5);
    range.mockRestore();
  });

  it("turns the line's fields and Change product off, so nothing is changed by hand either", async () => {
    const save = held();
    const { c } = open({ routes: header({ "POST /stock/in": () => save.answer }) });
    await settle();
    await screwLine(c);
    key("Enter");
    expect(c.querySelector("fieldset")?.disabled).toBe(true);
  });

  it("from a row is handed to the screen once the dialog has saved", async () => {
    const save = held();
    const { c, onScanned, onClose } = open({ routes: header({ "POST /stock/in": () => save.answer }), productId: P.screw });
    await settle();
    scan("2");
    key("Enter");
    scan("SHOE-BLK-6");
    expect(onScanned).not.toHaveBeenCalled();
    await save.release(SCREW_OK());
    await settle();
    expect(onScanned).toHaveBeenCalledWith("SHOE-BLK-6", true);
    expect(onClose).toHaveBeenCalled();
    expect(c).toBeDefined();
  });
});

describe("a barcode in Quantity", () => {
  it.each(["12345678", "123456789012", "1234567890123"])("“2” then %s then Enter twice sends nothing", async (code) => {
    const { c } = open({ routes: header() });
    await settle();
    scan("SCREW");
    await settle();
    keys("2");
    scan(code);
    // Refused on the first Enter: the focus does not move on to Save.
    expect(document.activeElement).toBe(qty(c));
    expect(errorFor(qty(c))).toBe(BARCODE);
    key("Enter");
    await settle();
    expect(errorFor(qty(c))).toBe(BARCODE);
    expect(document.activeElement).toBe(qty(c));
    expect(selected(qty(c))).toBe(`2${code}`);
    expect(posts()).toHaveLength(0);
  });

  it("is refused on Save too, before any other message about the amount", async () => {
    const { c } = open({ routes: header(), productId: P.screw });
    await settle();
    typeInto(qty(c), "12345678.5");
    act(() => button(c, "Save stock in").focus());
    act(() => button(c, "Save stock in").click());
    await settle();
    expect(errorFor(qty(c))).toBe(BARCODE);
    expect(document.activeElement).toBe(qty(c));
    expect(selected(qty(c))).toBe("12345678.5");
    expect(posts()).toHaveLength(0);
  });

  it("allows seven digits", async () => {
    const { c } = open({ routes: header(), productId: P.screw });
    await settle();
    scan("9999999");
    expect(document.activeElement).toBe(button(c, "Save stock in"));
  });

  it("letters get the usual message, selected, and nothing is sent", async () => {
    const { c } = open({ routes: header(), productId: P.screw });
    await settle();
    scan("SHOE-BLK-6");
    key("Enter");
    await settle();
    expect(errorFor(qty(c))).toBe(USUAL);
    expect(document.activeElement).toBe(qty(c));
    expect(selected(qty(c))).toBe("SHOE-BLK-6");
    expect(posts()).toHaveLength(0);
  });

  it("Enter on a radio button or a checkbox never saves", async () => {
    const { c } = open({ routes: header(), productId: P.screw, out: true });
    await settle();
    typeInto(qty(c), "1");
    pick(c.querySelector("select#stock-reason")!, R.gift);
    act(() => choice(c, "This is a loss").focus());
    key("Enter");
    await settle();
    expect(posts()).toHaveLength(0);
    expect(document.activeElement).toBe(choice(c, "This is a loss"));
  });
});

describe("a definite answer after Try again", () => {
  const refusals = [
    ["NOT_ENOUGH_STOCK", 409, "Only 1 box in stock."],
    ["BRANCH_CLOSED", 409, "This branch is closed. Open it to change its stock."],
    ["FORBIDDEN", 403, "You don't have permission to do that."],
  ] as const;
  const first = {
    BUSY: () => apiError(503, "BUSY", "Vyom is busy."),
    lost: () => apiError(500, "INTERNAL", "Something went wrong."),
  };
  it.each(Object.keys(first).flatMap((after) => refusals.map((r) => [after as keyof typeof first, ...r] as const)))(
    "after %s, %s ends the frozen line",
    async (after, code, status, message) => {
      let calls = 0;
      const answer = () => (calls++ === 1 ? apiError(status, code, message) : first[after]());
      const { c } = open({ routes: header({ "POST /stock/out": answer }), productId: P.screw, out: true });
      await settle();
      typeInto(qty(c), "2");
      pick(c.querySelector("select#stock-reason")!, R.gift);
      act(() => button(c, "Save stock out").click());
      await settle();
      // The question about closing is open when the answer comes.
      act(() => panelClose(c).click());
      act(() => button(c, "Try again").click());
      await settle();
      expect(c.textContent).toContain(message);
      expect(c.textContent).not.toContain("Try again");
      expect(c.textContent).not.toContain("Your last save may have gone through.");
      expect(c.querySelector("fieldset")?.disabled).toBe(false);
      expect(button(c, "Cancel")).toBeDefined();
      expect(button(c, "Save stock out").getAttribute("aria-disabled")).toBe("false");
      expect(document.activeElement).not.toBe(document.body);
      act(() => button(c, "Save stock out").click());
      await settle();
      expect(posts()).toHaveLength(3);
      // Lost again: the question from last time does not come back by itself.
      expect(c.textContent).not.toContain("Your last save may have gone through.");
      expect(posts()[2]!.body!.requestKey).not.toBe(posts()[0]!.body!.requestKey);
    },
  );
});

describe("the amount in stock after a refusal", () => {
  it("stands once: the refusal replaces the In stock line until the quantity changes", async () => {
    const { c } = open({ routes: header({ "POST /stock/out": apiError(409, "NOT_ENOUGH_STOCK", "Only 1 box in stock.") }), productId: P.screw, out: true });
    await settle();
    typeInto(qty(c), "9");
    pick(c.querySelector("select#stock-reason")!, R.gift);
    act(() => button(c, "Save stock out").click());
    await settle();
    expect(errorFor(qty(c))).toBe("Only 1 box in stock.");
    expect(c.textContent).not.toContain("In stock:");
    typeInto(qty(c), "1");
    await settle();
    expect(c.textContent).toContain("In stock: 2 box + 40 pcs");
    expect(c.textContent).not.toContain("Only 1 box in stock.");
  });
});

describe("what is said after a save", () => {
  it("from the header the line stands above the search box until the next save, with no toast", async () => {
    let calls = 0;
    const { c } = open({ routes: header({ "POST /stock/in": () => (calls++ === 0 ? SCREW_OK() : OK()) }) });
    await settle();
    await screwLine(c);
    key("Enter");
    await settle();
    const status = () => c.querySelector('form [role="status"]')!;
    const first = "Added 2 box of Wood screw 1in. Now 2 box + 35 pcs in stock.";
    expect(status().textContent).toBe(first);
    expect(status().compareDocumentPosition(box(c)) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(useUIStore.getState().message).toBeNull();
    scan("SHOE-BLK-6");
    await settle();
    expect(status().textContent).toBe(first);
    scan("2");
    key("Enter");
    await settle();
    expect(status().textContent).toBe("Added 2 pair of Running shoe, 6 / Black. Now 14 pair in stock.");
  });

  it("from a row it is the toast, and an amount by the piece names the piece unit", async () => {
    const { c } = open({ routes: header({ "POST /stock/out": SCREW_OK() }), productId: P.screw, out: true });
    await settle();
    act(() => choice(c, "pcs").click());
    typeInto(qty(c), "5");
    pick(c.querySelector("select#stock-reason")!, R.gift);
    act(() => button(c, "Save stock out").click());
    await settle();
    expect(useUIStore.getState().message).toBe("Took out 5 pcs of Wood screw 1in. Now 2 box + 35 pcs in stock.");
  });
});

describe("focus after keeping the form", () => {
  it.each(["Quantity", "Cancel"])("Keep editing returns to %s, where the focus was", async (where) => {
    const { c } = open({ routes: header(), productId: P.screw });
    await settle();
    typeInto(qty(c), "2");
    const target = where === "Cancel" ? button(c, "Cancel") : qty(c);
    act(() => target.focus());
    key("Escape");
    expect(document.activeElement).toBe(button(c, "Keep editing"));
    act(() => button(c, "Keep editing").click());
    expect(document.activeElement).toBe(target);
  });

  it.each(["Try again", "Close"])("Keep open returns to %s, where the focus was", async (where) => {
    const { c } = open({ routes: header({ "POST /stock/in": () => down() }), productId: P.screw });
    await settle();
    scan("2");
    key("Enter");
    await settle();
    const target = where === "Close" ? panelClose(c) : button(c, "Try again");
    act(() => target.focus());
    if (where === "Close") key("Enter");
    else key("Escape");
    expect(document.activeElement).toBe(button(c, "Keep open"));
    act(() => button(c, "Keep open").click());
    expect(document.activeElement).toBe(target);
  });
});

describe("choosing again", () => {
  it("after Change product a scanned variant is free again", async () => {
    const { c } = open({ routes: header() });
    await settle();
    scan("SHOE-BLK-6");
    await settle();
    expect(c.querySelector("select#stock-variant")).toBeNull();
    act(() => button(c, "Change product").click());
    act(() => box(c).select());
    keys("Run");
    await settle(260);
    act(() => [...c.querySelectorAll("button")].find((b) => b.textContent?.includes("Running shoe"))!.click());
    await settle();
    expect(c.querySelector("select#stock-variant")).not.toBeNull();
  });

  it("drops an older product that answers late, even a successful one", async () => {
    const first = held();
    const { c } = open({ routes: header({ "GET /products/:id": (_i, url) => (url.pathname.endsWith(P.screw) ? first.answer : byId(url)) }) });
    await settle();
    scan("SCREW");
    await settle();
    scan("SHOE-BLK-6");
    await settle();
    typeInto(qty(c), "7");
    await first.release(json(200, screwDetail()));
    await settle();
    expect(c.textContent).not.toContain("Wood screw");
    expect(qty(c).value).toBe("7");
  });
});

describe("search results", () => {
  const many = () => ({
    ...shoeRow(),
    variants: Array.from({ length: 30 }, (_, i) => ({ ...shoeRow().variants[0], id: `00000000-0000-4000-8000-${String(900 + i).padStart(12, "0")}`, optionValues: [`S${i}`], barcode: `CODE-${i}` })),
  });
  const result = (c: ParentNode) => [...c.querySelectorAll("button")].find((b) => b.textContent?.includes("Running shoe"))!;

  it("shows the first three variants and how many more", async () => {
    const { c } = open({ routes: header({ "GET /products": json(200, { total: 1, items: [many()] }) }) });
    await settle();
    keys("Run");
    await settle(260);
    expect(result(c).textContent).toContain("S2: ");
    expect(result(c).textContent).not.toContain("S3: ");
    expect(result(c).textContent).toContain("and 27 more");
  });

  it("shows only the variant that was scanned", async () => {
    // Two products share the text, so nothing is chosen by itself.
    const { c } = open({ routes: header({ "GET /products": json(200, { total: 2, items: [{ ...many(), matchedBarcode: true }, shoeHit()] }) }) });
    await settle();
    scan("CODE-17");
    await settle();
    expect(result(c).textContent).toContain("S17: 4 pair in stock · Barcode CODE-17");
    expect(result(c).textContent).not.toContain("S0: ");
    expect(result(c).textContent).not.toContain("more");
  });
});

// A key as the browser reports it; true when the form stopped it.
function stopped(on: Element, init: KeyboardEventInit) {
  const press = new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init });
  act(() => void on.dispatchEvent(press));
  return press.defaultPrevented;
}

describe("a scan on a list", () => {
  const ready = async (out: boolean) => {
    const made = open({ routes: header(), productId: P.shoe, out });
    await settle();
    const { c } = made;
    const variant = c.querySelector<HTMLSelectElement>("select#stock-variant")!;
    pick(variant, V.black6);
    typeInto(qty(c), "1");
    if (out) pick(c.querySelector("select#stock-reason")!, R.damaged);
    return { ...made, variant };
  };

  it.each([
    ["the reason list in stock out", true, "select#stock-reason"],
    ["the variant list in stock in", false, "select#stock-variant"],
  ])("on %s saves nothing, not even with one more Enter", async (_name, out, list) => {
    const { c } = await ready(out);
    const select = c.querySelector<HTMLSelectElement>(list)!;
    act(() => select.focus());
    scan("SHOE-BLK-6");
    key("Enter");
    await settle();
    expect(posts()).toHaveLength(0);
    expect(document.activeElement).toBe(select);
  });

  it("on a tick box leaves the quantity as it is and saves nothing", async () => {
    const { c } = await ready(true);
    const tick = choice(c, "This is a loss");
    act(() => tick.focus());
    scan("40012");
    key("Enter");
    await settle();
    expect(qty(c).value).toBe("1");
    expect(posts()).toHaveLength(0);
  });

  it("letters, arrows, Space, Tab and Escape stay the list's own", async () => {
    const { variant } = await ready(false);
    act(() => variant.focus());
    for (const k of ["W", "5", " ", "ArrowDown", "Tab"]) expect(stopped(variant, { key: k })).toBe(false);
    expect(document.activeElement).toBe(variant);
  });

  // Only Quantity leads on to Save. Elsewhere a scan's Enter would do that too, and one more Enter would save what it typed.
  it.each(["#stock-notes", "#stock-source"])("a scan into %s keeps the focus there, so one more Enter saves nothing", async (box) => {
    const { c } = await ready(false);
    const input = c.querySelector<HTMLInputElement>(box)!;
    act(() => input.focus());
    scan("SHOE-BLK-6");
    key("Enter");
    await settle();
    expect(document.activeElement).toBe(input);
    expect(posts()).toHaveLength(0);
  });
});

describe("a refusal after a lost answer that does not prove the first try failed", () => {
  const lost = () => apiError(500, "INTERNAL", "x");
  const busy = () => apiError(503, "BUSY", "Vyom is busy.");
  const refused = (status: number, code: string) => () => apiError(status, code, `Refused: ${code}`);
  const run = async (answers: (() => Response)[], productId: string | null = P.screw) => {
    let calls = 0;
    const made = open({ routes: header({ "POST /stock/out": () => answers[calls++]() }), productId: productId ?? undefined, out: true });
    await settle();
    const { c } = made;
    if (productId === null) {
      scan("SCREW");
      await settle();
    }
    typeInto(qty(c), "1");
    pick(c.querySelector("select#stock-reason")!, R.gift);
    act(() => button(c, "Save stock out").click());
    await settle();
    for (let i = 1; i < answers.length; i++) {
      act(() => button(c, "Try again").click());
      await settle();
    }
    return made;
  };

  it.each([
    [409, "BRANCH_CLOSED"],
    [403, "FORBIDDEN"],
    [403, "BRANCH_NOT_ALLOWED"],
  ])("says so beside the refusal %s %s, also when BUSY came in between", async (status, code) => {
    const { c } = await run([lost, busy, refused(status, code)]);
    expect(c.textContent).toContain(`Refused: ${code}`);
    expect(c.textContent).toContain(DOUBT);
  });

  it("says so after BUSY alone: the API also answers BUSY when the database connection drops while saving", async () => {
    const { c } = await run([busy, refused(409, "BRANCH_CLOSED")]);
    expect(c.textContent).toContain(DOUBT);
  });

  it.each([
    ["not enough stock after a lost answer", [lost, refused(409, "NOT_ENOUGH_STOCK")]],
    ["a refusal of a first try", [refused(409, "BRANCH_CLOSED")]],
  ])("does not say so for %s", async (_name, answers) => {
    const { c } = await run(answers);
    expect(c.textContent).not.toContain(DOUBT);
  });

  it("forgets the lost answer once that line is saved", async () => {
    const { c } = await run([lost, () => SCREW_OK()], null);
    scan("SCREW");
    await settle();
    typeInto(qty(c), "1");
    pick(c.querySelector("select#stock-reason")!, R.gift);
    vi.stubGlobal("fetch", server(header({ "POST /stock/out": refused(409, "BRANCH_CLOSED") })).fetchMock);
    act(() => button(c, "Save stock out").click());
    await settle();
    expect(c.textContent).toContain("Refused: BRANCH_CLOSED");
    expect(c.textContent).not.toContain(DOUBT);
  });

  it("stays through the next refusal and another product, until a line is saved", async () => {
    const ok = () => SCREW_OK();
    const { c } = await run([lost, refused(409, "BRANCH_CLOSED")], null);
    act(() => button(c, "Change product").click());
    expect(c.textContent).toContain(DOUBT);
    scan("SCREW");
    await settle();
    typeInto(qty(c), "1");
    pick(c.querySelector("select#stock-reason")!, R.gift);
    vi.stubGlobal("fetch", server(header({ "POST /stock/out": ok })).fetchMock);
    act(() => button(c, "Save stock out").click());
    await settle();
    expect(c.textContent).toContain("Took out");
    expect(c.textContent).not.toContain(DOUBT);
  });
});

describe("the keys the form leaves alone", () => {
  it("success after Try again takes the frozen message away", async () => {
    let calls = 0;
    const { c } = open({ routes: header({ "POST /stock/in": () => (calls++ === 0 ? down() : SCREW_OK()) }) });
    await settle();
    await screwLine(c);
    key("Enter");
    await settle();
    key("Enter");
    await settle();
    expect(c.textContent).toContain("Added 2 box");
    expect(c.textContent).not.toContain("The connection dropped");
    expect([...c.querySelectorAll("button")].map((b) => b.textContent)).not.toContain("Try again");
  });

  it("an input method's keys pass, with the focus moved nowhere", async () => {
    const { c } = open({ routes: header(), productId: P.screw });
    await settle();
    const save = button(c, "Save stock in");
    act(() => save.focus());
    expect(stopped(save, { key: "a", isComposing: true })).toBe(false);
    expect(document.activeElement).toBe(save);
    act(() => qty(c).focus());
    expect(stopped(qty(c), { key: "Enter", isComposing: true })).toBe(false);
    expect(document.activeElement).toBe(qty(c));
  });

  it("Ctrl and Cmd shortcuts pass through, also on a frozen line", async () => {
    const { c } = open({ routes: header({ "POST /stock/in": () => down() }), productId: P.screw });
    await settle();
    scan("2");
    const save = button(c, "Save stock in");
    for (const mod of ["ctrlKey", "metaKey"]) expect(stopped(save, { key: "c", [mod]: true })).toBe(false);
    expect(document.activeElement).toBe(save);
    key("Enter");
    await settle();
    for (const mod of ["ctrlKey", "metaKey"]) expect(stopped(button(c, "Try again"), { key: "c", [mod]: true })).toBe(false);
  });

  it("a leading Space on a frozen line is left to the button", async () => {
    const { c } = open({ routes: header({ "POST /stock/in": () => down() }), productId: P.screw });
    await settle();
    scan("2");
    key("Enter");
    await settle();
    expect(stopped(button(c, "Try again"), { key: " " })).toBe(false);
  });

  it("a key on a button replaces the quantity instead of being added to it", async () => {
    const { c } = open({ routes: header(), productId: P.screw });
    await settle();
    scan("2");
    expect(document.activeElement).toBe(button(c, "Save stock in"));
    keys("35");
    expect(qty(c).value).toBe("35");
  });
});
