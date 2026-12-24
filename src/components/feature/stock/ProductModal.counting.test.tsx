// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { detail, defaultRoutes, PRODUCT_ID } from "@/test/products.tsx";
import { checkbox, choose, cleanup, open, q, save, tap, fill, text } from "@/test/product-ui.ts";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }), usePathname: () => "/stock" }));
afterEach(cleanup);

const label = (l: string) => [...document.querySelectorAll("label")].some((x) => x.textContent?.trim() === l);

describe("Don't count stock", () => {
  it("hides opening stock and the low level, and offers to ask the price when billing", async () => {
    const { sent } = await open(defaultRoutes());
    expect(label("Ask the price when billing")).toBe(false);
    fill("Name", "Repair");
    fill("Selling price (including GST)", "150");
    choose("GST", "0.00");
    await tap(checkbox("Don't count stock"));
    expect(label("Opening stock")).toBe(false);
    expect(label("Low stock warning at")).toBe(false);
    await tap(checkbox("Ask the price when billing"));
    await save();
    expect(sent.find((s) => s.method === "POST")!.body).toMatchObject({ countsStock: false, asksPrice: true });
  });

  it("shows a stored product as it is", async () => {
    await open(defaultRoutes(detail({ countsStock: false, asksPrice: true })), { productId: PRODUCT_ID });
    expect(checkbox("Don't count stock").checked).toBe(true);
    expect(checkbox("Ask the price when billing").checked).toBe(true);
    expect(q("#low-level")).toBeNull();
    expect(text()).not.toContain("undefined");
  });
});
