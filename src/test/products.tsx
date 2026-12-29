import { act, type ReactNode } from "react";
import { SessionProvider } from "@/components/system/SessionProvider.tsx";
import { ProductModal } from "@/components/feature/stock/ProductModal.tsx";
import { useBranch } from "@/lib/branch-store.ts";
import type { Me } from "@/shared/schemas.ts";
import type { PermissionKey } from "@/shared/permissions.ts";
import type { productDetail } from "@/shared/product-schemas.ts";
import type { z } from "zod";
import { B1, B2, makeMe, mount } from "./dom.tsx";

export type Detail = z.infer<typeof productDetail>;
export const UNIT_PCS = "11111111-1111-4111-8111-111111111111";
export const UNIT_KG = "22222222-2222-4222-8222-222222222222";
export const CAT_MEN = "33333333-3333-4333-8333-333333333333";
export const PRODUCT_ID = "44444444-4444-4444-8444-444444444444";
export const VARIANT_ID = "55555555-5555-4555-8555-555555555555";
export const NEW_ID = "66666666-6666-4666-8666-666666666666";
export const OTHER_ID = "77777777-7777-4777-8777-777777777777";

export const LISTS = {
  categories: [{ id: CAT_MEN, name: "Men", productCount: 0 }],
  units: [
    { id: UNIT_PCS, name: "pcs", allowsDecimals: false, productCount: 0 },
    { id: UNIT_KG, name: "kg", allowsDecimals: true, productCount: 0 },
  ],
  reasons: [],
};
export const SETTINGS = { usesOptions: true, usesExpiry: true, usesPacks: true, pricesIncludeGst: true, lowStockLevel: "5", expiringSoonDays: 7 };
export const LABELS = { items: ["Brand", "Material"] };

// A stored product with one plain variant unless the test gives its own.
export function detail(o: Partial<Detail> = {}): Detail {
  return {
    name: "Tea",
    categoryId: null,
    unitId: UNIT_PCS,
    hsn: "",
    gstRate: "5.00",
    tracksExpiry: false,
    countsStock: true,
    asksPrice: false,
    ownUse: false,
    returnable: true,
    lowStockLevel: null,
    packSize: null,
    pieceUnitId: null,
    optionNames: [],
    details: [],
    id: PRODUCT_ID,
    version: 4,
    photoVersion: null,
    categoryName: null,
    unitName: "pcs",
    pieceUnitName: null,
    variants: [{ id: VARIANT_ID, optionValues: [], price: "180.00", piecePrice: null, barcode: "", short: { packs: "0", loose: "0" }, stock: { packs: "0", loose: "0" }, status: "out" }],
    otherBranches: [],
    ...o,
  };
}

export type Reply = Response | ((init: RequestInit, url: URL) => Response | Promise<Response>);
export type Sent = { method: string; path: string; body: Record<string, unknown> | undefined; headers: Record<string, string> };

// Answers by "METHOD /path" (without /api). Unknown calls throw, so a test sees a route it did not expect.
export function server(routes: Record<string, Reply>) {
  const sent: Sent[] = [];
  const fetchMock = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input), "http://local");
    const method = init?.method ?? "GET";
    const path = url.pathname.replace(/^\/api/, "");
    sent.push({
      method,
      path: `${path}${url.search}`,
      body: typeof init?.body === "string" ? (JSON.parse(init.body) as Record<string, unknown>) : undefined,
      headers: (init?.headers ?? {}) as Record<string, string>,
    });
    const reply = routes[`${method} ${path}`] ?? routes[`${method} ${path.replace(/\/[0-9a-f-]{36}\/photo$/, "/:id/photo").replace(/\/[0-9a-f-]{36}$/, "/:id")}`];
    if (reply === undefined) throw new Error(`no route for ${method} ${path}`);
    // A Response body can be read once, so each call gets its own copy.
    return typeof reply === "function" ? reply(init ?? {}, url) : reply.clone();
  };
  return { fetchMock, sent };
}

export const defaultRoutes = (product: Detail = detail()): Record<string, Reply> => ({
  "GET /lists": Response.json(LISTS),
  "GET /shop/settings": Response.json(SETTINGS),
  "GET /product-details/labels": Response.json(LABELS),
  "GET /products/:id": Response.json(product),
  "POST /products": new Response(JSON.stringify({ id: NEW_ID }), { status: 201, headers: { "content-type": "application/json" } }),
  "PUT /products/:id": new Response(null, { status: 204 }),
});

export function setBranch(branchId: string, shopId: string) {
  useBranch.getState().setActive(shopId, branchId);
}

export function renderProduct({
  me = makeMe(),
  productId,
  onClose = () => {},
  onDone = () => {},
  branch = B1,
  children,
}: {
  me?: Me;
  productId?: string;
  onClose?: () => void;
  onDone?: () => void;
  branch?: string;
  children?: ReactNode;
}) {
  setBranch(branch, me.shop.id);
  return mount(
    <SessionProvider me={me}>
      <ProductModal productId={productId} onClose={onClose} onDone={onDone} />
      {children}
    </SessionProvider>,
  );
}

// Lets pending fetch answers and state updates run to the end before a test looks.
export const flush = async () => {
  for (let i = 0; i < 4; i++) await act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
};
export const staff = (permissions: PermissionKey[], role: "Owner" | "Staff" = "Staff") =>
    makeMe({ role, permissions, branches: [{ id: B1, name: "Main", code: "MN", isOpen: true }, { id: B2, name: "Annex", code: "AN", isOpen: false }] });
