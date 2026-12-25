// @vitest-environment jsdom
import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { apiError, button, field, json, typeInto } from "@/test/dom.tsx";
import { server } from "@/test/products.tsx";
import { makeMe, renderStock, scan, settle } from "@/test/stock.tsx";
import { Categories } from "./Categories.tsx";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }), usePathname: () => "/expenses" }));

const RENT = "00000000-0000-4000-8000-000000000001";
let view: ReturnType<typeof renderStock> | null = null;
const click = async (name: string) => {
  act(() => button(document.body, name).click());
  await settle();
};
const type = (label: string, value: string) => act(() => typeInto(field(document.body, label) as HTMLInputElement, value));

afterEach(() => {
  view?.unmount();
  view = null;
  vi.unstubAllGlobals();
});

describe("the categories dialog", () => {
  it("takes no scan as a category or a name", async () => {
    const api = server({ "GET /expense-categories": json(200, { items: [{ id: RENT, name: "Rent", archived: false }] }) });
    vi.stubGlobal("fetch", api.fetchMock);
    view = renderStock(<Categories canAdd onClose={() => {}} />, makeMe());
    await settle();
    for (const label of ["New category", "Rent"]) {
      const box = field(document.body, label) as HTMLInputElement;
      const before = box.value;
      act(() => box.focus());
      await act(async () => scan("8901234567890"));
      expect(box.value).toBe(before);
    }
    expect(api.sent.filter((s) => s.method !== "GET")).toEqual([]);
    expect(document.body.textContent).toContain("A barcode was scanned.");
  });

  it("adds, renames and puts away, and shows the server's refusal", async () => {
    let posts = 0;
    const api = server({
      "GET /expense-categories": json(200, { items: [{ id: RENT, name: "Rent", archived: false }] }),
      "POST /expense-categories": () => (posts++ === 0 ? json(201, { id: RENT }) : apiError(409, "LIST_NAME_TAKEN", "That name is already on the list.")),
      "PATCH /expense-categories/:id": new Response(null, { status: 204 }),
    });
    vi.stubGlobal("fetch", api.fetchMock);
    view = renderStock(<Categories canAdd onClose={() => {}} />, makeMe());
    await settle();

    type("New category", "Snacks");
    await click("Add category");
    type("Rent", "Shop rent");
    await click("Save name");
    await click("Put away");
    expect(api.sent.filter((s) => s.method !== "GET").map((s) => [s.method, s.path, s.body])).toEqual([
      ["POST", "/expense-categories", { name: "Snacks" }],
      ["PATCH", `/expense-categories/${RENT}`, { name: "Shop rent" }],
      ["PATCH", `/expense-categories/${RENT}`, { archived: true }],
    ]);

    type("New category", "Rent");
    await click("Add category");
    expect(document.body.textContent).toContain("That name is already on the list.");
    expect((field(document.body, "New category") as HTMLInputElement).value).toBe("Rent");
  });
});
