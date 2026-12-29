import { act } from "react";
import { vi } from "vitest";
import type { z } from "zod";
import type { assetDetail, assetListResponse } from "@/shared/asset-schemas.ts";
import { todayIn } from "@/shared/stock-rules.ts";
import { apiError, button, field, typeInto } from "./dom.tsx";
import { server, type Reply } from "./products.tsx";
import { B1, id, makeMe, pick, renderStock, settle } from "./stock.tsx";

export type AssetDetail = z.infer<typeof assetDetail>;
export type AssetRow = z.infer<typeof assetListResponse>["assets"][number];

export const today = todayIn("Asia/Kolkata");
export const A = id(70);
export const RAVI = id(80);
export const CAT = id(90);

export const row = (o: Partial<AssetRow> = {}): AssetRow => ({
  id: A, no: 7, name: "Delivery scooter", branchId: B1, branchName: "Main", categoryId: CAT, categoryName: "Vehicles", place: "back door", make: "Honda", serial: "H123",
  condition: "good", state: "shop", personId: null, personName: null, awaySince: null, warrantyUntil: null, nextService: null, price: "36000.00", ...o,
});
export const detail = (o: Partial<AssetDetail> = {}): AssetDetail => ({
  ...row(), jobs: [], sale: null, serviceMonths: null, note: "", boughtOn: null, purchaseId: null, version: 3, steps: [], files: [], ...o,
});
export const step = (o: Partial<AssetDetail["steps"][number]> = {}): AssetDetail["steps"][number] => ({
  kind: "state", onDay: "2026-12-03", from: "shop", to: "person", personName: "Ravi", fromName: "", toBranchName: null, condition: "good", note: "", why: null, actorName: "Asha", ...o,
});

export const here = (o: object = {}) => ({ now: `${today}T10:00:00Z`, today, lastCountAt: null, accounts: [{ id: id(8), name: "HDFC", archived: false }], upiAccountId: id(8), cardAccountId: id(8), ...o });

export const routes = (one: AssetDetail = detail(), extra: Record<string, Reply> = {}): Record<string, Reply> => ({
  "GET /assets": Response.json({ assets: [row()], next: null }),
  "GET /assets/tiles": Response.json({ shop: 5, person: 2, repair: 1, serviceDue: 3, warrantyEnds: 4 }),
  "GET /assets/people": Response.json({ people: [{ id: RAVI, name: "Ravi" }] }),
  "GET /assets/:id": Response.json(one),
  "GET /lists": Response.json({ categories: [], units: [], reasons: [], assetCategories: [{ id: CAT, name: "Vehicles", assetCount: 1 }] }),
  "GET /suppliers": Response.json({ total: 1, items: [{ id: id(60), name: "Sharma Traders", contact: "", phone: "", archived: false }] }),
  "GET /cashbook/here": Response.json(here()),
  "GET /expense-categories": Response.json({ items: [{ id: id(61), name: "Repairs", archived: false }] }),
  ...extra,
});

export let sent: ReturnType<typeof server>["sent"] = [];
let view: ReturnType<typeof renderStock> | null = null;

export async function show(ui: React.ReactNode, o: { routes?: Record<string, Reply>; me?: ReturnType<typeof makeMe>; branch?: string } = {}) {
  const api = server(o.routes ?? routes());
  sent = api.sent;
  vi.stubGlobal("fetch", api.fetchMock);
  view = renderStock(ui, o.me ?? makeMe(), o.branch ?? B1);
  await settle();
}
export function cleanUp() {
  view?.unmount();
  view = null;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  localStorage.clear();
}

export const text = () => document.body.textContent ?? "";
export const dialog = () => [...document.querySelectorAll('[role="dialog"]')].at(-1)!;
export const click = async (e: HTMLElement) => {
  act(() => e.click());
  await settle();
};
export const press = (name: string, within: ParentNode = document.body) => click(button(within, name));
export const type = (label: string, value: string) => act(() => typeInto(field(dialog(), label) as HTMLInputElement, value));
export const choose = async (label: string, value: string) => {
  pick(field(dialog(), label) as unknown as HTMLSelectElement, value);
  await settle();
};
export const submit = () => click(dialog().querySelector<HTMLButtonElement>('button[type="submit"]')!);
export const calls = (method: string, path: string) => sent.filter((s) => s.method === method && s.path.split("?")[0] === path);
export const names = () => [...document.querySelectorAll("button")].map((b) => b.textContent?.trim() ?? "");
export { apiError, button };
