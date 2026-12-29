// @vitest-environment jsdom
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import DashboardPage from "@/app/(app)/dashboard/page.tsx";
import { useBranch } from "@/lib/branch-store.ts";
import { ALL_PERMISSIONS } from "@/shared/permissions.ts";
import { CARDS, type Card, type DashboardResponse } from "@/shared/dashboard-schemas.ts";
import { apiError, button, json } from "@/test/dom.tsx";
import { B1, B2, makeMe, renderStock, server, settle } from "@/test/stock.tsx";
import type { Reply } from "@/test/products.tsx";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }), usePathname: () => "/dashboard" }));

const figures: DashboardResponse<"figures"> = {
  sales: "99500.00",
  bills: 40,
  items: "120.5",
  before: { sales: "79600.00", bills: 40, items: "0", profit: "0.00" },
  profit: { profit: "33300.00", knownSales: "95300.00", cost: "62000.00", unknownSales: "4200.00", notFinal: "0.00" },
};
const answers: { [C in Card]: DashboardResponse<C> } = {
  figures,
  earned: { month: "2026-12", earned: "4800.00", profit: "33300.00", losses: "1600.00", expenses: "14000.00", charges: "500.00", staff: "12000.00", otherIncome: "0.00", notCounted: "0.00", unknownSales: "4200.00", notFinal: "170.00", open: { monthOver: false, unpaidPeople: 3, waitingExpenses: 2, lossesWithoutCost: 0, usedWithoutCost: 0 }, used: "400.00" },
  attention: {
    lines: [
      { kind: "low_stock", count: 2, branchId: B2, branchName: "Annex" },
      { kind: "expiry", count: 1, branchId: B1, branchName: "Main" },
      { kind: "expenses_waiting", count: 2, branchId: B1, branchName: "Main" },
      { kind: "purchases_unpriced", count: 1, branchId: B1, branchName: "Main" },
      { kind: "supplier_overdue", count: 3, branchId: null, branchName: null },
      { kind: "attendance", count: 4, branchId: B1, branchName: "Main" },
      { kind: "drawer", count: 1, branchId: B1, branchName: "Main" },
    ],
  },
  days: { unit: "day", items: [{ from: "2026-12-27", to: "2026-12-27", sales: "100.00", before: "50.00" }, { from: "2026-12-28", to: "2026-12-28", sales: "200.00", before: "0.00" }] },
  best: { items: [{ productId: "p1", name: "Sourdough", unit: "pcs", qty: "12", sales: "1200.00", profit: null, unknownSales: "1200.00" }] },
  categories: { items: [{ categoryId: null, name: "No category", sales: "900.00", profit: "300.00", unknownSales: "100.00" }] },
  bills: { items: [] },
  money: { drawers: [{ branchId: B1, branchName: "Main", balance: "7900.00" }, { branchId: B2, branchName: "Annex", balance: null }], banks: [] },
  udhaar: { customers: 2, owed: "750.00" },
  dues: { suppliers: 1, owed: "42000.00", overdue: "0.00", final: false },
  attendance: { date: "2026-12-28", present: 3, half: 0, off: 1, holiday: 0, notMarked: 2 },
  consumables: { low: 2, out: 1, soon: 0, used: "640.00", usedWithoutCost: 0 },
  assets: { withPeople: 4, away: 1, serviceDue: 3 },
};

let view: ReturnType<typeof renderStock> | undefined;
let sent: ReturnType<typeof server>["sent"] = [];
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-28T10:00:00Z"));
});
afterEach(() => {
  view?.unmount();
  view = undefined;
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

async function show(routes: Record<string, Reply> = {}, me = makeMe()) {
  const api = server({
    ...Object.fromEntries(CARDS.map((card) => [`GET /dashboard/${card}`, json(200, answers[card])])),
    "PUT /me/dashboard": (init) => json(200, JSON.parse(init.body as string)),
    ...routes,
  });
  sent = api.sent;
  vi.stubGlobal("fetch", api.fetchMock);
  view = renderStock(<DashboardPage />, me);
  await settle();
}
const card = (name: Card) => document.querySelector<HTMLElement>(`[data-card="${name}"]`)!;
const shown = () => [...document.querySelectorAll<HTMLElement>("[data-card]")].map((el) => el.dataset.card);
const press = async (name: string, within: ParentNode = document.body) => {
  await act(async () => {
    const found = button(within, name);
    found.focus();
    found.click();
  });
  await settle();
};
const choose = async (label: string, value: string) => {
  await act(async () => {
    const select = document.querySelector<HTMLSelectElement>(`select[aria-label="${label}"]`)!;
    select.value = value;
    select.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await settle();
};
const asked = (name: Card) => sent.filter((s) => s.path.startsWith(`/dashboard/${name}?`)).map((s) => s.path.split("?")[1]);

describe("Dashboard", () => {
  it("asks only for the cards the person has the right to", async () => {
    await show({}, makeMe({ role: "Staff", permissions: ["dashboard.view", "bill.history"] }));
    // No line of "Needs attention" is theirs, so that card could only claim what it cannot know.
    expect(shown()).toEqual(["figures", "days", "best", "categories", "bills"]);
    expect(sent.map((s) => s.path.split("?")[0])).toEqual(["/dashboard/figures", "/dashboard/days", "/dashboard/best", "/dashboard/categories", "/dashboard/bills"]);
  });

  it("is refused without dashboard.view", async () => {
    await show({}, makeMe({ role: "Staff", permissions: ["bill.history"] }));
    expect(document.body.textContent).toContain("You don't have permission to do that.");
    expect(sent).toEqual([]);
  });

  it("asks every card again for another period and branch, with compare=month only for the month", async () => {
    await show();
    for (const name of CARDS) expect(asked(name)).toEqual([name === "days" ? "from=2026-12-22&to=2026-12-28" : "from=2026-12-28&to=2026-12-28"]); // one day would be no line
    await press("Month");
    for (const name of CARDS) expect(asked(name).at(-1)).toBe("from=2026-12-01&to=2026-12-28&compare=month");
    await choose("Branch", B2);
    for (const name of CARDS) expect(asked(name).at(-1)).toBe(`from=2026-12-01&to=2026-12-28&compare=month&branch=${B2}`);
    expect(card("figures").textContent).toContain("Annex, December 2026");
  });

  it("draws the sales against those before, the steps to what was earned, and the shares, with the figures beside", async () => {
    await show({ "GET /dashboard/categories": json(200, { items: [{ categoryId: "c1", name: "Bread", sales: "900.00" }, { categoryId: "c2", name: "Cakes", sales: "100.00" }, { categoryId: null, name: "Round-off", sales: "-0.40" }] }) });
    expect(card("days").textContent).toContain("Sales, 7 days to 28 Dec");
    expect([...card("days").querySelectorAll("tr")].map((r) => r.textContent)).toEqual(["SalesThe 7 days before", expect.stringMatching(/27 .*₹100₹50$/), expect.stringMatching(/28 .*₹200₹0$/)]);
    for (const [name, label] of [["earned", "Really earned in December 2026"], ["categories", "Share of each category"], ["attendance", "Attendance today"]] as const)
      expect(card(name).querySelector(`[role="group"][aria-label="${label}"] svg`), name).not.toBeNull();
    expect(card("categories").textContent).toContain("Bread₹900");
    expect(card("categories").querySelectorAll("[data-dot]")).toHaveLength(2); // none for the round-off
    await press("Month");
    expect(card("days").textContent).toContain("Sales by day");
  });

  it("draws no ring where a category is below zero or alone, and no line of the days before when nothing was sold on them", async () => {
    await show({
      "GET /dashboard/categories": json(200, { items: [{ categoryId: "c1", name: "Bread", sales: "900.00" }, { categoryId: "c2", name: "Cakes", sales: "-100.00" }] }),
      "GET /dashboard/days": json(200, { unit: "day", items: [{ from: "2026-12-28", to: "2026-12-28", sales: "200.00", before: "0.00" }] }),
    });
    expect(card("categories").querySelector("svg.recharts-surface")).toBeNull();
    expect(card("days").querySelector("li")).toBeNull();
  });

  it("keeps the newest answer when an older one arrives after it", async () => {
    let late!: (response: Response) => void;
    await show({
      "GET /dashboard/figures": (_init, url) =>
        url.searchParams.get("from") === "2026-12-28" ? new Promise<Response>((resolve) => (late = resolve)) : json(200, { ...figures, sales: "777.00" }),
    });
    await press("7 days");
    await act(async () => late(json(200, { ...figures, sales: "111.00" })));
    await settle();
    expect(card("figures").textContent).toContain("₹777");
    expect(card("figures").textContent).not.toContain("₹111");
  });

  it("compares with words, and names the profit without a known cost", async () => {
    await show();
    const text = card("figures").textContent!;
    expect(text).toContain("All branches, today");
    expect(text).toContain("Up 25% from ₹79,600");
    expect(text).toContain("Same as before: 40");
    expect(text).toContain("Before: 0"); // nothing to divide by
    expect(text).toContain("Compared with yesterday.");
    expect(text).toContain("Without cancelled bills");
    expect(text).toContain("Sales with a known cost ₹95,300, less their cost ₹62,000.");
    expect(text).toContain("₹4,200 of sales have no known cost, so the profit leaves them out.");
    // Not a selector on href: jsdom cannot match "&period=" in one.
    const link = [...card("figures").querySelectorAll("a")].find((a) => a.textContent === "See products")!;
    expect(link.getAttribute("href")).toBe("/reports?report=profit-product&period=today&from=2026-12-28&to=2026-12-28");
  });

  it("says when there is nothing to compare with, and shows no profit when no cost is known", async () => {
    await show({ "GET /dashboard/figures": json(200, { ...figures, before: null, profit: { profit: "0.00", knownSales: "0.00", cost: "0.00", unknownSales: "99500.00", notFinal: "0.00" } }) });
    const text = card("figures").textContent!;
    expect(text).toContain("Nothing to compare with: nothing was sold yesterday.");
    expect(text).not.toContain("%");
    expect(text).toContain("Not known");
    expect(card("best").textContent).toContain("Profit not known");
  });

  it("compares the profit only when every sale's cost is known, now and before", async () => {
    const known = { ...figures, before: { ...figures.before!, profit: "30000.00" }, profit: { ...figures.profit!, unknownSales: "0.00" } };
    let now: DashboardResponse<"figures"> = figures;
    await show({ "GET /dashboard/figures": () => json(200, now) });
    expect(card("figures").textContent).not.toContain("Before: ₹0"); // some sales now have no known cost
    now = known;
    await press("7 days");
    expect(card("figures").textContent).toContain("Up 11% from ₹30,000");
    now = { ...known, before: { ...figures.before!, profit: undefined } }; // the API leaves it out
    await press("Month");
    expect(card("figures").textContent).toContain("₹33,300");
    expect(card("figures").textContent).not.toContain("Up 11%");
  });

  it("keeps Today on today past midnight", async () => {
    await show();
    vi.setSystemTime(new Date("2026-12-29T10:00:00Z"));
    await press("My cards"); // anything that draws the page again
    expect(asked("figures").at(-1)).toBe("from=2026-12-29&to=2026-12-29");
    expect(card("figures").textContent).toContain("All branches, today");
  });

  it("says All your branches to someone who is not the Owner", async () => {
    await show({}, makeMe({ role: "Staff", permissions: ["dashboard.view"] }));
    expect(card("figures").textContent).toContain("All your branches, today");
    expect(document.querySelector('select[aria-label="Branch"]')!.textContent).toContain("All your branches");
  });

  it("shows what the shop really earned with the month's name and what is not complete", async () => {
    await show();
    const text = card("earned").textContent!;
    expect(text).toContain("Really earned in December 2026");
    expect(text).toContain("₹4,800");
    expect(text).toContain("−₹14,000");
    for (const line of ["The month isn't over", "3 people's pay isn't confirmed", "2 expenses wait for approval", "₹4,200 of sales have no known cost", "₹170 of the goods' cost is not final"]) expect(text).toContain(line);
  });

  it("shows one card failing, with Try again, beside the others", async () => {
    let fail = true;
    await show({ "GET /dashboard/udhaar": () => (fail ? apiError(500, "INTERNAL", "Broken.") : json(200, answers.udhaar)) });
    expect(card("udhaar").querySelector('[role="alert"]')!.textContent).toBe("This could not be loaded. Broken.");
    expect(card("dues").textContent).toContain("₹42,000");
    fail = false;
    await press("Try again", card("udhaar"));
    expect(card("udhaar").textContent).toContain("₹750");
    expect(asked("dues")).toHaveLength(1);
  });

  it("opens each line of Needs attention on its filtered page, in that line's branch", async () => {
    await show();
    const links = [...card("attention").querySelectorAll("a")];
    expect(links.map((a) => a.getAttribute("href"))).toEqual([
      "/stock?status=low",
      "/stock?status=expiring",
      "/expenses?state=waiting",
      "/purchases?state=prices_missing",
      "/purchases?tab=suppliers&sort=overdue",
      "/staff?tab=attendance",
      "/cashbook",
    ]);
    expect(links[0]!.textContent).toContain("2 products are low or out");
    expect(links[0]!.textContent).toContain("Annex");
    expect(useBranch.getState().activeBranchId).toBe(B1);
    links[0]!.addEventListener("click", (e) => e.preventDefault());
    act(() => links[0]!.click());
    expect(useBranch.getState().activeBranchId).toBe(B2);
  });

  it("says Nothing needs your attention", async () => {
    await show({ "GET /dashboard/attention": json(200, { lines: [] }) });
    expect(card("attention").textContent).toContain("Nothing needs your attention.");
  });

  const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]')!;
  const saved = () => sent.filter((s) => s.method === "PUT").map((s) => s.body);

  it("hides and moves cards with buttons, keeps the focus, and saves", async () => {
    await show();
    await press("My cards");
    await press("Hide Really earned", dialog());
    expect(shown().slice(0, 2)).toEqual(["figures", "attention"]);
    // Past the hidden card first, as the list shows it, then past the figures.
    await press("Move Needs attention up", dialog());
    await press("Move Needs attention up", dialog());
    expect(shown().slice(0, 2)).toEqual(["attention", "figures"]);
    expect(document.activeElement!.getAttribute("aria-label")).toBe("Move Needs attention up");
    expect(saved().at(-1)).toEqual({ hidden: ["earned"], order: ["attention", "figures", "earned", ...CARDS.slice(3)] });
    expect(button(dialog(), "Move Needs attention up").getAttribute("aria-disabled")).toBe("true");
    await press("Show Really earned", dialog());
    expect(shown().slice(0, 3)).toEqual(["attention", "figures", "earned"]);
  });

  it("puts the cards back when saving fails, and offers Try again", async () => {
    let fail = true;
    await show({ "PUT /me/dashboard": (init) => (fail ? apiError(500, "INTERNAL", "Broken.") : json(200, JSON.parse(init.body as string))) });
    await press("My cards");
    await press("Hide Really earned", dialog());
    expect(shown()).toContain("earned");
    expect(dialog().querySelector('[role="alert"]')!.textContent).toContain("Not saved. Broken.");
    fail = false;
    await press("Try again", dialog());
    expect(shown()).not.toContain("earned");
    expect(dialog().querySelector('[role="alert"]')).toBeNull();
  });

  it("says a change may not have been saved when the answer was lost", async () => {
    await show({ "PUT /me/dashboard": () => Promise.reject(new TypeError("Failed to fetch")) });
    await press("My cards");
    await press("Hide Really earned", dialog());
    expect(dialog().querySelector('[role="alert"]')!.textContent).toMatch(/^This may not have been saved\./);
  });

  it("keeps the card that stood in when another is shown", async () => {
    await show({}, makeMe({ role: "Staff", permissions: ["dashboard.view"], dashboard: { hidden: ["figures", "days", "best", "categories"], order: [...CARDS] } }));
    expect(shown()).toEqual(["figures"]);
    await press("My cards");
    await press("Show Best sellers", dialog());
    expect(shown()).toEqual(["figures", "best"]);
  });

  it("always keeps one card", async () => {
    await show({}, makeMe({ role: "Staff", permissions: ALL_PERMISSIONS.filter((k) => k === "dashboard.view"), dashboard: { hidden: ["figures", "days", "best"], order: [...CARDS] } }));
    expect(shown()).toEqual(["categories"]);
    await press("My cards");
    await press("Hide Sales by category", dialog());
    expect(shown()).toEqual(["categories"]);
    expect(saved()).toEqual([]);
    expect(dialog().textContent).toContain("At least one card stays.");
  });
});

describe("consumables and assets", () => {
  const links = (name: Card) => [...card(name).querySelectorAll("a")].map((a) => a.getAttribute("href"));
  const earned = (o: object) => json(200, { ...answers.earned, ...o });

  it("come at the end of an order saved before them", async () => {
    await show({}, { ...makeMe(), dashboard: { hidden: [], order: ["dues", "figures", "attendance"] } });
    expect(shown().slice(0, 3)).toEqual(["dues", "figures", "attendance"]);
    expect(shown().slice(-2)).toEqual(["consumables", "assets"]);
  });

  it("have a card each, for who has the right", async () => {
    await show();
    for (const part of ["Low2", "Out1", "Used this month₹640"]) expect(card("consumables").textContent).toContain(part);
    expect(links("consumables")).toEqual(["/consumables"]);
    for (const part of ["With people4", "Away for repair1", "Service due3"]) expect(card("assets").textContent).toContain(part);
    expect(links("assets")).toEqual(["/assets", "/assets?state=person", "/assets?state=repair", "/assets?due=service"]);
  });

  it("show no amount used without the price right, and no card without the right", async () => {
    const me = makeMe({ role: "Staff", permissions: ["dashboard.view", "consumables.view"] });
    await show({ "GET /dashboard/consumables": json(200, { low: 0, out: 0, soon: 0 }) }, me);
    expect(shown()).toContain("consumables");
    expect(shown()).not.toContain("assets");
    expect(card("consumables").textContent).not.toContain("Used this month");
    // Someone with only these rights still has lines of their own.
    expect(shown()).toContain("attention");
  });

  it("open a tile's assets in the branch chosen", async () => {
    await show();
    await choose("Branch", B2);
    expect(links("assets")[1]).toBe(`/assets?state=person&branch=${B2}`);
  });

  it("name what needs attention and open it in the line's branch", async () => {
    const line = (kind: string, count: number) => ({ kind, count, branchId: B2, branchName: "Annex" });
    await show({ "GET /dashboard/attention": json(200, { lines: [line("consumablesLow", 1), line("consumablesOut", 2), line("serviceDue", 1), line("warrantyEnds", 2), line("awayLong", 1)] }) });
    const found = [...card("attention").querySelectorAll("a")];
    expect(found.map((a) => a.getAttribute("href"))).toEqual([
      "/consumables?status=low",
      "/consumables?status=out",
      `/assets?due=service&branch=${B2}`,
      `/assets?due=warranty&branch=${B2}`,
      `/assets?due=away&branch=${B2}`,
    ]);
    const words = ["1 consumable is running low", "2 consumables are out", "1 asset is due for service", "2 assets have a warranty that ends soon", "1 asset has been away for repair for more than 14 days"];
    words.forEach((w, i) => expect(found[i]!.textContent).toContain(w));
    found[0]!.addEventListener("click", (e) => e.preventDefault());
    act(() => found[0]!.click());
    expect(useBranch.getState().activeBranchId).toBe(B2);
  });

  it("send the asset line's branch also with one branch, since the register shows archived ones too", async () => {
    const me = makeMe({ branches: [{ id: B1, name: "Main", code: "MN", isOpen: true }] });
    await show({ "GET /dashboard/attention": json(200, { lines: [{ kind: "serviceDue", count: 1, branchId: B1, branchName: "Main" }] }) }, me);
    expect(links("attention")).toEqual([`/assets?due=service&branch=${B1}`]);
  });

  it.each([
    [1, "1 use has no known cost"],
    [3, "3 uses have no known cost"],
  ])("name the uses left out of Used this month: %i", async (usedWithoutCost, words) => {
    await show({ "GET /dashboard/consumables": json(200, { low: 0, out: 0, soon: 0, used: "0.00", usedWithoutCost }) });
    expect(card("consumables").textContent).toContain(words);
  });

  it("say nothing of costs when every use has one", async () => {
    await show();
    expect(card("consumables").textContent).not.toContain("no known cost");
  });

  it("put Used in the shop between Losses and Expenses", async () => {
    await show();
    expect([...card("earned").querySelectorAll("dt")].map((d) => d.textContent)).toEqual(["Profit on goods", "Losses", "Used in the shop", "Expenses", "Charges on purchases", "Staff pay", "Other income", "Really earned"]);
    expect(card("earned").textContent).toContain("−₹400");
    expect(card("earned").textContent).not.toContain("Not counted:");
  });

  it("name what was not counted for assets, only when there is something, and uses without a cost", async () => {
    await show({ "GET /dashboard/earned": earned({ assetsBought: "36000.00", assetsSold: "5000.00", open: { ...answers.earned.open, usedWithoutCost: 2 } }) });
    expect(card("earned").textContent).toContain("Not counted: ₹36,000 for assets, ₹5,000 from assets sold.");
    expect(card("earned").textContent).toContain("2 uses have no known cost");
    view!.unmount();
    await show({ "GET /dashboard/earned": earned({ assetsBought: "0.00", assetsSold: "5000.00" }) });
    expect(card("earned").textContent).toContain("Not counted: ₹5,000 from assets sold.");
    view!.unmount();
    await show({ "GET /dashboard/earned": earned({ assetsBought: "0.00", assetsSold: "0.00" }) });
    expect(card("earned").textContent).not.toContain("Not counted:");
  });
});
