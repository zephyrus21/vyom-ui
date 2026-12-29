// The product form's draft (what is typed) and the bodies built from it. Validation stays with the shared schemas;
// money and quantities stay as text. A draft is compared with the stored product through `canonical` only.
import { formatMoney, parseMoney } from "@/shared/decimal.ts";
import { productUpdateBody, type productDetail } from "@/shared/product-schemas.ts";
import type { z } from "zod";
import { emptyModel, isTable, livingOptions, loadModel, sentRows, sentValues, type Model } from "./product-model.ts";

export type Detail = z.infer<typeof productDetail>;
export const GST_CHOICES = ["0.00", "3.00", "5.00", "18.00", "40.00"] as const;
export type DetailLine = { label: string; value: string };
export type Fields = {
  name: string;
  categoryId: string;
  unitId: string;
  hsn: string;
  gstRate: string;
  gstOther: boolean;
  tracksExpiry: boolean;
  countsStock: boolean;
  // For the shop's own use, not for sale: no selling price.
  ownUse: boolean;
  // Kept while stock is counted, but only sent when it isn't.
  asksPrice: boolean;
  returnable: boolean;
  lowStockLevel: string;
  // "Sold in packs" is ticked. Unticked, the typed pack fields are kept but not sent.
  packsOn: boolean;
  packSize: string;
  pieceUnitId: string;
  details: DetailLine[];
};
export type Draft = Fields & { model: Model };
export type BodyOptions = { mode: "create"; cost: boolean; opening: boolean; requestKey: string } | { mode: "update"; cost: boolean; version: number };

const orNull = (text: string) => (text.trim() === "" ? null : text.trim());

export function blankDraft(unitId: string, ownUse = false): Draft {
  return {
    name: "",
    categoryId: "",
    unitId,
    hsn: "",
    gstRate: "",
    gstOther: false,
    tracksExpiry: false,
    countsStock: true,
    ownUse,
    asksPrice: false,
    returnable: true,
    lowStockLevel: "",
    packsOn: false,
    packSize: "",
    pieceUnitId: "",
    details: [],
    model: emptyModel(),
  };
}

// The stored product as a draft. A stock held in another branch counts as stock, so the row is not dropped as empty.
export function draftFrom(detail: Detail): Draft {
  const gst = formatMoney(parseMoney(detail.gstRate));
  const elsewhere = new Set(detail.otherBranches.map((b) => b.variantId));
  return {
    name: detail.name,
    categoryId: detail.categoryId ?? "",
    unitId: detail.unitId,
    hsn: detail.hsn,
    gstRate: gst,
    gstOther: !(GST_CHOICES as readonly string[]).includes(gst),
    tracksExpiry: detail.tracksExpiry,
    countsStock: detail.countsStock,
    ownUse: detail.ownUse,
    asksPrice: detail.asksPrice,
    returnable: detail.returnable,
    lowStockLevel: detail.lowStockLevel ?? "",
    packsOn: detail.packSize !== null,
    packSize: detail.packSize ?? "",
    pieceUnitId: detail.pieceUnitId ?? "",
    details: detail.details.map((d) => ({ label: d.label, value: d.value })),
    model: loadModel(
      detail.optionNames,
      detail.variants.map((v) => ({
        id: v.id,
        optionValues: v.optionValues,
        price: v.price,
        costPrice: v.costPrice ?? "",
        piecePrice: v.piecePrice ?? "",
        barcode: v.barcode,
        inStock: v.stock.packs !== "0" || v.stock.loose !== "0" || elsewhere.has(v.id),
      })),
    ),
  };
}

// The body the API takes. Rows that are not sent are left out; cost only with items.cost; pack fields only while packs are on.
export function toBody(d: Draft, o: BodyOptions) {
  const shared = {
    name: d.name,
    categoryId: d.categoryId === "" ? null : d.categoryId,
    unitId: d.unitId,
    hsn: d.hsn.trim(),
    gstRate: d.gstRate,
    tracksExpiry: d.tracksExpiry,
    countsStock: d.countsStock,
    asksPrice: !d.countsStock && d.asksPrice,
    returnable: d.returnable,
    ownUse: d.ownUse,
    lowStockLevel: orNull(d.lowStockLevel),
    // Ticked with no size: sent as typed, so that it is refused at its field and not saved without packs.
    packSize: d.packsOn ? d.packSize.trim() : null,
    pieceUnitId: !d.packsOn || d.pieceUnitId === "" ? null : d.pieceUnitId,
    optionNames: isTable(d.model) ? livingOptions(d.model).map((x) => x.name.trim()) : [],
    details: d.details.filter((x) => x.label.trim() !== "" || x.value.trim() !== "").map((x) => ({ label: x.label.trim(), value: x.value.trim() })),
  };
  const variants = sentRows(d.model).map((row) => {
    const v: Record<string, unknown> = {
      optionValues: sentValues(d.model, row),
      // Own use has no selling price: the API stores none.
      price: d.ownUse ? "0" : row.price,
      piecePrice: d.packsOn && !d.ownUse ? orNull(row.piecePrice) : null,
      barcode: row.barcode.trim(),
    };
    if (o.cost) v.costPrice = orNull(row.costPrice);
    if (o.mode === "update" && row.id !== null) v.id = row.id;
    if (o.mode === "create" && o.opening && d.countsStock && row.openingQty.trim() !== "") {
      v.openingQty = row.openingQty.trim();
      v.openingExpiry = d.tracksExpiry ? orNull(row.openingExpiry) : null;
    }
    return v;
  });
  return o.mode === "create" ? { ...shared, requestKey: o.requestKey, variants } : { ...shared, version: o.version, variants };
}

// What a body would save, as the shared schema reads it: no version, no request key, ids only when asked, variants in a
// fixed order. A body the schema refuses is compared as typed.
function comparable(body: Record<string, unknown>, keepIds: boolean): string {
  const { requestKey: _key, ...fields } = body;
  void _key;
  const parsed = productUpdateBody.safeParse({ ...fields, version: 0 });
  const plain = (parsed.success ? parsed.data : { ...fields, version: 0 }) as Record<string, unknown>;
  const variants = (plain.variants as Record<string, unknown>[]).map((v) => JSON.stringify(keepIds ? v : { ...v, id: undefined }));
  return JSON.stringify({ ...plain, variants: variants.sort() });
}

// The draft against the stored product. Opening stock counts only for a new product (it is not part of an update).
export function canonical(d: Draft, o: { cost: boolean; opening: boolean }): string {
  return comparable(toBody(d, { mode: "create", cost: o.cost, opening: o.opening, requestKey: "" }), false);
}

// True when the stored product is what this update body asked for. Cost counts when the body sent it, ids where the body had them.
export function savedAs(body: ReturnType<typeof toBody>, fresh: Detail): boolean {
  const sent = body as { variants: Record<string, unknown>[] };
  const stored = toBody(draftFrom(fresh), { mode: "update", cost: sent.variants.some((v) => "costPrice" in v), version: 0 }) as { variants: Record<string, unknown>[] };
  const combo = (v: Record<string, unknown>) => JSON.stringify((v.optionValues as string[]).map((t) => t.toLowerCase()));
  const withId = new Set(sent.variants.filter((v) => v.id !== undefined).map(combo));
  for (const v of stored.variants) if (!withId.has(combo(v))) delete v.id;
  return comparable(body, true) === comparable(stored, true);
}
