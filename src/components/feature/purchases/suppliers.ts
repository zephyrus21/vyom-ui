// Every supplier in use (or with `archived`, every one put away), by name.
import type { z } from "zod";
import { api } from "@/lib/api.ts";
import type { supplierListResponse } from "@/shared/supplier-schemas.ts";

export type SupplierRow = z.infer<typeof supplierListResponse>["items"][number];

// ponytail: all pages, 50 a page; a search box instead of a list when a shop has many hundreds.
export async function allSuppliers(archived = false): Promise<SupplierRow[]> {
  const all: SupplierRow[] = [];
  for (;;) {
    const page = await api<z.infer<typeof supplierListResponse>>("GET", `/suppliers?sort=name&offset=${all.length}${archived ? "&archived=true" : ""}`);
    all.push(...page.items);
    if (page.items.length === 0 || all.length >= page.total) return all;
  }
}
