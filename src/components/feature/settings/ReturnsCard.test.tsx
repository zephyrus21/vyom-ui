// @vitest-environment jsdom
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { apiError, button, errorFor, field, json, mount, typeInto } from "@/test/dom.tsx";
import { ReturnsCard, returnRule } from "./ReturnsCard.tsx";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

const core = { usesOptions: true, usesExpiry: true, usesPacks: false, pricesIncludeGst: true, lowStockLevel: "5", expiringSoonDays: 7 };
const stored = { ...core, sellWithoutStock: true, showTiles: true, roundBills: true, receiptFooter: "", returnMoney: true, returnExchange: true, returnCredit: true, returnDays: null as number | null };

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
function serve(reply?: (call: Call) => Response | Promise<Response> | undefined) {
  const calls: Call[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const call = { url, method: init?.method ?? "GET", body: init?.body ? JSON.parse(init.body as string) : undefined };
    calls.push(call);
    const own = reply?.(call);
    if (own) return own;
    if (call.method === "PATCH") settings = { ...settings, ...(call.body as object) };
    return json(200, settings);
  }));
  return { calls };
}
const renderCard = async () => {
  mounted = mount(<ReturnsCard />);
  await act(async () => {});
};
const box = (name: string) => field(document.body, name) as HTMLInputElement;
const flip = (name: string) => act(async () => box(name).click());
const save = () => button(document.body, "Save return rules");
const sentence = () => document.querySelector("[data-rule]")!.textContent;
const patches = (calls: Call[]) => calls.filter((c) => c.method === "PATCH");

describe("returnRule", () => {
  const can = "The shop can take goods back";
  it.each([
    [true, true, true, `${can} to give money back, exchange them or give credit for next time, with no time limit.`],
    [true, true, false, `${can} to give money back or exchange them, with no time limit.`],
    [true, false, true, `${can} to give money back or give credit for next time, with no time limit.`],
    [false, true, true, `${can} to exchange them or give credit for next time, with no time limit.`],
    [true, false, false, `${can} only to give money back, with no time limit.`],
    [false, true, false, `${can} only to exchange them, with no time limit.`],
    [false, false, true, `${can} only to give credit for next time, with no time limit.`],
    [false, false, false, "Nothing is taken back; a whole bill can still be cancelled."],
  ])("money %s, exchange %s, credit %s", (returnMoney, returnExchange, returnCredit, expected) => {
    expect(returnRule({ returnMoney, returnExchange, returnCredit }, null)).toBe(expected);
  });

  it("names the limit, and who can pass it", () => {
    const rules = { returnMoney: true, returnExchange: false, returnCredit: false };
    expect(returnRule(rules, 7)).toBe(`${can} only to give money back, up to 7 days after the day of the bill (later only with “Return outside the rules”).`);
    expect(returnRule(rules, 1)).toContain("up to 1 day after");
    // A half typed number: say nothing about time.
    expect(returnRule(rules, undefined)).toBe(`${can} only to give money back.`);
    expect(returnRule({ returnMoney: false, returnExchange: false, returnCredit: false }, 7)).toBe("Nothing is taken back; a whole bill can still be cancelled.");
  });
});

describe("ReturnsCard", () => {
  it("shows the stored rules", async () => {
    Object.assign(settings, { returnMoney: false, returnDays: 30 });
    serve();
    await renderCard();
    expect([box("Money back").checked, box("Exchange").checked, box("Credit for next time").checked]).toEqual([false, true, true]);
    expect(box("Time limit in days").value).toBe("30");
    expect(sentence()).toContain("up to 30 days");
    expect(save().getAttribute("aria-disabled")).toBe("true");
  });

  it("sends its four rules and nothing else, without reading again first", async () => {
    const { calls } = serve();
    await renderCard();
    // Another screen changed stock and billing settings meanwhile.
    Object.assign(settings, { usesPacks: true, lowStockLevel: "9", roundBills: false });
    await flip("Money back");
    typeInto(box("Time limit in days"), " 14 ");
    const before = calls.length;
    await act(async () => save().click());
    expect(calls.slice(before).map((c) => [c.method, c.body])).toEqual([["PATCH", { returnMoney: false, returnExchange: true, returnCredit: true, returnDays: 14 }]]);
    expect(settings).toMatchObject({ usesPacks: true, lowStockLevel: "9", roundBills: false });
    expect(box("Time limit in days").value).toBe("14");
    expect(save().getAttribute("aria-disabled")).toBe("true");
  });

  it("sends an emptied limit as no limit", async () => {
    settings.returnDays = 7;
    const { calls } = serve();
    await renderCard();
    typeInto(box("Time limit in days"), "");
    await act(async () => save().click());
    expect(patches(calls)[0]!.body).toMatchObject({ returnDays: null });
  });

  it.each(["0", "366", "1.5", "a week"])("refuses %s days before anything is sent", async (days) => {
    const { calls } = serve();
    await renderCard();
    const before = calls.length;
    typeInto(box("Time limit in days"), days);
    await act(async () => save().click());
    expect(calls.length).toBe(before);
    expect(errorFor(box("Time limit in days"))).toBe("Use 1 to 365 days.");
  });

  it("keeps what was typed when the save fails, says why, and can be saved again", async () => {
    let fail = true;
    const { calls } = serve((call) => (fail && call.method === "PATCH" ? apiError(500, "INTERNAL", "Something went wrong. Please try again.") : undefined));
    await renderCard();
    await flip("Exchange");
    await act(async () => save().click());
    expect(document.querySelector('[role="alert"]')?.textContent).toBe("Something went wrong. Please try again.");
    expect(box("Exchange").checked).toBe(false);
    fail = false;
    await act(async () => save().click());
    expect(patches(calls)).toHaveLength(2);
  });

  it("ignores a second press while saving", async () => {
    const { calls } = serve((call) => (call.method === "PATCH" ? new Promise<Response>(() => {}) : undefined));
    await renderCard();
    await flip("Exchange");
    await act(async () => save().click());
    const form = document.querySelector("form")!;
    await act(async () => form.requestSubmit());
    expect(patches(calls)).toHaveLength(1);
  });

  it("offers to try again when the rules cannot be read", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => apiError(500, "INTERNAL", "Something went wrong. Please try again.")));
    await renderCard();
    expect(document.querySelector('[role="alert"]')?.textContent).toBe("Something went wrong. Please try again.");
    expect(button(document.body, "Try again")).toBeTruthy();
  });
});
