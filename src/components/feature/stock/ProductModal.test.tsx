// @vitest-environment jsdom
import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { B1, B2, button, errorFor, field, makeMe, mount, typeInto } from "@/test/dom.tsx";
import { CAT_MEN, LABELS, UNIT_KG, UNIT_PCS, detail, flush, renderProduct, server, defaultRoutes, staff } from "@/test/products.tsx";
import { SETTINGS } from "@/test/products.tsx";
import { type PermissionKey } from "@/shared/permissions.ts";
import { ProductModal } from "./ProductModal.tsx";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }), usePathname: () => "/stock" }));

let mounted: ReturnType<typeof mount> | undefined;
afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
  vi.unstubAllGlobals();
});

const ALL: PermissionKey[] = ["items.create", "items.edit", "items.cost", "stock.view", "stock.in", "items.delete", "activity.view"];
const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]')!;
const at = (label: string) => field(mounted!.container, label);
const select = (label: string) => at(label) as unknown as HTMLSelectElement;
const has = (label: string) => [...mounted!.container.querySelectorAll("label")].some((l) => l.textContent?.trim() === label);
const check = async (label: string) => act(async () => (at(label) as unknown as HTMLInputElement).click());
const setSelect = (el: HTMLSelectElement, value: string) => {
  Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!.call(el, value);
  el.dispatchEvent(new Event("change", { bubbles: true }));
};

async function open(o: { me?: ReturnType<typeof makeMe>; productId?: string; product?: ReturnType<typeof detail>; routes?: Record<string, never> } = {}) {
  const { fetchMock, sent } = server(defaultRoutes(o.product));
  vi.stubGlobal("fetch", fetchMock);
  mounted = renderProduct({ me: o.me ?? makeMe({ role: "Owner", permissions: ALL }), productId: o.productId });
  await flush();
  await flush();
  return { sent };
}

describe("ProductModal fields", () => {
  it("shows the shop's lists and the price label that matches the setting", async () => {
    await open({ me: makeMe({ role: "Owner" }) });
    expect(has("Name")).toBe(true);
    expect(select("Unit").value).toBe(UNIT_PCS);
    expect([...select("Unit").options].map((o) => o.textContent)).toEqual(expect.arrayContaining(["pcs", "kg"]));
    expect(has("Selling price (including GST)")).toBe(true);
    expect(has("Cost price")).toBe(true);
    expect(has("Low stock warning at")).toBe(true);
  });

  it("says 'before GST' when prices do not include GST", async () => {
    const { fetchMock } = server({ ...defaultRoutes(), "GET /shop/settings": Response.json({ ...SETTINGS, pricesIncludeGst: false }) });
    vi.stubGlobal("fetch", fetchMock);
    mounted = renderProduct({ me: makeMe({ role: "Owner" }) });
    await flush();
    await flush();
    expect(has("Selling price (before GST)")).toBe(true);
  });

  it("leaves cost out without items.cost", async () => {
    await open({ me: staff(["items.create", "stock.view"]) });
    expect(has("Cost price")).toBe(false);
    expect(has("Selling price (including GST)")).toBe(true);
  });

  it("offers the usual GST rates and Other, which takes a rate from 0 to 40", async () => {
    await open({ me: makeMe({ role: "Owner" }) });
    const values = [...select("GST").options].map((o) => o.value);
    expect(values).toEqual(["", "0.00", "3.00", "5.00", "18.00", "40.00", "other"]);
    await act(async () => setSelect(select("GST"), "other"));
    const other = at("Other GST rate (%)") as HTMLInputElement;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(other, "41");
    other.dispatchEvent(new Event("input", { bubbles: true }));
    await act(async () => button(mounted!.container, "Add product").click());
    await flush();
    expect(errorFor(other)).toBe("GST must be from 0 to 40, with up to 2 decimal places.");
  });

  it("hides the options, expiry and packs sections unless the shop uses them or the product already does", async () => {
    const shop = { ...SETTINGS, usesOptions: false, usesExpiry: false, usesPacks: false };
    const { fetchMock } = server({ ...defaultRoutes(), "GET /shop/settings": Response.json(shop) });
    vi.stubGlobal("fetch", fetchMock);
    mounted = renderProduct({ me: makeMe({ role: "Owner" }) });
    await flush();
    await flush();
    expect(has("Comes in sizes, colours or other options")).toBe(false);
    expect(has("Has an expiry date")).toBe(false);
    expect(has("Sold in packs and by the piece")).toBe(false);
    mounted.unmount();
    mounted = undefined;

    const stored = detail({ optionNames: ["Size"], tracksExpiry: true, packSize: "10", pieceUnitId: UNIT_KG, variants: [{ id: "a", optionValues: ["6"], price: "1.00", piecePrice: null, barcode: "", short: { packs: "0", loose: "0" }, stock: { packs: "0", loose: "0" }, status: "out" }] });
    const { fetchMock: again } = server({ ...defaultRoutes(stored), "GET /shop/settings": Response.json(shop) });
    vi.stubGlobal("fetch", again);
    mounted = renderProduct({ me: makeMe({ role: "Owner" }), productId: stored.id });
    await flush();
    await flush();
    expect(has("Comes in sizes, colours or other options")).toBe(true);
    expect(has("Has an expiry date")).toBe(true);
    expect(has("Sold in packs and by the piece")).toBe(true);
  });

  it("says that an edit changes the product in all branches when the shop has more than one", async () => {
    await open({ productId: detail().id });
    expect(mounted!.container.textContent).toContain("This changes the product in all branches.");
  });

  it("does not say so with one branch", async () => {
    await open({ me: makeMe({ role: "Owner", branches: [{ id: B1, name: "Main", code: "MN", isOpen: true }] }), productId: detail().id });
    expect(mounted!.container.textContent).not.toContain("This changes the product in all branches.");
  });

  it("suggests the detail labels through a native datalist", async () => {
    await open({ me: makeMe({ role: "Owner" }) });
    await act(async () => button(mounted!.container, "Add detail").click());
    const label = at("Detail label 1");
    const list = document.getElementById(label.getAttribute("list") ?? "");
    expect(list?.tagName).toBe("DATALIST");
    expect([...list!.querySelectorAll("option")].map((o) => o.value)).toEqual(LABELS.items);
  });

  it("offers opening stock on create only, in an open branch", async () => {
    await open({ me: staff(["items.create", "stock.view", "stock.in"]) });
    expect(has("Opening stock")).toBe(true);
    expect(mounted!.container.textContent).toContain("Opening stock goes to Main.");
  });

  it("hides opening stock from staff without stock.in, even in an open branch", async () => {
    await open({ me: staff(["items.create", "stock.view"]) });
    expect(has("Opening stock")).toBe(false);
    expect(has("Selling price (including GST)")).toBe(true);
  });

  it("hides opening stock in a closed branch from staff, but not from the Owner", async () => {
    const closedHere = (role: "Owner" | "Staff") => makeMe({ role, permissions: role === "Owner" ? ALL : ["items.create", "stock.view", "stock.in"] });
    mounted?.unmount();
    mounted = undefined;
    const { fetchMock } = server(defaultRoutes());
    vi.stubGlobal("fetch", fetchMock);
    mounted = renderProduct({ me: closedHere("Staff"), branch: B2 });
    await flush();
    await flush();
    expect(has("Opening stock")).toBe(false);
    mounted.unmount();
    mounted = undefined;
    mounted = renderProduct({ me: closedHere("Owner"), branch: B2 });
    await flush();
    await flush();
    expect(has("Opening stock")).toBe(true);
    expect(has("Selling price (including GST)")).toBe(true);
  });

  it("never shows the photo field to someone with items.create only", async () => {
    await open({ me: staff(["items.create", "stock.view"]) });
    expect(has("Photo")).toBe(false);
  });

  it("shows the photo field to someone with items.edit", async () => {
    await open({ me: staff(["items.create", "items.edit", "stock.view"]) });
    expect(has("Photo")).toBe(true);
  });

  it("starts an edit from the stored product, with its category and unit", async () => {
    await open({ me: makeMe({ role: "Owner" }), productId: detail({ categoryId: CAT_MEN, unitId: UNIT_KG }).id, product: detail({ categoryId: CAT_MEN, unitId: UNIT_KG }) });
    expect((at("Name") as HTMLInputElement).value).toBe("Tea");
    expect(select("Unit").value).toBe(UNIT_KG);
    expect(select("Category").value).toBe(CAT_MEN);
    expect(button(mounted!.container, "Save changes")).toBeTruthy();
  });

  it("uses the dialog role and a title", async () => {
    await open({ me: makeMe({ role: "Owner" }) });
    expect(dialog().getAttribute("aria-modal")).toBe("true");
    expect(dialog().textContent).toContain("New product");
    expect(UNIT_PCS).toBeTruthy();
  });
});

describe("ProductModal opening stock", () => {
  it("refuses a scanned barcode as the amount", async () => {
    const { sent } = await open({ me: makeMe({ role: "Owner", permissions: ALL }) });
    for (const scanned of ["12345678", "123456789.5"]) {
      const box = at("Opening stock") as HTMLInputElement;
      await act(async () => typeInto(box, scanned));
      await act(async () => button(mounted!.container, "Add product").click());
      await flush();
      expect(errorFor(box)).toBe("That looks like a barcode. Enter the quantity again.");
    }
    expect(sent.filter((s) => s.method === "POST")).toHaveLength(0);
  });
});

describe("ProductModal can be returned", () => {
  const box = () => at("Can be returned") as HTMLInputElement;

  it("is ticked for a new product", async () => {
    await open({ me: makeMe({ role: "Owner" }) });
    expect(box().checked).toBe(true);
  });

  it("shows the stored mark and saves a change to it", async () => {
    const { sent } = await open({ me: makeMe({ role: "Owner" }), productId: detail().id, product: detail({ returnable: false }) });
    expect(box().checked).toBe(false);
    await act(async () => box().click());
    await act(async () => button(mounted!.container, "Save changes").click());
    await flush();
    expect(sent.find((s) => s.method === "PUT")!.body).toMatchObject({ returnable: true });
  });
});
