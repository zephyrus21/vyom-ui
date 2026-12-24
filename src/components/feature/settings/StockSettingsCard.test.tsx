// @vitest-environment jsdom
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { apiError, button, errorFor, field, json, mount, typeInto } from "@/test/dom.tsx";
import { StockSettingsCard } from "./StockSettingsCard.tsx";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

const stored = {
  usesOptions: true,
  usesExpiry: true,
  usesPacks: false,
  pricesIncludeGst: true,
  lowStockLevel: "5",
  expiringSoonDays: 7,
};

let settings: typeof stored;
let mounted: ReturnType<typeof mount> | undefined;

beforeEach(() => {
  settings = { ...stored };
});

afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
  vi.unstubAllGlobals();
});

type Call = { url: string; method: string; body: unknown };
function serve(reply?: (call: Call) => Response | Promise<Response>) {
  const calls: Call[] = [];
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    const call = { url, method: init?.method ?? "GET", body: init?.body ? JSON.parse(init.body as string) : undefined };
    calls.push(call);
    if (call.method === "GET") return json(200, settings);
    if (reply) return reply(call);
    return json(200, settings);
  });
  vi.stubGlobal("fetch", fetchMock);
  return { calls, fetchMock };
}

const renderCard = async () => {
  mounted = mount(<StockSettingsCard />);
  await act(async () => {});
};

const switchNamed = (name: string) => field(document.body, name) as HTMLInputElement;

describe("StockSettingsCard switches", () => {
  it("shows each switch by its name, on or off as saved", async () => {
    serve();
    await renderCard();
    expect(switchNamed("Sizes, colours and other options").checked).toBe(true);
    expect(switchNamed("Expiry dates").checked).toBe(true);
    expect(switchNamed("Packs sold by the piece").checked).toBe(false);
    expect(switchNamed("Selling prices include GST").checked).toBe(true);
    expect(switchNamed("Sizes, colours and other options").getAttribute("role")).toBe("switch");
  });

  it("gives each feature switch a help line that says products already using it keep it", async () => {
    serve();
    await renderCard();
    for (const name of ["Sizes, colours and other options", "Expiry dates", "Packs sold by the piece"]) {
      const help = document.getElementById(switchNamed(name).getAttribute("aria-describedby") ?? "");
      expect(help?.textContent).toContain("Products that already use it keep it.");
    }
  });
});

describe("StockSettingsCard save", () => {
  it("sends all six fields when one switch changes", async () => {
    const { calls } = serve();
    await renderCard();
    await act(async () => switchNamed("Expiry dates").click());
    await act(async () => button(document.body, "Save stock settings").click());
    expect(calls.find((c) => c.method === "PATCH")).toEqual({
      url: "/api/shop/settings",
      method: "PATCH",
      body: { usesOptions: true, usesExpiry: false, usesPacks: false, pricesIncludeGst: true, lowStockLevel: "5", expiringSoonDays: 7 },
    });
  });

  it("does not enable Save until something changed", async () => {
    serve();
    await renderCard();
    expect(button(document.body, "Save stock settings").disabled).toBe(true);
  });

  it("keeps what was typed when the save is refused, and shows the API's message", async () => {
    serve(() => apiError(400, "VALIDATION", "Please check the highlighted fields and try again."));
    await renderCard();
    typeInto(field(document.body, "Low stock level"), "3");
    await act(async () => button(document.body, "Save stock settings").click());
    expect(field(document.body, "Low stock level").value).toBe("3");
    expect(document.querySelector('[role="alert"]')?.textContent).toBe("Please check the highlighted fields and try again.");
  });

  it("checks the level before sending, and names the field", async () => {
    const { calls } = serve();
    await renderCard();
    typeInto(field(document.body, "Low stock level"), "lots");
    await act(async () => button(document.body, "Save stock settings").click());
    expect(calls.some((c) => c.method === "PATCH")).toBe(false);
    expect(errorFor(field(document.body, "Low stock level"))).toBe("Enter a level such as 5 or 2.5, up to 999999.");
  });

  it("clears a field's error as soon as that field changes", async () => {
    serve();
    await renderCard();
    typeInto(field(document.body, "Low stock level"), "lots");
    await act(async () => button(document.body, "Save stock settings").click());
    expect(errorFor(field(document.body, "Low stock level"))).toBeTruthy();
    typeInto(field(document.body, "Low stock level"), "4");
    expect(errorFor(field(document.body, "Low stock level"))).toBeUndefined();
  });

  it("gives the level and the GST switch the plain help texts", async () => {
    serve();
    await renderCard();
    expect(document.getElementById(field(document.body, "Low stock level").getAttribute("aria-describedby")!.split(" ")[0])?.textContent).toBe("For products without their own level. For example, 5 or 2.5.");
    const gst = document.getElementById(switchNamed("Selling prices include GST").getAttribute("aria-describedby") ?? "");
    expect(gst?.textContent).toBe("On: the price you enter already includes GST. Off: GST is added on top.");
  });

  it("checks the expiry warning is 0 to 365 days before sending", async () => {
    const { calls } = serve();
    await renderCard();
    typeInto(field(document.body, "Days to warn before expiry"), "400");
    await act(async () => button(document.body, "Save stock settings").click());
    expect(calls.some((c) => c.method === "PATCH")).toBe(false);
    expect(errorFor(field(document.body, "Days to warn before expiry"))).toBe("Use 0 to 365 days.");
  });
});

describe("StockSettingsCard loading", () => {
  it("offers to try again when the settings cannot be read", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => apiError(500, "INTERNAL", "Something went wrong. Please try again.")));
    mounted = mount(<StockSettingsCard />);
    await act(async () => {});
    expect(document.querySelector('[role="alert"]')?.textContent).toBe("Something went wrong. Please try again.");
    expect(button(document.body, "Try again")).toBeTruthy();
  });
});

describe("StockSettingsCard edge cases", () => {
  it("does not treat an empty expiry warning as 0 days", async () => {
    const { calls } = serve();
    await renderCard();
    typeInto(field(document.body, "Days to warn before expiry"), "");
    await act(async () => button(document.body, "Save stock settings").click());
    expect(calls.some((c) => c.method === "PATCH")).toBe(false);
    expect(errorFor(field(document.body, "Days to warn before expiry"))).toBe("Use 0 to 365 days.");
  });

  it("sends nothing more while a save is running", async () => {
    const { calls } = serve(() => new Promise<Response>(() => {}));
    await renderCard();
    await act(async () => switchNamed("Expiry dates").click());
    const save = button(document.body, "Save stock settings");
    await act(async () => save.click());
    expect(save.disabled).toBe(true);
    await act(async () => (document.querySelector("form") as HTMLFormElement).requestSubmit());
    expect(calls.filter((c) => c.method === "PATCH")).toHaveLength(1);
  });
});

describe("StockSettingsCard billing settings", () => {
  const billing = { sellWithoutStock: true, showTiles: false, roundBills: true, receiptFooter: "Thank you" };

  it("shows and saves selling without stock, tiles, rounding and the receipt line", async () => {
    Object.assign(settings, billing);
    const { calls } = serve();
    await renderCard();
    expect(switchNamed("Sell even when stock shows too little").checked).toBe(true);
    expect(switchNamed("Show product tiles when billing").checked).toBe(false);
    expect(switchNamed("Round the bill to the nearest rupee").checked).toBe(true);
    expect(switchNamed("Line at the bottom of receipts").value).toBe("Thank you");
    act(() => switchNamed("Sell even when stock shows too little").click());
    typeInto(switchNamed("Line at the bottom of receipts"), "No returns");
    await act(async () => button(document.body, "Save stock settings").click());
    expect(calls.at(-1)!.body).toEqual({ ...stored, ...billing, sellWithoutStock: false, receiptFooter: "No returns" });
  });
});

describe("StockSettingsCard and the return rules", () => {
  it("never sends them back, so it cannot undo what the Returns card saved", async () => {
    Object.assign(settings, { returnMoney: false, returnExchange: true, returnCredit: true, returnDays: 7 });
    const { calls } = serve();
    await renderCard();
    await act(async () => switchNamed("Expiry dates").click());
    await act(async () => button(document.body, "Save stock settings").click());
    expect(Object.keys(calls.at(-1)!.body as object).filter((key) => key.startsWith("return"))).toEqual([]);
    expect(calls.at(-1)!.body).toMatchObject({ usesExpiry: false });
  });
});

describe("StockSettingsCard sends only its own keys", () => {
  it("leaves out the return rules and the loyalty keys that the same answer carries", async () => {
    // The whole of GET /shop/settings. With only store.settings, one loyalty key in the body is a 403.
    Object.assign(settings, {
      sellWithoutStock: true, showTiles: true, roundBills: true, receiptFooter: "",
      returnMoney: true, returnExchange: true, returnCredit: true, returnDays: null,
      loyaltyEnabled: true, earnPoints: 1, earnPer: "100.00", pointsPerRupee: 10, minPoints: 100, offerPercent: "10.00", offerCap: "200.00",
    });
    const { calls } = serve();
    await renderCard();
    await act(async () => switchNamed("Expiry dates").click());
    await act(async () => button(document.body, "Save stock settings").click());
    expect(calls.find((c) => c.method === "PATCH")!.body).toEqual({
      usesOptions: true, usesExpiry: false, usesPacks: false, pricesIncludeGst: true, lowStockLevel: "5", expiringSoonDays: 7,
      sellWithoutStock: true, showTiles: true, roundBills: true, receiptFooter: "",
    });
  });
});
