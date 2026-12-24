// @vitest-environment jsdom
import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SessionProvider } from "@/components/system/SessionProvider.tsx";
import { button, field, json, makeMe, mount, typeInto } from "@/test/dom.tsx";
import { LoyaltyCard } from "./LoyaltyCard.tsx";
import { Settings } from "./Settings.tsx";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }), usePathname: () => "/settings" }));

const stored = { loyaltyEnabled: false, earnPoints: 1, earnPer: "100.00", pointsPerRupee: 10, minPoints: 100, offerPercent: "10.00", offerCap: "200.00" };
let mounted: ReturnType<typeof mount> | undefined;
afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
  vi.unstubAllGlobals();
});
type Call = { method: string; body: unknown };
async function render(settings: Record<string, unknown> = stored) {
  const calls: Call[] = [];
  let now = settings;
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
    const call = { method: init?.method ?? "GET", body: init?.body ? JSON.parse(init.body as string) : undefined };
    calls.push(call);
    if (call.method === "PATCH") now = { ...now, ...(call.body as object) };
    return json(200, now);
  }));
  mounted = mount(
    <SessionProvider me={makeMe()}>
      <LoyaltyCard />
    </SessionProvider>,
  );
  await act(async () => {});
  return calls;
}
const box = (label: string) => field(document.body, label) as HTMLInputElement;
const type = (label: string, value: string) => act(async () => typeInto(box(label), value));
const flip = () => act(async () => box("Reward returning customers").click());
const save = () => act(async () => button(document.body, "Save").click());
const example = () => document.querySelector("[data-rule]")?.textContent;

describe("LoyaltyCard", () => {
  it("says nothing of points or offers while off, until it is switched on", async () => {
    await render();
    expect(document.body.innerHTML).not.toMatch(/point|offer|birthday|anniversary/i);
    await flip();
    expect(example()).toBe("A bill of ₹1,000 earns 10 points, worth ₹1.");
  });

  it("sends its own seven keys and nothing else", async () => {
    const calls = await render();
    await flip();
    await save();
    expect(calls.filter((c) => c.method === "PATCH").map((c) => c.body)).toEqual([
      { loyaltyEnabled: true, earnPoints: 1, earnPer: "100.00", pointsPerRupee: 10, minPoints: 100, offerPercent: "10.00", offerCap: "200.00" },
    ]);
  });

  it("can be switched off with a number box left empty", async () => {
    const calls = await render({ ...stored, loyaltyEnabled: true });
    await type("Points for each full amount", "");
    await flip();
    await save();
    expect(calls.filter((c) => c.method === "PATCH").map((c) => c.body)).toEqual([{ loyaltyEnabled: false }]);
  });

  it("follows what is typed in its example", async () => {
    await render({ ...stored, loyaltyEnabled: true });
    await type("Points for each full amount", "5");
    await type("Full amount", "250");
    expect(example()).toBe("A bill of ₹1,000 earns 20 points, worth ₹2.");
    await type("Full amount", "2000");
    expect(example()).toBe("A bill of ₹1,000 earns no points.");
  });

  it.each([
    ["Points that make ₹1", "0", "Use 1 to 1,000 points."],
    ["Full amount", "0", "Enter an amount of 1 or more."],
    ["Offer, percent off", "101", "A percentage can be up to 100."],
    ["Fewest points that can be used", "x", "Use 0 to 1,000,000 points."],
  ])("refuses %s of %s", async (label, value, message) => {
    const calls = await render({ ...stored, loyaltyEnabled: true });
    await type(label, value);
    await save();
    expect(document.body.textContent).toContain(message);
    expect(calls.filter((c) => c.method === "PATCH")).toEqual([]);
  });

  it.each([
    [["loyalty.settings"], true],
    [["store.settings"], false],
  ] as const)("is on the Shop tab only with loyalty.settings: %j", async (permissions, shown) => {
    vi.stubGlobal("fetch", vi.fn(async () => json(200, stored)));
    mounted = mount(
      <SessionProvider me={makeMe({ role: "Staff", permissions: [...permissions] })}>
        <Settings />
      </SessionProvider>,
    );
    await act(async () => {});
    expect(document.body.textContent!.includes("Loyalty")).toBe(shown);
  });
});
