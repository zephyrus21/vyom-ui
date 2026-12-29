import type { z } from "zod";
import type { countListResponse, usesResponse } from "@/shared/consumable-schemas.ts";
import type { productRow } from "@/shared/product-schemas.ts";
import { detail, type Reply } from "./products.tsx";
import { SETTINGS, id, server } from "./stock.tsx";

type Row = z.infer<typeof productRow>;
type Use = z.infer<typeof usesResponse>["items"][number];
type Counted = z.infer<typeof countListResponse>["items"][number];

export const C = { roll: id(900), rollV: id(901), bag: id(910), bagV: id(911), ravi: id(920), use: id(930) };

export function rollRow(o: Partial<Row> = {}): Row {
  return {
    id: C.roll, name: "Till roll", categoryName: null, unitName: "pcs", pieceUnitName: null, packSize: null, tracksExpiry: false, countsStock: true, asksPrice: false,
    ownUse: true, photoVersion: null, optionNames: [], lowCount: 0, outCount: 0, earliestExpiry: null, expiry: "none", matchedBarcode: false,
    variants: [{ id: C.rollV, optionValues: [], price: "0.00", piecePrice: null, barcode: "ROLL1", short: { packs: "0", loose: "0" }, stock: { packs: "20", loose: "0" }, status: "ok" }],
    ...o,
  };
}

export const rollDetail = (costPrice?: string) =>
  detail({
    id: C.roll, name: "Till roll", ownUse: true,
    variants: [{ id: C.rollV, optionValues: [], price: "0.00", piecePrice: null, barcode: "ROLL1", short: { packs: "0", loose: "0" }, stock: { packs: "20", loose: "0" }, status: "ok", ...(costPrice && { costPrice }) }],
  });

export const usedRow = (o: Partial<Use> = {}): Use => ({
  id: C.use, variantId: C.rollV, name: "Till roll", qty: "6", left: "5", inPieces: false, unitName: "pcs", byCount: false, reason: "", notes: "for the counter",
  personName: "Ravi", actorName: "Owner Person", createdAt: "2026-12-28T10:00:00.000Z", ...o,
});

export const counted = (o: Partial<Counted> = {}): Counted => ({
  variantId: C.rollV, productId: C.roll, name: "Till roll", categoryName: null, barcode: "ROLL1", unitName: "pcs", unitDecimals: false,
  pieceName: null, pieceDecimals: false, packSize: null, packs: "20", loose: "0", ...o,
});

export const LISTS = {
  categories: [{ id: id(20), name: "Cleaning", productCount: 1 }],
  units: [{ id: detail().unitId, name: "pcs", allowsDecimals: false, productCount: 1 }],
  reasons: [],
};

export const SUMMARY = { products: 3, stockValue: "0.00", lowOrOut: 2, out: 1, expiring: 0, short: 0 };

export function routes(extra: Record<string, Reply> = {}, rows: Row[] = [rollRow()]): Record<string, Reply> {
  return {
    "GET /lists": Response.json(LISTS),
    "GET /shop/settings": Response.json(SETTINGS),
    "GET /product-details/labels": Response.json({ items: [] }),
    "GET /products": Response.json({ total: rows.length, items: rows }),
    "GET /products/summary": Response.json(SUMMARY),
    "GET /products/:id": Response.json(rollDetail()),
    [`GET /products/${C.roll}/batches`]: Response.json({ items: [] }),
    [`GET /products/${C.roll}/deliveries`]: Response.json({ items: [], more: false }),
    [`GET /products/${C.roll}/history`]: Response.json({ items: [], next: null }),
    "GET /assets/people": Response.json({ people: [{ id: C.ravi, name: "Ravi" }] }),
    "GET /consumables/uses": Response.json({ items: [usedRow()], next: null }),
    "GET /consumables/count": Response.json({ items: [counted()] }),
    "GET /dashboard/consumables": Response.json({ low: 1, out: 1, soon: 0, used: "450.00" }),
    "POST /consumables/use": Response.json({ variantId: C.rollV, stock: { packs: "18", loose: "0" }, status: "ok" }),
    [`POST /stock/uses/${C.use}/put-back`]: Response.json({ variantId: C.rollV, stock: { packs: "22", loose: "0" }, status: "ok" }),
    ...extra,
  };
}

export { server };
