// @vitest-environment jsdom
import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { button, typeInto } from "@/test/dom.tsx";
import { NEW_ID, PRODUCT_ID, SETTINGS, UNIT_PCS, VARIANT_ID, defaultRoutes, flush, staff } from "@/test/products.tsx";
import { NO_COST, SECOND, checkbox, choose, cleanup, container, control, fill, open, press, q, qa, refused, requests, save, saveButton, sizeProduct, stored, storedVariant, tap, text, valueInput } from "@/test/product-ui.ts";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }), usePathname: () => "/stock" }));
vi.mock("@/lib/image.ts", async (orig) => ({ ...(await orig<typeof import("@/lib/image.ts")>()), shrinkToLimit: vi.fn(async (file: Blob) => file) }));
vi.mock("@/lib/ui-store.ts", async (orig) => ({ ...(await orig<typeof import("@/lib/ui-store.ts")>()), toast: vi.fn() }));

afterEach(cleanup);

describe("C1 options can be ticked on a new product", () => {
  it("keeps the typed price, and saves the product with its option and that price", async () => {
    const { sent } = await open(defaultRoutes());
    fill("Name", "Tea");
    fill("Selling price (including GST)", "180");
    await tap(control("Comes in sizes, colours or other options"));
    await flush();
    await tap(button(container(), "Add option"));
    typeInto(q<HTMLInputElement>('input[aria-label="Option name"], input[id^="option-name-"]')!, "Size");
    typeInto(valueInput("Size"), "M");
    await press(valueInput("Size"), "Enter");
    choose("GST", "5.00");
    choose("Unit", UNIT_PCS);
    await save();
    await flush();
    const post = sent.find((s) => s.method === "POST");
    expect(post?.body).toMatchObject({ optionNames: ["Size"], variants: [{ optionValues: ["M"], price: "180" }] });
  });
});

describe("C2 a cost-only edit is saved", () => {
  it("sends the new cost in the update", async () => {
    const { sent } = await open(defaultRoutes(stored({ variants: [storedVariant()] })), { productId: PRODUCT_ID });
    require("node:fs").writeFileSync("/private/tmp/claude-501/s/595829403374/scratchpad/t14/dom2.txt", container().innerHTML.slice(0, 3000) + "\nLOAD:" + text().slice(0, 300));
    fill("Cost price", "120");
    await save();
    await flush();
    expect(sent.find((s) => s.method === "PUT")?.body).toMatchObject({ version: 4, variants: [{ costPrice: "120", price: "180.00" }] });
  });
});

describe("C3 after a conflict, Save sends nothing until the product is reloaded", () => {
  it("shows the conflict above the buttons, keeps the typed text, and blocks Save", async () => {
    let reads = 0;
    const routes = defaultRoutes(stored({ variants: [storedVariant()] }));
    routes["GET /products/:id"] = () => Response.json(reads++ === 0 ? stored({ variants: [storedVariant()] }) : stored({ version: 5, variants: [storedVariant({ price: "200.00" })] }));
    routes["PUT /products/:id"] = refused(409, "PRODUCT_CHANGED", "This product was changed by someone else. Reload it, check the details and save again.");
    const { sent } = await open(routes, { productId: PRODUCT_ID });
    fill("Name", "Tea 2");
    await save();
    await flush();
    expect(text()).toContain("This product was changed by someone else");
    expect(document.activeElement?.getAttribute("role")).toBe("alert");
    expect(control("Name").value).toBe("Tea 2");
    expect(saveButton().getAttribute("aria-disabled")).toBe("true");
    await save();
    await flush();
    expect(requests(sent.filter((s) => s.method === "PUT"))).toHaveLength(1);
  });
});

describe("C4 after a failed photo, the next Save sends one photo and no product update", () => {
  it("sends only the photo the second time", async () => {
    let photoTries = 0;
    const routes = defaultRoutes(stored({ variants: [storedVariant()] }));
    routes["PUT /products/:id/photo"] = () => (photoTries++ === 0 ? refused(400, "PHOTO_INVALID", "Please use a PNG, JPEG or WebP picture of 100 KB or less.") : new Response(null, { status: 204 }));
    const { sent } = await open(routes, { productId: PRODUCT_ID });
    fill("Name", "Tea 2");
    const input = q<HTMLInputElement>("#product-photo")!;
    Object.defineProperty(input, "files", { value: [new File(["x"], "tea.webp", { type: "image/webp" })], configurable: true });
    await act(async () => input.dispatchEvent(new Event("change", { bubbles: true })));
    await flush();
    await save();
    await flush();
    expect(text()).toContain("Product saved, but not the photo. Press Save changes to try the photo again.");
    sent.length = 0;
    await save();
    await flush();
    expect(requests(sent)).toEqual([`PUT /products/${PRODUCT_ID}/photo`]);
  });
});

describe("C5 Enter in a barcode box moves to the next field to type in", () => {
  it("never lands on a Remove button and never saves", async () => {
    const routes = { ...defaultRoutes(sizeProduct([storedVariant({ optionValues: ["M"] }), storedVariant({ id: SECOND, optionValues: ["L"] })])), "GET /shop/settings": Response.json({ ...SETTINGS, usesPacks: false }) };
    const { sent } = await open(routes, { productId: PRODUCT_ID, me: staff([...NO_COST]) });
    const barcode = qa<HTMLInputElement>('input[id^="barcode-"]')[0]!;
    barcode.focus();
    await press(barcode, "Enter");
    const next = document.activeElement as HTMLElement;
    expect(next.tagName).toBe("INPUT");
    expect(next).not.toBe(barcode);
    expect(next.getAttribute("aria-label")?.startsWith("Remove")).not.toBe(true);
    expect(sent.some((s) => s.method === "PUT" || s.method === "POST")).toBe(false);
  });
});

describe("C6 options turned on for a product with stock", () => {
  it("names the combination that keeps the stock, and offers 'Keep the stock here' on the others", async () => {
    await open(defaultRoutes(stored({ variants: [storedVariant({ stock: { packs: "4", loose: "0" }, status: "ok" })] })), { productId: PRODUCT_ID });
    await tap(control("Comes in sizes, colours or other options"));
    await flush();
    await tap(button(container(), "Add option"));
    typeInto(q<HTMLInputElement>('input[id^="option-name-"]')!, "Size");
    typeInto(valueInput("Size"), "M");
    await press(valueInput("Size"), "Enter");
    typeInto(valueInput("Size"), "L");
    await press(valueInput("Size"), "Enter");
    const groups = qa<HTMLElement>('[role="group"]');
    const m = groups.find((c) => c.textContent?.includes("M"))!;
    const l = groups.find((c) => c.textContent?.includes("L"))!;
    expect(m.textContent).toContain("Has stock");
    expect(l.querySelector('button[aria-label="Keep the stock here: L"]')).toBeTruthy();
    expect(m.querySelector('button[aria-label="Keep the stock here: M"]')).toBeNull();
  });
});

describe("I1 a refused save moves focus to the first field with a problem", () => {
  it("puts the cursor in the name when it is empty", async () => {
    const { sent } = await open(defaultRoutes());
    await save();
    await flush();
    expect(document.activeElement).toBe(control("Name"));
    expect(sent.some((s) => s.method === "POST")).toBe(false);
  });
});

describe("I4 and I7 a lost answer when a new product is saved", () => {
  it("retries with the same key; if the product is as typed, it is done and closes", async () => {
    let posts = 0;
    const onClose = vi.fn();
    const routes = defaultRoutes();
    routes["POST /products"] = () => {
      if (posts++ === 0) throw new TypeError("Failed to fetch");
      return Response.json({ id: NEW_ID }, { status: 201 });
    };
    const { sent } = await open(routes, { onClose });
    fill("Name", "Tea");
    fill("Selling price (including GST)", "180");
    choose("GST", "5.00");
    choose("Unit", UNIT_PCS);
    await save();
    await flush();
    expect(text()).toContain("Try again");
    await tap(button(container(), "Try again"));
    await flush();
    const posted = sent.filter((s) => s.method === "POST");
    expect(posted).toHaveLength(2);
    expect(posted[0]!.body?.requestKey).toBe(posted[1]!.body?.requestKey);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe("I6 packs unticked: the piece price is not sent, and comes back when ticked again", () => {
  it("sends no piece price and no pack size after packs are unticked", async () => {
    const { sent } = await open(defaultRoutes(stored({ packSize: "100", pieceUnitId: UNIT_PCS, variants: [storedVariant({ piecePrice: "12.00" })] })), { productId: PRODUCT_ID });
    await tap(checkbox("Sold in packs and by the piece"));
    fill("Selling price (including GST)", "190");
    await save();
    await flush();
    expect(sent.find((s) => s.method === "PUT")?.body).toMatchObject({ packSize: null, variants: [{ piecePrice: null }] });
  });

  it("shows the typed piece price again when packs are ticked before saving", async () => {
    await open(defaultRoutes(stored({ packSize: "100", pieceUnitId: UNIT_PCS, variants: [storedVariant({ piecePrice: "12.00" })] })), { productId: PRODUCT_ID });
    await tap(checkbox("Sold in packs and by the piece"));
    await tap(checkbox("Sold in packs and by the piece"));
    expect((control("Piece price (optional)") as HTMLInputElement).value).toBe("12.00");
  });
});

describe("I5 each combination has its piece price when packs are on", () => {
  it("shows one piece price field per card", async () => {
    await open(defaultRoutes(stored({ packSize: "100", pieceUnitId: UNIT_PCS, optionNames: ["Size"], variants: [storedVariant({ optionValues: ["M"] }), storedVariant({ id: SECOND, optionValues: ["L"] })] })), { productId: PRODUCT_ID });
    expect(qa('input[id^="piece-price-"]')).toHaveLength(2);
  });
});

describe("I8 a name that is taken", () => {
  it("offers to open the product only to someone who can edit it", async () => {
    const routes = { ...defaultRoutes(), "POST /products": refused(409, "PRODUCT_NAME_TAKEN", "A product with that name is already in this shop.") };
    await open(routes, { me: staff(["items.create", "stock.view", "stock.in"]) });
    fill("Name", "Tea");
    fill("Selling price (including GST)", "180");
    choose("GST", "5.00");
    choose("Unit", UNIT_PCS);
    await save();
    await flush();
    expect(text().split("A product with that name already exists. Choose another name.")).toHaveLength(2);
    expect(text()).not.toContain("is already in this shop");
    expect(qa("button").some((b) => b.textContent?.includes("Open the existing product"))).toBe(false);
  });

  it("offers the existing product to someone with items.edit", async () => {
    const routes = { ...defaultRoutes(), "POST /products": refused(409, "PRODUCT_NAME_TAKEN", "A product with that name is already in this shop.") };
    await open(routes, { me: staff(["items.create", "items.edit", "stock.view", "stock.in"]) });
    fill("Name", "Tea");
    fill("Selling price (including GST)", "180");
    choose("GST", "5.00");
    choose("Unit", UNIT_PCS);
    await save();
    await flush();
    expect(qa("button").some((b) => b.textContent?.includes("Open the existing product"))).toBe(true);
  });
});

describe("I9 every request shows its error", () => {
  it("shows the message and Try again when a save loses its answer", async () => {
    await open({ ...defaultRoutes(), "POST /products": () => { throw new TypeError("Failed to fetch"); } });
    fill("Name", "Tea");
    fill("Selling price (including GST)", "180");
    choose("GST", "5.00");
    choose("Unit", UNIT_PCS);
    await save();
    await flush();
    expect(text()).toContain("Try again");
  });
});

describe("I10 each combination is a group labelled with its name", () => {
  it("names the group after its combination", async () => {
    await open(defaultRoutes(sizeProduct([storedVariant({ optionValues: ["M"] })])), { productId: PRODUCT_ID });
    const group = q<HTMLElement>('[role="group"][aria-labelledby]')!;
    expect(document.getElementById(group.getAttribute("aria-labelledby")!)?.textContent).toBe("M");
  });
});

describe("I11 the surviving checks", () => {
  it("never sends the cost on an update without items.cost", async () => {
    const { sent } = await open(defaultRoutes(stored({ variants: [storedVariant()] })), { productId: PRODUCT_ID, me: staff([...NO_COST]) });
    fill("Selling price (including GST)", "190");
    await save();
    await flush();
    const body = sent.find((s) => s.method === "PUT")?.body as { variants: Record<string, unknown>[] };
    expect(body.variants[0]).not.toHaveProperty("costPrice");
  });

  it("sends the piece price on an update while packs are on", async () => {
    const { sent } = await open(defaultRoutes(stored({ packSize: "100", pieceUnitId: UNIT_PCS, variants: [storedVariant({ piecePrice: "12.00" })] })), { productId: PRODUCT_ID });
    fill("Selling price (including GST)", "190");
    await save();
    await flush();
    expect(sent.find((s) => s.method === "PUT")?.body).toMatchObject({ variants: [{ piecePrice: "12.00" }] });
  });

  it("'Keep the stock here' moves the cost with the stock", async () => {
    const { sent } = await open(defaultRoutes(stored({ variants: [storedVariant({ costPrice: "450.00", stock: { packs: "3", loose: "0" }, status: "ok" })] })), { productId: PRODUCT_ID });
    await tap(control("Comes in sizes, colours or other options"));
    await tap(button(container(), "Add option"));
    typeInto(q<HTMLInputElement>('input[id^="option-name-"]')!, "Size");
    for (const value of ["M", "L"]) {
      typeInto(valueInput("Size"), value);
      await press(valueInput("Size"), "Enter");
    }
    typeInto(qa<HTMLInputElement>('input[id^="cost-"]')[1]!, "");
    await tap(button(container(), "Keep the stock here: L"));
    await save();
    await flush();
    const variants = (sent.find((s) => s.method === "PUT")?.body as { variants: { optionValues: string[]; costPrice?: string | null; id?: string }[] }).variants;
    expect(variants.find((v) => v.optionValues[0] === "L")).toMatchObject({ id: VARIANT_ID, costPrice: "450.00" });
    expect(variants.find((v) => v.optionValues[0] === "M")?.costPrice).toBeNull();
  });

  it("refuses opening stock that is not a whole number of the unit", async () => {
    const { sent } = await open(defaultRoutes(), {});
    fill("Name", "Rice");
    fill("Selling price (including GST)", "50");
    fill("Opening stock", "1.5");
    choose("GST", "5.00");
    choose("Unit", UNIT_PCS);
    await save();
    await flush();
    expect(text()).toContain("Opening stock must be a whole number (unit: pcs).");
    expect(sent.some((s) => s.method === "POST")).toBe(false);
  });

  it("shows no cost boxes on the combinations without items.cost", async () => {
    await open(defaultRoutes(sizeProduct([storedVariant({ optionValues: ["M"] })])), { productId: PRODUCT_ID, me: staff([...NO_COST]) });
    expect(qa('input[id^="cost-"]')).toHaveLength(0);
  });

  it("removes a stored photo on save", async () => {
    const routes = { ...defaultRoutes(stored({ photoVersion: "1", variants: [storedVariant()] })), "DELETE /products/:id/photo": new Response(null, { status: 204 }) };
    const { sent } = await open(routes, { productId: PRODUCT_ID });
    await tap(button(container(), "Remove photo"));
    await save();
    await flush();
    expect(requests(sent)).toContain(`DELETE /products/${PRODUCT_ID}/photo`);
  });
});

describe("minor", () => {
  it("'Apply to all' takes Enter in the price box", async () => {
    await open(defaultRoutes(sizeProduct([storedVariant({ optionValues: ["M"] }), storedVariant({ id: SECOND, optionValues: ["L"] })])), { productId: PRODUCT_ID });
    const all = q<HTMLInputElement>("#all-price")!;
    typeInto(all, "250");
    await press(all, "Enter");
    expect(qa<HTMLInputElement>('input[id^="price-"]').map((i) => i.value)).toEqual(["250", "250"]);
  });

  it("a refused rename puts the old text back, with the message", async () => {
    await open(defaultRoutes(sizeProduct([storedVariant({ optionValues: ["M"] }), storedVariant({ id: SECOND, optionValues: ["L"] })])), { productId: PRODUCT_ID });
    const first = q<HTMLInputElement>('input[aria-label="Value 1 of Size"]')!;
    typeInto(first, "l");
    await press(first, "Enter");
    expect(q<HTMLInputElement>('input[aria-label="Value 1 of Size"]')!.value).toBe("M");
    expect(text()).toContain("The same option value is written two ways");
  });

  it("the tick for an expiry date stands before the opening stock, so its date box appears below it", async () => {
    await open(defaultRoutes(), {});
    await tap(checkbox("Has an expiry date"));
    await flush();
    const follows = (later: Element) => Boolean(checkbox("Has an expiry date").compareDocumentPosition(later) & Node.DOCUMENT_POSITION_FOLLOWING);
    expect(follows(control("Opening stock"))).toBe(true);
    expect(follows(control("Expiry date"))).toBe(true);
  });

  it("an expiry date without opening stock says what to do", async () => {
    const { sent } = await open(defaultRoutes(), {});
    fill("Name", "Milk");
    fill("Selling price (including GST)", "60");
    choose("Unit", UNIT_PCS);
    choose("GST", "5.00");
    await tap(checkbox("Has an expiry date"));
    await flush();
    fill("Expiry date", "2027-01-31");
    await save();
    await flush();
    expect(text()).toContain("Enter the opening stock for this date, or clear the date.");
    expect(sent.some((s) => s.method === "POST")).toBe(false);
  });

  it("a new product starts with the first unit and no GST", async () => {
    await open(defaultRoutes(), {});
    expect((control("Unit") as unknown as HTMLSelectElement).value).toBe(UNIT_PCS);
    expect((control("GST") as unknown as HTMLSelectElement).value).toBe("");
  });
});

describe("an error goes when its field changes, and Apply to all keeps cost out without permission", () => {
  it("removes the opening stock error once the quantity is corrected", async () => {
    await open(defaultRoutes(), {});
    fill("Name", "Rice");
    fill("Selling price (including GST)", "50");
    choose("GST", "5.00");
    choose("Unit", UNIT_PCS);
    fill("Opening stock", "1.5");
    await save();
    await flush();
    expect(text()).toContain("Opening stock must be a whole number (unit: pcs).");
    fill("Opening stock", "2");
    await flush();
    expect(text()).not.toContain("Opening stock must be a whole number");
  });

  it("'Apply to all' sends no cost to someone without items.cost", async () => {
    const { sent } = await open(defaultRoutes(sizeProduct([storedVariant({ optionValues: ["M"] }), storedVariant({ id: SECOND, optionValues: ["L"] })])), { productId: PRODUCT_ID, me: staff([...NO_COST]) });
    fill("Price for all", "250");
    await tap(button(container(), "Apply to all"));
    await save();
    await flush();
    const variants = (sent.find((s) => s.method === "PUT")?.body as { variants: Record<string, unknown>[] }).variants;
    expect(variants.map((v) => v.price)).toEqual(["250", "250"]);
    expect(variants.every((v) => !("costPrice" in v))).toBe(true);
  });
});
