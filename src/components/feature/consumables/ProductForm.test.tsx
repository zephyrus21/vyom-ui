// @vitest-environment jsdom
import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { button, field, typeInto } from "@/test/dom.tsx";
import { detail, defaultRoutes, flush, renderProduct, server, UNIT_PCS } from "@/test/products.tsx";
import { choice, pick } from "@/test/stock.tsx";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }), usePathname: () => "/stock" }));

let unmount: (() => void) | undefined;
afterEach(() => {
  unmount?.();
  unmount = undefined;
  vi.unstubAllGlobals();
});

const SWITCH = "For own use, not for sale";
const labels = () => [...document.querySelectorAll("label")].map((l) => l.textContent?.trim());

async function open(product?: ReturnType<typeof detail>) {
  const api = server(defaultRoutes(product));
  vi.stubGlobal("fetch", api.fetchMock);
  unmount = renderProduct({ productId: product?.id }).unmount;
  await flush();
  return api;
}

describe("For own use, not for sale", () => {
  it("hides the price fields, and saves without a price", async () => {
    const { sent } = await open();
    expect(labels()).toContain("Selling price (including GST)");
    act(() => choice(document.body, SWITCH).click());
    for (const gone of ["Selling price (including GST)", "Can be returned", "Don't count stock"]) expect(labels()).not.toContain(gone);
    act(() => typeInto(field(document.body, "Name") as HTMLInputElement, "Till roll"));
    pick(field(document.body, "Unit") as unknown as HTMLSelectElement, UNIT_PCS);
    pick(field(document.body, "GST") as unknown as HTMLSelectElement, "0.00");
    act(() => button(document.body, "Add consumable").click());
    await flush();
    const body = sent.find((s) => s.method === "POST")!.body!;
    expect(body).toMatchObject({ ownUse: true, variants: [{ price: "0", piecePrice: null }] });
  });

  it("asks for a price when it is switched off", async () => {
    const own = detail({ ownUse: true, variants: [{ ...detail().variants[0]!, price: "0.00" }] });
    const { sent } = await open(own);
    expect(choice(document.body, SWITCH).checked).toBe(true);
    act(() => choice(document.body, SWITCH).click());
    expect(field(document.body, "Selling price (including GST)").value).toBe("");
    act(() => button(document.body, "Save changes").click());
    await flush();
    expect(sent.some((s) => s.method === "PUT")).toBe(false);
    act(() => typeInto(field(document.body, "Selling price (including GST)") as HTMLInputElement, "30"));
    act(() => button(document.body, "Save changes").click());
    await flush();
    expect(sent.find((s) => s.method === "PUT")!.body).toMatchObject({ ownUse: false, variants: [{ price: "30" }] });
  });
});
