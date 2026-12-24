// @vitest-environment jsdom
// The rules that keep the form simple: a lost answer freezes it, options cannot lose their last value, what a save would
// delete is listed, and every message sits in one place. Each test drives the whole form and looks at the requests.
import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { B2, button, errorFor, typeInto } from "@/test/dom.tsx";
import { NEW_ID, OTHER_ID, PRODUCT_ID, SETTINGS, UNIT_PCS, VARIANT_ID, defaultRoutes, flush, setBranch, staff, type Reply, type Sent } from "@/test/products.tsx";
import { SECOND, checkbox, choose, cleanup, container, control, fill, open, press, q, qa, refused, requests, save, saveButton, sizeProduct, stored, storedVariant, tap, text, valueInput } from "@/test/product-ui.ts";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }), usePathname: () => "/stock" }));
vi.mock("@/lib/image.ts", async (orig) => ({ ...(await orig<typeof import("@/lib/image.ts")>()), shrinkToLimit: vi.fn(async (file: Blob) => file) }));
vi.mock("@/lib/ui-store.ts", async (orig) => ({ ...(await orig<typeof import("@/lib/ui-store.ts")>()), toast: vi.fn() }));

afterEach(cleanup);

const LOST = "The connection dropped, so this may or may not have been saved. Press Try again. It won't be saved twice.";
const CHANGED = "This product was changed by someone else. Reload it, check the details and save again.";
const drop = (): never => {
  throw new TypeError("Failed to fetch");
};
// The first call gets `first`, every later one `then`.
const firstThen = (first: Reply, then: Reply): Reply => {
  let n = 0;
  return (init, url) => {
    const reply = n++ === 0 ? first : then;
    return typeof reply === "function" ? reply(init, url) : reply.clone();
  };
};
const created = () => Response.json({ id: NEW_ID }, { status: 201 });
const saves = (sent: Sent[]) => sent.filter((s) => s.method !== "GET");
const fillNew = () => {
  fill("Name", "Tea");
  fill("Selling price (including GST)", "180");
  choose("GST", "5.00");
  choose("Unit", UNIT_PCS);
};
const go = async () => {
  await save();
  await flush();
};
const press$ = async (label: string) => {
  await tap(button(container(), label));
  await flush();
};
const has = (label: string) => [...container().querySelectorAll("button")].some((b) => b.textContent?.trim() === label || b.getAttribute("aria-label") === label);
const count = (needle: string) => text().split(needle).length - 1;
const cardNames = () => qa<HTMLElement>('[role="group"][aria-labelledby]').map((g) => document.getElementById(g.getAttribute("aria-labelledby")!)!.textContent);
const addValueTo = async (option: string, value: string) => {
  typeInto(valueInput(option), value);
  await press(valueInput(option), "Enter");
};
const addSize = async (...values: string[]) => {
  await tap(control("Comes in sizes, colours or other options"));
  await press$("Add option");
  typeInto(q<HTMLInputElement>('input[id^="option-name-"]')!, "Size");
  for (const value of values) await addValueTo("Size", value);
};
const sentVariants = (sent: Sent[]) => saves(sent).at(-1)!.body!.variants as Record<string, unknown>[];
const two = (over: Record<string, unknown> = {}) => sizeProduct([storedVariant({ optionValues: ["M"], barcode: "11" }), storedVariant({ id: SECOND, optionValues: ["L"], barcode: "22", ...over })]);
const sizeColour = () =>
  stored({
    optionNames: ["Size", "Colour"],
    variants: [storedVariant({ optionValues: ["M", "Red"] }), storedVariant({ id: SECOND, optionValues: ["M", "Blue"], price: "200.00" })],
  });
const stocked = { stock: { packs: "3", loose: "0" }, status: "ok" as const };

describe("S50 a lost answer freezes the form", () => {
  it("takes no change, and Try again sends exactly the same create; 201 means saved", async () => {
    const onDone = vi.fn();
    const onClose = vi.fn();
    const { sent } = await open({ ...defaultRoutes(), "POST /products": firstThen(drop, created) }, { onDone, onClose });
    fillNew();
    await go();
    expect(text()).toContain(LOST);
    expect(document.activeElement?.textContent).toBe(LOST);
    expect((control("Name") as HTMLInputElement).readOnly).toBe(true);
    expect(control("Unit").getAttribute("aria-disabled")).toBe("true");
    expect(control("Comes in sizes, colours or other options").getAttribute("aria-disabled")).toBe("true");
    expect(saveButton().getAttribute("aria-disabled")).toBe("true");
    fill("Name", "Coffee");
    await tap(control("Comes in sizes, colours or other options"));
    await tap(button(container(), "Add detail"));
    expect((control("Name") as HTMLInputElement).value).toBe("Tea");
    expect((control("Comes in sizes, colours or other options") as HTMLInputElement).checked).toBe(false);
    expect(q("#detail-label-0")).toBeNull();
    await go();
    expect(saves(sent)).toHaveLength(1);
    await press$("Try again");
    const [first, second] = saves(sent);
    expect(second).toEqual(first);
    expect(sent.at(-1)).toBe(second);
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("Try again pressed twice sends once, and so does Add product", async () => {
    const { sent } = await open({ ...defaultRoutes(), "POST /products": firstThen(drop, created) });
    fillNew();
    await act(async () => {
      saveButton().click();
      saveButton().click();
    });
    await flush();
    expect(saves(sent)).toHaveLength(1);
    await act(async () => {
      button(container(), "Try again").click();
      button(container(), "Try again").click();
    });
    await flush();
    expect(saves(sent)).toHaveLength(2);
  });

  it("treats BUSY the same way", async () => {
    const { sent } = await open({ ...defaultRoutes(), "POST /products": firstThen(refused(503, "BUSY", "Vyom is busy right now."), created) });
    fillNew();
    await go();
    expect(text()).toContain(LOST);
    await press$("Try again");
    expect(saves(sent)[1]).toEqual(saves(sent)[0]);
  });

  it("a refusal unfreezes the form, and the next create has a new key", async () => {
    const taken = refused(409, "PRODUCT_NAME_TAKEN", "A product with that name already exists. Open it, or choose another name.");
    const replies = [drop, taken, created];
    let n = 0;
    const { sent } = await open({ ...defaultRoutes(), "POST /products": (init, url) => ((r) => (typeof r === "function" ? r(init, url) : r.clone()))(replies[n++]! as Reply) });
    fillNew();
    await go();
    await press$("Try again");
    expect(text()).not.toContain(LOST);
    expect((control("Name") as HTMLInputElement).readOnly).toBe(false);
    expect(errorFor(control("Name"))).toContain("already exists");
    fill("Name", "Green tea");
    await go();
    const keys = saves(sent).map((s) => s.body!.requestKey);
    expect(keys[1]).toBe(keys[0]);
    expect(keys[2]).not.toBe(keys[0]);
  });

  it("goes on to the photo after the retried create", async () => {
    const { sent } = await open({ ...defaultRoutes(), "POST /products": firstThen(drop, created), "PUT /products/:id/photo": new Response(null, { status: 204 }) });
    fillNew();
    const input = q<HTMLInputElement>("#product-photo")!;
    Object.defineProperty(input, "files", { value: [new File(["x"], "tea.webp", { type: "image/webp" })], configurable: true });
    await act(async () => input.dispatchEvent(new Event("change", { bubbles: true })));
    await flush();
    await go();
    await press$("Try again");
    expect(requests(saves(sent))).toEqual(["POST /products", "POST /products", `PUT /products/${NEW_ID}/photo`]);
  });

  const lostEdit = async (after: ReturnType<typeof stored>, onDone = vi.fn()) => {
    const before = stored({ variants: [storedVariant()] });
    const routes = { ...defaultRoutes(before), "GET /products/:id": firstThen(Response.json(before), Response.json(after)), "PUT /products/:id": firstThen(drop, refused(409, "PRODUCT_CHANGED", CHANGED)) };
    const { sent } = await open(routes, { productId: PRODUCT_ID, onDone });
    fill("Selling price (including GST)", "190");
    fill("Cost price", "120");
    await go();
    await press$("Try again");
    return { sent, onDone };
  };

  it("an edit that was saved: PRODUCT_CHANGED, one read, equal, done", async () => {
    const { sent, onDone } = await lostEdit(stored({ version: 5, variants: [storedVariant({ price: "190.00", costPrice: "120.00" })] }));
    expect(saves(sent)[1]).toEqual(saves(sent)[0]);
    expect(saves(sent)[0]!.body!.version).toBe(4);
    expect(sent.filter((s) => s.method === "GET" && s.path === `/products/${PRODUCT_ID}`)).toHaveLength(2);
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it("an edit that was not: the normal conflict, and Save stays off", async () => {
    const { sent, onDone } = await lostEdit(stored({ version: 5, variants: [storedVariant({ price: "190.00", costPrice: "121.00" })] }));
    expect(text()).toContain(CHANGED);
    expect(text()).not.toContain(LOST);
    expect(has("Try again")).toBe(false);
    expect(has("Reload the product")).toBe(true);
    await go();
    expect(saves(sent)).toHaveLength(2);
    expect(onDone).not.toHaveBeenCalled();
  });

  it("an edit whose first try never arrived: Try again gets 204, done", async () => {
    const onDone = vi.fn();
    const routes = { ...defaultRoutes(stored({ variants: [storedVariant()] })), "PUT /products/:id": firstThen(drop, new Response(null, { status: 204 })) };
    const { sent } = await open(routes, { productId: PRODUCT_ID, onDone });
    fill("Selling price (including GST)", "190");
    await go();
    await press$("Try again");
    expect(saves(sent)).toHaveLength(2);
    expect(saves(sent)[1]).toEqual(saves(sent)[0]);
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it("stays frozen when the read after PRODUCT_CHANGED is lost too", async () => {
    const before = stored({ variants: [storedVariant()] });
    const routes = { ...defaultRoutes(before), "GET /products/:id": firstThen(Response.json(before), drop), "PUT /products/:id": refused(409, "PRODUCT_CHANGED", CHANGED) };
    await open(routes, { productId: PRODUCT_ID });
    fill("Name", "Tea 2");
    await go();
    expect(text()).toContain(LOST);
    expect(has("Try again")).toBe(true);
    expect((control("Name") as HTMLInputElement).readOnly).toBe(true);
  });

  it("closing asks first, then has the list read again", async () => {
    const onDone = vi.fn();
    const onClose = vi.fn();
    const { sent } = await open({ ...defaultRoutes(), "POST /products": drop }, { onDone, onClose });
    fillNew();
    await go();
    await press$("Cancel");
    expect(text()).toContain("Your last save may have gone through. Close and check the product before you enter it again.");
    await press$("Keep open");
    expect(onClose).not.toHaveBeenCalled();
    // The header's X only asks again; the button that says Close closes.
    await press$("Close");
    expect(onClose).not.toHaveBeenCalled();
    await tap([...container().querySelectorAll("button")].find((b) => b.textContent === "Close")!);
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(saves(sent)).toHaveLength(1);
  });
});

describe("S51 options", () => {
  it("the last value of an option has no remove button; a removed value typed again comes back with its row", async () => {
    const { sent } = await open(defaultRoutes(two()), { productId: PRODUCT_ID });
    await press$("Remove value L of Size");
    expect(has("Remove value M of Size")).toBe(false);
    expect(has("Remove option Size")).toBe(true);
    await addValueTo("Size", " l ");
    fill("Name", "Tea 2");
    await go();
    expect(sentVariants(sent)).toMatchObject([{ id: VARIANT_ID, optionValues: ["M"] }, { id: SECOND, optionValues: ["L"], barcode: "22" }]);
  });

  it("an option without a value changes nothing, and saving says so once, at that option", async () => {
    const { sent } = await open(defaultRoutes());
    fillNew();
    await tap(control("Comes in sizes, colours or other options"));
    await press$("Add option");
    expect(has("Remove combination")).toBe(false);
    expect((control("Selling price (including GST)") as HTMLInputElement).value).toBe("180");
    await go();
    expect(saves(sent)).toHaveLength(0);
    expect(count("Finish the options: every option needs a name and at least one value.")).toBe(1);
    expect(text()).not.toContain("option name.");
    expect(text()).not.toContain("Please check the highlighted fields");
    const name = q<HTMLInputElement>('input[id^="option-name-"]')!;
    expect(document.activeElement).toBe(name);
    typeInto(name, "Size");
    await addValueTo("Size", "M");
    expect(text()).not.toContain("Finish the options");
    expect(text()).not.toContain("Please check the highlighted fields");
  });

  it("an unfinished option on a stored product is not saved, and says why", async () => {
    const { sent } = await open(defaultRoutes(stored({ variants: [storedVariant()] })), { productId: PRODUCT_ID });
    await tap(control("Comes in sizes, colours or other options"));
    await press$("Add option");
    await go();
    expect(saves(sent)).toHaveLength(0);
    expect(count("Finish the options")).toBe(1);
  });

  it("Remove option keeps the row that has stock, wherever it stands", async () => {
    const product = sizeColour();
    product.variants[1] = storedVariant({ id: SECOND, optionValues: ["M", "Blue"], price: "200.00", ...stocked });
    const { sent } = await open(defaultRoutes(product), { productId: PRODUCT_ID });
    await press$("Remove option Colour");
    await go();
    expect(sentVariants(sent)).toMatchObject([{ id: SECOND, optionValues: ["M"], price: "200.00" }]);
    expect(sentVariants(sent)).toHaveLength(1);
  });

  it("an option with values but no name has only the one message", async () => {
    const { sent } = await open(defaultRoutes(two()), { productId: PRODUCT_ID });
    typeInto(q<HTMLInputElement>('input[id^="option-name-"]')!, "");
    await go();
    expect(saves(sent)).toHaveLength(0);
    expect(count("Finish the options")).toBe(1);
    expect(text()).not.toContain("option name.");
    expect(document.activeElement).toBe(q('input[id^="option-name-"]'));
  });

  it("Remove option lists the stored rows it leaves out, and typing never brings them back", async () => {
    const { sent } = await open(defaultRoutes(sizeColour()), { productId: PRODUCT_ID });
    await press$("Remove option Colour");
    expect(q('[aria-labelledby="deleted-title"]')!.textContent).toContain("M / Blue");
    expect(has("Add back M / Blue")).toBe(false);
    await press$("Add option");
    typeInto(qa<HTMLInputElement>('input[id^="option-name-"]')[1]!, "Colour");
    await addValueTo("Colour", "Blue");
    await go();
    expect(sentVariants(sent)).toMatchObject([{ id: VARIANT_ID, optionValues: ["M", "Blue"], price: "180.00" }]);
    expect(sentVariants(sent)).toHaveLength(1);
  });

  it("lists every stored row a save would delete just above the buttons, with the stock, and adds back a removed one", async () => {
    const { sent } = await open(defaultRoutes(two(stocked)), { productId: PRODUCT_ID });
    await press$("Remove combination L");
    const list = () => q<HTMLElement>('[aria-labelledby="deleted-title"]');
    expect(list()!.textContent).toContain("Will be deleted when you save");
    expect(list()!.textContent).toContain("L (has stock)");
    expect(list()!.textContent).toContain("Take out the stock first.");
    expect(list()!.nextElementSibling?.contains(saveButton())).toBe(true);
    await press$("Add back L");
    expect(list()).toBeNull();
    await press$("Remove value L of Size");
    expect(list()!.textContent).toContain("L (has stock)");
    expect(has("Add back L")).toBe(false);
    await go();
    expect(sentVariants(sent).map((v) => v.id)).toEqual([VARIANT_ID]);
  });

  it("a product that already had options never offers to move stock", async () => {
    await open(defaultRoutes(two(stocked)), { productId: PRODUCT_ID });
    expect(text()).not.toContain("The stock you have now stays with");
    expect(has("Keep the stock here: M")).toBe(false);
  });

  it("a plain product with stock says above the cards which combination keeps it", async () => {
    const { sent } = await open(defaultRoutes(stored({ variants: [storedVariant(stocked)] })), { productId: PRODUCT_ID });
    await addSize("M", "L");
    expect(text()).toContain("The stock you have now stays with M.");
    await press$("Keep the stock here: L");
    expect(text()).toContain("The stock you have now stays with L.");
    await go();
    expect(sentVariants(sent)).toMatchObject([{ optionValues: ["M"] }, { optionValues: ["L"], id: VARIANT_ID }]);
    expect(sentVariants(sent)[0]).not.toHaveProperty("id");
  });

  it("a sparse product from an import is edited and saved: only the rows sent count against 100", async () => {
    const variants = Array.from({ length: 11 }, (_, i) => storedVariant({ id: `${String(i).padStart(8, "0")}-1111-4111-8111-111111111111`, optionValues: [`S${i}`, `C${i}`] }));
    const { sent } = await open(defaultRoutes(stored({ optionNames: ["Size", "Colour"], variants })), { productId: PRODUCT_ID });
    await addValueTo("Size", "New");
    fill("Name", "Tea 2");
    await go();
    expect(sentVariants(sent).length).toBe(22);
    expect(text()).not.toContain("up to 100 variants");
  }, 20_000);
});

describe("I6 packs unticked", () => {
  const packed = (optionNames: string[]) =>
    stored({ packSize: "100", pieceUnitId: UNIT_PCS, optionNames, variants: [storedVariant({ optionValues: optionNames.map(() => "M"), piecePrice: "12.00" })] });

  it.each([[[]], [["Size"]]])("shows no piece price anywhere, though the shop has packs off (options %j)", async (names) => {
    const { sent } = await open({ ...defaultRoutes(packed(names)), "GET /shop/settings": Response.json({ ...SETTINGS, usesPacks: false }) }, { productId: PRODUCT_ID });
    await tap(checkbox("Sold in packs and by the piece"));
    expect(qa('input[id^="piece-price-"]')).toHaveLength(0);
    await tap(checkbox("Sold in packs and by the piece"));
    expect((control("Pack size") as HTMLInputElement).value).toBe("100");
    await tap(checkbox("Sold in packs and by the piece"));
    await go();
    expect(saves(sent)[0]!.body).toMatchObject({ packSize: null, pieceUnitId: null, variants: [{ piecePrice: null }] });
  });

  it("gives the piece price on a card the same hint as the plain one", async () => {
    await open(defaultRoutes(packed(["Size"])), { productId: PRODUCT_ID });
    const input = q<HTMLInputElement>('input[id^="piece-price-"]')!;
    expect(document.getElementById(`${input.id}-hint`)?.textContent).toBe("Leave empty to divide the pack price by the pieces in it.");
  });
});

describe("I9 every request shows its error and can be repeated", () => {
  it("Open it", async () => {
    const taken = refused(409, "PRODUCT_NAME_TAKEN", "A product with that name already exists. Open it, or choose another name.");
    const list = Response.json({ total: 1, items: [{ id: OTHER_ID, name: "Tea" }] });
    const routes = { ...defaultRoutes(), "POST /products": taken, "GET /products": list, "GET /products/:id": firstThen(drop, Response.json(stored({ id: OTHER_ID, variants: [storedVariant()] }))) };
    const { sent } = await open(routes);
    fillNew();
    await go();
    await press$("Open the existing product");
    await press$("Open it");
    expect(text()).toContain("Something went wrong");
    await press$("Open it");
    expect(text()).toContain("You are now editing the existing product.");
    expect(sent.filter((s) => s.path === `/products/${OTHER_ID}`)).toHaveLength(2);
  });

  it("Reload the product asks first", async () => {
    const before = stored({ variants: [storedVariant()] });
    const routes = { ...defaultRoutes(before), "GET /products/:id": firstThen(Response.json(before), Response.json(stored({ version: 9, name: "Theirs", variants: [storedVariant()] }))), "PUT /products/:id": refused(409, "PRODUCT_CHANGED", CHANGED) };
    const { sent } = await open(routes, { productId: PRODUCT_ID });
    fill("Name", "Mine");
    await go();
    const reads = () => sent.filter((s) => s.path === `/products/${PRODUCT_ID}` && s.method === "GET").length;
    const before2 = reads();
    await press$("Reload the product");
    expect(text()).toContain("Reload the product? What you typed will be dropped.");
    await press$("Keep editing");
    expect(reads()).toBe(before2);
    expect((control("Name") as HTMLInputElement).value).toBe("Mine");
    await press$("Reload the product");
    await press$("Reload");
    expect((control("Name") as HTMLInputElement).value).toBe("Theirs");
    expect(text()).not.toContain(CHANGED);
  });
});

describe("one error, one place", () => {

  const GENERIC = "That barcode belongs to another product. Check the barcode, or remove it from that product first.";
  const named = (code: string) => `The barcode ${code} belongs to another product. Check it, or remove it from that product first.`;
  const barcodes = () => qa<HTMLInputElement>('input[id^="barcode-"]');
  const refusedBarcode = async (message: string, typed: [string, string]) => {
    await open({ ...defaultRoutes(two()), "PUT /products/:id": refused(409, "BARCODE_TAKEN", message) }, { productId: PRODUCT_ID });
    barcodes().forEach((input, i) => typeInto(input, typed[i]!));
    await go();
    expect(count(message)).toBe(1);
  };

  it("a barcode the API refuses is shown once, beside its row, until it changes", async () => {
    await refusedBarcode(named("33"), ["11", "33"]);
    const second = barcodes()[1]!;
    expect(errorFor(second)).toBe(named("33"));
    expect(document.activeElement).toBe(second);
    typeInto(second, "34");
    await flush();
    expect(count(named("33"))).toBe(0);
  });

  it("when two barcodes changed, the named one's row gets the message", async () => {
    await refusedBarcode(named("91"), ["90", "91"]);
    expect(errorFor(barcodes()[1]!)).toBe(named("91"));
    expect(errorFor(barcodes()[0]!)).toBeUndefined();
  });

  it("a barcode refusal that names none of the rows is shown above the buttons", async () => {
    await refusedBarcode(GENERIC, ["11", "33"]);
    expect(barcodes().map(errorFor)).toEqual([undefined, undefined]);
  });

  it("stock that cannot be deleted is shown once", async () => {
    const held = "M still has stock at Main. Take it out with Stock out first.";
    await open({ ...defaultRoutes(two(stocked)), "PUT /products/:id": refused(409, "HAS_STOCK", held) }, { productId: PRODUCT_ID });
    await press$("Remove combination L");
    await go();
    expect(count(held)).toBe(1);
  });

  it("a refusal shown above the buttons goes when what it was about changes", async () => {
    const held = "M still has stock at Main. Take it out with Stock out first.";
    await open({ ...defaultRoutes(two(stocked)), "PUT /products/:id": refused(409, "HAS_STOCK", held) }, { productId: PRODUCT_ID });
    await press$("Remove combination L");
    await go();
    await press$("Add back L");
    expect(count(held)).toBe(0);
  });

  it("a refused unit or pack change is forgotten when the pack fields change", async () => {
    const held = "Can't change the pack size while there is stock at Main. Take it out with Stock out first.";
    const packed = stored({ packSize: "100", pieceUnitId: UNIT_PCS, variants: [storedVariant()] });
    await open({ ...defaultRoutes(packed), "PUT /products/:id": refused(409, "HAS_STOCK", held) }, { productId: PRODUCT_ID });
    fill("Pack size", "50");
    await go();
    expect(errorFor(control("Unit"))).toBe(held);
    fill("Pack size", "100");
    await flush();
    expect(count(held)).toBe(0);
  });

  it("the photo message goes when the picture it was about is dropped", async () => {
    const routes = { ...defaultRoutes(stored({ photoVersion: "1", variants: [storedVariant()] })), "PUT /products/:id/photo": refused(400, "VALIDATION", "No room.") };
    await open(routes, { productId: PRODUCT_ID });
    const input = q<HTMLInputElement>("#product-photo")!;
    Object.defineProperty(input, "files", { value: [new File(["x"], "tea.webp", { type: "image/webp" })], configurable: true });
    await act(async () => input.dispatchEvent(new Event("change", { bubbles: true })));
    await flush();
    await go();
    expect(text()).toContain("Product saved, but not the photo.");
    await press$("Remove photo");
    expect(text()).not.toContain("Product saved, but not the photo.");
  });

  it("the message about an unfinished option moves on to the next unfinished one", async () => {
    await open(defaultRoutes());
    fillNew();
    await tap(control("Comes in sizes, colours or other options"));
    await press$("Add option");
    await press$("Add option");
    await go();
    const names = () => qa<HTMLInputElement>('input[id^="option-name-"]');
    typeInto(names()[0]!, "Size");
    const first = () => qa<HTMLInputElement>('input[id^="add-"]')[0]!;
    typeInto(first(), "M");
    await press(first(), "Enter");
    expect(names()[1]!.getAttribute("aria-invalid")).toBe("true");
    expect(count("Finish the options")).toBe(1);
  });

  it("each problem goes when its cause does, and the others stay", async () => {
    await open(defaultRoutes(two()), { productId: PRODUCT_ID });
    const barcodes = () => qa<HTMLInputElement>('input[id^="barcode-"]');
    typeInto(barcodes()[1]!, "11");
    fill("Name", "");
    await go();
    expect(errorFor(barcodes()[1]!)).toBe("Two variants have the same barcode. Give each variant its own.");
    typeInto(barcodes()[1]!, "22");
    await flush();
    expect(errorFor(barcodes()[1]!)).toBeUndefined();
    expect(errorFor(control("Name"))).toBe("Please enter a product name.");
    fill("Name", "Tea");
    await flush();
    expect(text()).not.toContain("Please check the highlighted fields");
  });
});

describe("opening stock in a branch that closes while the form is open", () => {
  it("keeps the text, says beside it that it can't be added, and sends nothing until it is cleared", async () => {
    const { sent } = await open(defaultRoutes(), { me: staff(["items.create", "stock.view", "stock.in"]) });
    fillNew();
    fill("Opening stock", "4");
    await act(async () => setBranch(B2, staff([]).shop.id));
    const closed = "Opening stock can't be added in Annex, because it is closed. Clear it, or switch to an open branch.";
    expect((control("Opening stock") as HTMLInputElement).value).toBe("4");
    expect(errorFor(control("Opening stock"))).toBe(closed);
    await go();
    expect(saves(sent)).toHaveLength(0);
    expect(document.activeElement).toBe(control("Opening stock"));
    expect(count(closed)).toBe(1);
    fill("Opening stock", "");
    await flush();
    await go();
    expect(saves(sent)[0]!.body!.variants).toEqual([expect.not.objectContaining({ openingQty: expect.anything() })]);
    expect(saves(sent)[0]!.headers["x-branch-id"]).toBe(B2);
  });
});

describe("after a failed photo", () => {
  it("says only that, with nothing appended", async () => {
    const routes = { ...defaultRoutes(stored({ photoVersion: "1", variants: [storedVariant()] })), "DELETE /products/:id/photo": refused(400, "VALIDATION", "No room.") };
    await open(routes, { productId: PRODUCT_ID });
    await press$("Remove photo");
    await go();
    expect(q('[role="alert"]')!.textContent).toBe("Product saved, but not the photo. Press Save changes to try the photo again.");
  });
});

describe("round 1: what must stay true", () => {
  it("has the agreed headings and hints", async () => {
    await open(defaultRoutes(two()), { productId: PRODUCT_ID });
    for (const words of ["Set for all combinations", "Apply to all", "Low stock warning at", "Leave empty to use the shop's usual level (5).", "PNG, JPEG or WebP. Large photos are made smaller for you."])
      expect(text()).toContain(words);
  });

  it("says which one combination stays when options are turned off", async () => {
    await open(defaultRoutes(two(stocked)), { productId: PRODUCT_ID });
    await tap(control("Comes in sizes, colours or other options"));
    await flush();
    expect(text()).toContain("Only one combination will be kept: L. The others will be deleted. Take out their stock first.");
  });

  it("shows a neutral picture icon while there is no photo and no name", async () => {
    await open(defaultRoutes(), {});
    expect(q<Element>("svg.lucide-image")).toBeTruthy();
    fill("Name", "Tea");
    expect(q<Element>("svg.lucide-image")).toBeNull();
  });

  it("adds a value left in the box when the box is left", async () => {
    await open(defaultRoutes(two()), { productId: PRODUCT_ID });
    typeInto(valueInput("Size"), "XL");
    await act(async () => valueInput("Size").dispatchEvent(new FocusEvent("focusout", { bubbles: true })));
    expect(cardNames()).toEqual(["M", "L", "XL"]);
  });

  it("adds a value left in the box before saving", async () => {
    const { sent } = await open(defaultRoutes(two()), { productId: PRODUCT_ID });
    typeInto(valueInput("Size"), "XL");
    await go();
    expect(sentVariants(sent).map((v) => v.optionValues)).toEqual([["M"], ["L"], ["XL"]]);
  });

  it("keeps a row's error with its row when another row goes", async () => {
    const { sent } = await open(defaultRoutes(two()), { productId: PRODUCT_ID });
    typeInto(qa('input[id^="price-"]')[1]!, "abc");
    await go();
    const message = errorFor(qa('input[id^="price-"]')[1]!);
    expect(message).toBeTruthy();
    await press$("Remove combination M");
    expect(errorFor(qa('input[id^="price-"]')[0]!)).toBe(message);
    expect(saves(sent)).toHaveLength(0);
  });
});

describe("clean-up", () => {
  const full = () => sizeProduct(Array.from({ length: 99 }, (_, i) => storedVariant({ id: `${String(i).padStart(8, "0")}-1111-4111-8111-111111111111`, optionValues: [`S${i}`] })));
  const TOO_MANY = "A product can have up to 100 variants.";

  it.each(["a stored", "a new"])("says why when %s combination can't be added back at 100 rows", async (kind) => {
    await open(defaultRoutes(full()), { productId: PRODUCT_ID });
    if (kind === "a stored") {
      await addValueTo("Size", "X");
      await press$("Remove combination S0");
      await addValueTo("Size", "Y");
      await press$("Add back S0");
    } else {
      await addValueTo("Size", "X");
      await press$("Remove combination X");
      await addValueTo("Size", "Y");
      await press$("Add back X");
    }
    expect(count(TOO_MANY)).toBe(1);
    expect(cardNames()).toHaveLength(100);
  }, 30_000);

  const refusedRename = async () => {
    await open(defaultRoutes(two()), { productId: PRODUCT_ID });
    const first = q('input[aria-label="Value 1 of Size"]')!;
    typeInto(first, "l");
    await press(first, "Enter");
    expect(count("written two ways")).toBe(1);
    return first;
  };
  const leave = (el: Element) => act(async () => el.dispatchEvent(new FocusEvent("focusout", { bubbles: true })));

  it("drops a refused rename's message when the box, its old text back, is left", async () => {
    await leave(await refusedRename());
    expect(count("written two ways")).toBe(0);
  });
  it("drops it when a value is typed in again", async () => {
    typeInto(await refusedRename(), "N");
    await flush();
    expect(count("written two ways")).toBe(0);
  });
  it("drops it when a value is removed", async () => {
    await refusedRename();
    await press$("Remove value L of Size");
    expect(count("written two ways")).toBe(0);
  });

  const failedOpen = async () => {
    const taken = refused(409, "PRODUCT_NAME_TAKEN", "A product with that name already exists. Open it, or choose another name.");
    const list = Response.json({ total: 1, items: [{ id: OTHER_ID, name: "Tea" }] });
    await open({ ...defaultRoutes(), "POST /products": taken, "GET /products": list, "GET /products/:id": drop });
    fillNew();
    await go();
    await press$("Open the existing product");
    await press$("Open it");
    expect(text()).toContain("Something went wrong");
  };
  it("drops the message of a failed Open it after Keep editing", async () => {
    await failedOpen();
    await press$("Keep editing");
    expect(text()).not.toContain("Something went wrong");
  });
  it("drops it when the name changes", async () => {
    await failedOpen();
    fill("Name", "Coffee");
    await flush();
    expect(text()).not.toContain("Something went wrong");
  });

  const focused = () => document.activeElement as HTMLElement;
  it("returns focus to where the question was asked from after Keep editing", async () => {
    await open(defaultRoutes(), {});
    fill("Name", "Tea");
    const cancel = button(container(), "Cancel");
    cancel.focus();
    await tap(cancel);
    await press$("Keep editing");
    expect(focused()).toBe(cancel);
  });

  it("returns focus to Cancel after Keep editing when nothing had the focus, as after a tap in Safari", async () => {
    await open(defaultRoutes(sizeProduct([storedVariant({ optionValues: ["S"] })])), { productId: PRODUCT_ID });
    fill("Name", "Mine");
    focused().blur();
    await tap(button(container(), "Cancel"));
    await press$("Keep editing");
    expect(focused()).toBe(button(container(), "Cancel"));
  });

  it("moves focus to the next value, else the add box, when a value is removed", async () => {
    await open(defaultRoutes(sizeProduct(["S", "M", "L"].map((v, i) => storedVariant({ id: `${i}1111111-1111-4111-8111-111111111111`, optionValues: [v] })))), { productId: PRODUCT_ID });
    await press$("Remove value S of Size");
    expect((focused() as HTMLInputElement).value).toBe("M");
    await press$("Remove value L of Size");
    expect(focused()).toBe(valueInput("Size"));
  });

  it("moves focus to the next option, else Add option, when an option is removed", async () => {
    await open(defaultRoutes(sizeColour()), { productId: PRODUCT_ID });
    await press$("Remove option Size");
    expect((focused() as HTMLInputElement).value).toBe("Colour");
    await press$("Remove option Colour");
    expect(focused().textContent).toBe("Add option");
  });

  it("moves focus to the card's heading after Keep the stock here", async () => {
    await open(defaultRoutes(stored({ variants: [storedVariant(stocked)] })), { productId: PRODUCT_ID });
    await addSize("M", "L");
    await press$("Keep the stock here: L");
    expect(focused().textContent).toBe("L");
  });
});
