import { describe, expect, it } from "vitest";
import { blankDraft, canonical, draftFrom, savedAs, toBody, type Draft } from "./product-form.ts";
import { addOption, renameOption, setOptionsOn, addValue, sentRows, sentValues, type Step } from "./product-model.ts";
import { detail, UNIT_PCS, CAT_MEN, VARIANT_ID, PRODUCT_ID } from "@/test/products.tsx";
import { productUpdateBody } from "@/shared/product-schemas.ts";

const ready = (d: Draft): Draft => ({ ...d, name: "Tea", unitId: UNIT_PCS, gstRate: "5.00" });
const row = (d: Draft) => sentRows(d.model)[0]!;

describe("the body sent for a product", () => {
  it("leaves the cost out of a create or an update without items.cost", () => {
    const d = { ...ready(draftFrom(detail())), model: { ...draftFrom(detail()).model, rows: [{ ...draftFrom(detail()).model.rows[0]!, costPrice: "450.00" }] } };
    expect("costPrice" in (toBody(d, { mode: "update", cost: false, version: 4 }).variants[0] as object)).toBe(false);
    expect(toBody(d, { mode: "update", cost: true, version: 4 }).variants[0]).toMatchObject({ costPrice: "450.00" });
  });

  it("never sends openingQty on an update, and sends it on a create that may add stock", () => {
    const base = draftFrom(detail());
    const d = { ...base, model: { ...base.model, rows: [{ ...base.model.rows[0]!, openingQty: "3" }] } };
    expect(toBody(d, { mode: "update", cost: false, version: 4 }).variants[0]).not.toHaveProperty("openingQty");
    expect(toBody(d, { mode: "create", cost: false, opening: true, requestKey: "k" }).variants[0]).toMatchObject({ openingQty: "3" });
    expect(toBody(d, { mode: "create", cost: false, opening: false, requestKey: "k" }).variants[0]).not.toHaveProperty("openingQty");
  });

  it("sends no piece price while packs are off, even if the row has one", () => {
    const base = draftFrom(detail());
    const d = { ...base, packSize: "", pieceUnitId: "", model: { ...base.model, rows: [{ ...base.model.rows[0]!, piecePrice: "12.00" }] } };
    expect(toBody(d, { mode: "update", cost: false, version: 4 }).variants[0]).toMatchObject({ piecePrice: null });
    const packed = { ...d, packsOn: true, packSize: "100", pieceUnitId: UNIT_PCS };
    expect(toBody(packed, { mode: "update", cost: false, version: 4 }).variants[0]).toMatchObject({ piecePrice: "12.00" });
  });

  it("is refused at the pack size when packs are ticked and no size is given", () => {
    const d = { ...draftFrom(detail()), packsOn: true, packSize: " ", pieceUnitId: "" };
    const parsed = productUpdateBody.safeParse(toBody(d, { mode: "update", cost: false, version: 4 }));
    expect(parsed.error?.issues.map((i) => i.path[0])).toContain("packSize");
  });

  it("sends option names and values only when options are on, one variant per row that is kept", () => {
    const base = draftFrom(detail());
    const m = setOptionsOn(addOption(base.model), true);
    const named = { ...base, model: renameOption(m, m.options[0]!.key, "Size") };
    const added = named.model.options[0]!.key;
    const step = addValue(named.model, added, "M") as Extract<Step, { model: unknown }>;
    const body = toBody({ ...named, model: step.model }, { mode: "update", cost: false, version: 4 });
    expect(body.optionNames).toEqual(["Size"]);
    expect(body.variants.map((v) => v.optionValues)).toEqual([["M"]]);
    const off = toBody({ ...named, model: setOptionsOn(step.model, false) }, { mode: "update", cost: false, version: 4 });
    expect(off.optionNames).toEqual([]);
    expect(off.variants.map((v) => v.optionValues)).toEqual([[]]);
  });
});

describe("stored and typed are compared by what the shared schema would save", () => {
  it("'2500' and '2500.00' are the same price", () => {
    const stored = draftFrom(detail({ variants: [{ id: VARIANT_ID, optionValues: [], price: "2500.00", piecePrice: null, barcode: "", short: { packs: "0", loose: "0" }, stock: { packs: "0", loose: "0" }, status: "out" }] }));
    const typed = { ...stored, model: { ...stored.model, rows: [{ ...stored.model.rows[0]!, price: "2500" }] } };
    expect(canonical(typed, { cost: false, opening: false })).toBe(canonical(stored, { cost: false, opening: false }));
  });

  it("a cost-only change is a change when the person may see cost", () => {
    const stored = draftFrom(detail({ variants: [{ id: VARIANT_ID, optionValues: [], price: "180.00", costPrice: "100.00", piecePrice: null, barcode: "", short: { packs: "0", loose: "0" }, stock: { packs: "0", loose: "0" }, status: "out" }] }));
    const typed = { ...stored, model: { ...stored.model, rows: [{ ...stored.model.rows[0]!, costPrice: "120.00" }] } };
    expect(canonical(typed, { cost: true, opening: false })).not.toBe(canonical(stored, { cost: true, opening: false }));
    expect(canonical(typed, { cost: false, opening: false })).toBe(canonical(stored, { cost: false, opening: false }));
  });

  it("a freshly loaded product is not dirty", () => {
    const d = draftFrom(detail());
    expect(canonical(d, { cost: false, opening: false })).toBe(canonical(draftFrom(detail()), { cost: false, opening: false }));
  });

  it("a stock held in another branch makes the row the holder, so it is not dropped as if empty", () => {
    const d = draftFrom(detail({ otherBranches: [{ branchName: "Annex", variantId: VARIANT_ID, packs: "3", loose: "0" }] }));
    expect(row(d).inStock).toBe(true);
  });

  it("an update was saved when the stored product is what was sent: ids only where the body had them", () => {
    const base = draftFrom(detail());
    const d = { ...base, model: { ...base.model, rows: [{ ...base.model.rows[0]!, price: "200" }] } };
    const body = toBody(d, { mode: "update", cost: false, version: 4 });
    const variant = { id: VARIANT_ID, optionValues: [], price: "200.00", costPrice: "70.00", piecePrice: null, barcode: "", short: { packs: "0", loose: "0" }, stock: { packs: "0", loose: "0" }, status: "out" as const };
    expect(savedAs(body, detail({ version: 5, variants: [variant] }))).toBe(true);
    expect(savedAs(body, detail({ variants: [{ ...variant, price: "201.00" }] }))).toBe(false);
    expect(savedAs(body, detail({ variants: [{ ...variant, id: PRODUCT_ID }] }))).toBe(false);
    const fresh = { ...base, model: { ...base.model, rows: [{ ...base.model.rows[0]!, id: null, price: "200" }] } };
    expect(savedAs(toBody(fresh, { mode: "update", cost: false, version: 4 }), detail({ variants: [{ ...variant, id: PRODUCT_ID }] }))).toBe(true);
    const costly = toBody(d, { mode: "update", cost: true, version: 4 });
    expect(savedAs(costly, detail({ variants: [variant] }))).toBe(false);
  });
});

describe("a blank product", () => {
  it("starts with the unit given and no GST", () => {
    const d = blankDraft(UNIT_PCS);
    expect(d.unitId).toBe(UNIT_PCS);
    expect(d.gstRate).toBe("");
    expect(d.categoryId).toBe("");
    expect(CAT_MEN).toBeTruthy();
  });
});

describe("stock that isn't counted, and a price asked when billing", () => {
  it("is carried from the stored product into the body unchanged", () => {
    const draft = draftFrom(detail({ countsStock: false, asksPrice: true }));
    expect(toBody(draft, { mode: "update", cost: false, version: 1 })).toMatchObject({ countsStock: false, asksPrice: true });
  });
  it("never asks a price for a counted product", () => {
    const draft = draftFrom(detail({ countsStock: false, asksPrice: true }));
    expect(toBody({ ...draft, countsStock: true }, { mode: "update", cost: false, version: 1 })).toMatchObject({ countsStock: true, asksPrice: false });
  });
});

describe("a product that can't be returned", () => {
  const draft = blankDraft("22222222-2222-4222-8222-222222222222");
  it("starts as returnable and sends the mark both ways", () => {
    expect(draft.returnable).toBe(true);
    expect(toBody({ ...draft, returnable: false }, { mode: "update", cost: false, version: 1 })).toMatchObject({ returnable: false });
    expect(toBody(draft, { mode: "create", cost: false, opening: false, requestKey: "k" })).toMatchObject({ returnable: true });
  });
});
