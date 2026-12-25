import type { BillingProduct } from "@/shared/billing-schemas.ts";

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
export const pid = (n: number) => uuid(n);
export const vid = (n: number, i = 0) => uuid(n * 1000 + i + 500_000);

type Variant = BillingProduct["variants"][number];

// A billing product: one variant per object given, else one.
export function bp(n: number, o: Partial<BillingProduct> = {}, ...variants: Partial<Variant>[]): BillingProduct {
  return {
    id: pid(n),
    name: `Product ${n}`,
    categoryId: null,
    photoVersion: null,
    optionNames: [],
    unitName: "pcs",
    pieceUnitName: null,
    packSize: null,
    countsStock: true,
    asksPrice: false,
    gstRate: "5.00",
    hasHsn: true,
    ...o,
    variants: (variants.length ? variants : [{}]).map((v, i) => ({
      id: vid(n, i),
      optionValues: o.optionNames?.length ? [`V${i + 1}`] : [],
      price: "10.00",
      piecePrice: null,
      barcode: "",
      packs: "100",
      loose: "0",
      expiredOnly: false,
      ...v,
    })),
  };
}
