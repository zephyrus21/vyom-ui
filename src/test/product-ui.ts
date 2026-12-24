// Helpers for the tests that drive the whole product form. Each test file mocks next/navigation itself and calls cleanup.
import { act } from "react";
import { vi } from "vitest";
import { button, field, makeMe, mount, typeInto } from "./dom.tsx";
import { VARIANT_ID, detail, flush, renderProduct, server, type Reply } from "./products.tsx";

let mounted: ReturnType<typeof mount> | undefined;
export function cleanup() {
  mounted?.unmount();
  mounted = undefined;
  vi.unstubAllGlobals();
  vi.clearAllMocks();
}

export const OWNER = makeMe({ role: "Owner" });
export const NO_COST = ["items.create", "items.edit", "stock.view", "stock.in"] as const;
export const SECOND = "66666666-6666-4666-8666-666666666666";
export const text = () => mounted!.container.textContent ?? "";
export const control = (label: string) => field(mounted!.container, label);
export const checkbox = (label: string) => {
  const l = [...mounted!.container.querySelectorAll("label")].find((x) => x.textContent?.trim() === label);
  const input = l?.querySelector<HTMLInputElement>('input[type="checkbox"]') ?? (l?.htmlFor ? document.getElementById(l.htmlFor) as HTMLInputElement : null);
  if (!input) throw new Error(`no checkbox ${label}`);
  return input;
};
export const tap = (el: Element) => act(async () => (el as HTMLElement).click());
export const fill = (label: string, value: string) => typeInto(control(label) as HTMLInputElement, value);
export const choose = (label: string, value: string) => {
  const el = control(label) as unknown as HTMLSelectElement;
  Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!.call(el, value);
  el.dispatchEvent(new Event("change", { bubbles: true }));
};
export const press = (el: Element, key: string) => act(async () => el.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true })));
export const q = <T extends Element = HTMLInputElement>(selector: string) => mounted!.container.querySelector<T>(selector);
export const qa = <T extends Element = HTMLInputElement>(selector: string) => [...mounted!.container.querySelectorAll<T>(selector)];
export const saveButton = () => button(mounted!.container, text().includes("Save changes") ? "Save changes" : "Add product");
export const save = () => tap(saveButton());
export const refused = (status: number, code: string, message: string) => Response.json({ error: { code, message }, requestId: "t" }, { status });
export const valueInput = (name: string) => q(`input[aria-label="Add a value to ${name}"]`)!;
export const stored = (over: Partial<ReturnType<typeof detail>> = {}) => detail({ optionNames: [], ...over });
export const storedVariant = (over: Record<string, unknown> = {}) => ({
  id: VARIANT_ID,
  optionValues: [],
  price: "180.00",
  costPrice: "100.00",
  piecePrice: null,
  barcode: "",
  stock: { packs: "0", loose: "0" },
  short: { packs: "0", loose: "0" },
  status: "out" as const,
  ...over,
});
export const sizeProduct = (variants: ReturnType<typeof storedVariant>[]) => stored({ optionNames: ["Size"], variants });

export async function open(routes: Record<string, Reply>, o: { me?: ReturnType<typeof makeMe>; productId?: string; onClose?: () => void; onDone?: () => void } = {}) {
  const { fetchMock, sent } = server(routes);
  vi.stubGlobal("fetch", fetchMock);
  mounted = renderProduct({ me: o.me ?? OWNER, productId: o.productId, onClose: o.onClose, onDone: o.onDone });
  await flush();
  await flush();
  return { sent };
}
export const requests = (sent: { method: string; path: string }[]) => sent.map((s) => `${s.method} ${s.path}`);

export const container = () => mounted!.container;
