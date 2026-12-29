// @vitest-environment jsdom
import { act } from "react";
import { hydrateRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SessionProvider } from "@/components/system/SessionProvider.tsx";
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

const todayAnswer: DashboardResponse<"today"> = {
  sales: "1200.00",
  before: "1000.00",
  hours: [
    { hour: 9, sales: "300.00", before: "200.00" },
    { hour: 10, sales: "0.00", before: "400.00" },
    { hour: 11, sales: "900.00", before: "400.00" },
  ],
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
    "GET /dashboard/today": json(200, todayAnswer),
    "PUT /me/dashboard": (init) => json(200, JSON.parse(init.body as string)),
    ...routes,
  });
  sent = api.sent;
  vi.stubGlobal("fetch", api.fetchMock);
  view = renderStock(<DashboardPage />, me);
  await settle();
}
const card = (name: string) => document.querySelector<HTMLElement>(`[data-card="${name}"]`)!;
// The cards, in the order drawn. "today" is the band on a phone, not a card: it can't be hidden or ordered.
const shown = () => [...document.querySelectorAll<HTMLElement>("[data-card]")].map((el) => el.dataset.card ?? "").filter((name) => name !== "today");
const rowsOf = (el: ParentNode) => [...el.querySelectorAll("tr")].map((row) => row.textContent);
const wideScreen = () => vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} }));
const linksOf = (name: string) => [...card(name).querySelectorAll("a")].map((a) => a.getAttribute("href"));
const figuresStrip = () => [...card("figures").querySelectorAll("[data-figure]")].map((el) => el.getAttribute("data-figure"));
const figureOf = (label: string) => card("figures").querySelector(`[data-figure="${label}"]`)!.textContent;
const columnOf = (side: "left" | "right") => [...document.querySelectorAll<HTMLElement>(`[data-column="${side}"] [data-card]`)].map((el) => el.dataset.card);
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
const asked = (name: string) => sent.filter((s) => s.path.startsWith(`/dashboard/${name}?`)).map((s) => s.path.split("?")[1]);

describe("Dashboard", () => {
  it("asks only for the cards the person has the right to", async () => {
    await show({}, makeMe({ role: "Staff", permissions: ["dashboard.view", "bill.history"] }));
    // No line of "Needs attention" is theirs, so that card could only claim what it cannot know.
    expect(shown()).toEqual(["figures", "days", "bills", "best", "categories"]);
    // The band asks for today on a phone; the figures are asked for by the page, so the order of the requests is not the cards'.
    expect(sent.map((s) => s.path.split("?")[0]).sort()).toEqual(["/dashboard/best", "/dashboard/bills", "/dashboard/categories", "/dashboard/days", "/dashboard/figures", "/dashboard/today"]);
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
    // On a phone To do comes first, whatever the order.
    expect(shown().slice(0, 2)).toEqual(["attention", "figures"]);
    // The default order has To do right after the figures: one move takes it past them.
    await press("Move Needs attention up", dialog());
    expect(shown().slice(0, 2)).toEqual(["attention", "figures"]);
    expect(document.activeElement!.getAttribute("aria-label")).toBe("Move Needs attention up");
    expect(saved().at(-1)).toEqual({ hidden: ["earned"], order: ["attention", "figures", ...CARDS.slice(2)] });
    expect(button(dialog(), "Move Needs attention up").getAttribute("aria-disabled")).toBe("true");
    await press("Show Really earned", dialog());
    expect(shown().slice(0, 3)).toEqual(["attention", "figures", "days"]);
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
    // To do first on a phone, then the order saved.
    expect(shown().slice(0, 4)).toEqual(["attention", "dues", "figures", "attendance"]);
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

describe("on a phone", () => {
  it("opens with Sold today: the amount, the change from last Monday by now, and the hours", async () => {
    await show();
    const band = card("today");
    expect(band.textContent).toContain("Sold today");
    expect(band.textContent).toContain("₹1,200");
    expect(band.textContent).toContain("₹200 more");
    expect(band.textContent).toContain("than last Monday by now");
    expect(rowsOf(band)).toEqual(["TodayLast Monday", "9 am₹300₹200", "10 am₹0₹400", "11 am₹900₹400"]);
  });

  it("claims no comparison where nothing was sold last Monday", async () => {
    await show({ "GET /dashboard/today": json(200, { sales: "1200.00", before: null, hours: [{ hour: 9, sales: "1200.00", before: "0.00" }] }) });
    expect(card("today").textContent).toContain("₹1,200");
    expect(card("today").textContent).not.toContain("than last");
  });

  it("draws no chart of hours when nothing was sold", async () => {
    await show({ "GET /dashboard/today": json(200, { sales: "0.00", before: null, hours: [] }) });
    expect(card("today").textContent).toContain("Sold today");
    expect(card("today").querySelector('[role="group"]')).toBeNull();
  });

  it("leaves the cards standing when Sold today fails, and tries again there", async () => {
    let fail = true;
    await show({ "GET /dashboard/today": () => (fail ? apiError(500, "INTERNAL", "Broken.") : json(200, todayAnswer)) });
    expect(card("today").querySelector('[role="alert"]')!.textContent).toBe("This could not be loaded. Broken.");
    expect(card("figures").textContent).toContain("₹99,500");
    fail = false;
    await press("Try again", card("today"));
    expect(card("today").textContent).toContain("₹1,200");
    expect(asked("today")).toHaveLength(2);
  });

  it("puts To do first, then the person's order, with My cards after To do and the heading for screen readers only", async () => {
    await show();
    expect(shown().slice(0, 3)).toEqual(["attention", "figures", "days"]);
    expect(card("attention").compareDocumentPosition(button(document.body, "My cards")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(document.querySelector("h1")!.textContent).toBe("Dashboard");
    expect(document.querySelector("h1")!.className).toContain("sr-only");
    expect(card("attention").getAttribute("aria-label")).toBe("To do");
  });

  it("keeps To do hidden when it is hidden", async () => {
    await show({}, makeMe({ dashboard: { hidden: ["attention"], order: [...CARDS] } }));
    expect(shown()[0]).toBe("figures");
    expect(shown()).not.toContain("attention");
  });
});

describe("from 1024 px", () => {
  beforeEach(() => wideScreen());

  it("has no band and asks nothing for today", async () => {
    await show();
    expect(document.querySelector('[data-card="today"]')).toBeNull();
    expect(sent.some((s) => s.path.startsWith("/dashboard/today"))).toBe(false);
  });

  it("puts the figures on top as a strip of four, then two columns, each in the person's order", async () => {
    await show();
    expect(figuresStrip()).toEqual(["Sales", "Bills", "In the drawer", "Owed to you"]);
    expect(columnOf("left")).toEqual(["days", "bills", "earned", "categories"]);
    expect(columnOf("right")).toEqual(["attention", "best", "money", "dues", "attendance", "consumables", "assets"]);
    expect(shown()).not.toContain("udhaar"); // the strip says what it says
    expect(card("attention").getAttribute("aria-label")).toBe("Needs attention");
  });

  it("leaves out a figure without its right, and asks nothing for it", async () => {
    await show({}, makeMe({ role: "Staff", permissions: ["dashboard.view", "bill.history", "customers.view"] }));
    expect(figuresStrip()).toEqual(["Sales", "Bills", "Owed to you"]);
    expect(sent.some((s) => s.path.startsWith("/dashboard/money"))).toBe(false);
  });

  it("leaves out the drawer figure when its card is hidden, and asks nothing for it", async () => {
    await show({}, makeMe({ dashboard: { hidden: ["money"], order: [...CARDS] } }));
    expect(figuresStrip()).toEqual(["Sales", "Bills", "Owed to you"]);
    expect(sent.some((s) => s.path.startsWith("/dashboard/money"))).toBe(false);
  });

  it("draws Udhaar as a card again when the figures are hidden, and there is no strip", async () => {
    await show({}, makeMe({ dashboard: { hidden: ["figures"], order: [...CARDS] } }));
    expect(document.querySelector('[data-figure]')).toBeNull();
    expect(shown()).toContain("udhaar");
    expect(sent.some((s) => s.path.startsWith("/dashboard/figures"))).toBe(false);
  });

  it("sums the drawers, and says Not counted yet only when none is counted", async () => {
    await show({ "GET /dashboard/money": json(200, { drawers: [{ branchId: B1, branchName: "Main", balance: "7900.00" }, { branchId: B2, branchName: "Annex", balance: "100.00" }], banks: [] }) });
    expect(figureOf("In the drawer")).toContain("₹8,000");
    view!.unmount();
    await show({ "GET /dashboard/money": json(200, { drawers: [{ branchId: B1, branchName: "Main", balance: "7900.00" }, { branchId: B2, branchName: "Annex", balance: null }], banks: [] }) });
    expect(figureOf("In the drawer")).toContain("₹7,900");
    expect(figureOf("In the drawer")).toContain("Annex not counted yet");
    expect(figureOf("In the drawer")).not.toContain("Not counted yet");
    view!.unmount();
    await show({ "GET /dashboard/money": json(200, { drawers: [{ branchId: B1, branchName: "Main", balance: null }], banks: [] }) });
    expect(figureOf("In the drawer")).toContain("Not counted yet");
  });

  it("opens each figure on its page where the person may, and says the same words as before", async () => {
    await show();
    expect(linksOf("figures")).toEqual(expect.arrayContaining(["/bills", "/cashbook", "/customers"]));
    expect(figureOf("Bills")).toContain("on average");
    expect(figureOf("Owed to you")).toContain("Owed by 2 customers, in the whole shop.");
    const text = card("figures").textContent!;
    expect(text).toContain("Up 25% from ₹79,600");
    expect(text).toContain("Compared with yesterday.");
    expect(text).toContain("Sales with a known cost ₹95,300, less their cost ₹62,000.");
    expect(text).toContain("₹4,200 of sales have no known cost, so the profit leaves them out.");
  });

  it("leaves New bill to the top of the page, which has it there", async () => {
    await show();
    expect(document.querySelector('a[href="/billing"]')).toBeNull();
  });
});

describe("needs attention", () => {
  const lines = {
    lines: [
      { kind: "low_stock", count: 2, branchId: null, branchName: null, names: ["Milk bread", "Rusk"] },
      { kind: "drawer", count: 1, branchId: null, branchName: null, amount: "8000.00" },
      { kind: "supplier_overdue", count: 3, branchId: null, branchName: null, amount: "42000.00" },
    ],
    owing: { customerId: "c1", name: "Ramesh Patel", amount: "4200.00", days: 34 },
  };

  it("says what each line is about and what to do, the first one filled", async () => {
    await show({ "GET /dashboard/attention": json(200, lines) });
    const rows = [...card("attention").querySelectorAll("li")];
    expect(rows).toHaveLength(4);
    expect(rows[0]!.textContent).toContain("Milk bread, Rusk");
    expect(rows[0]!.textContent).toContain("Order");
    expect(rows[1]!.textContent).toContain("Should hold ₹8,000");
    expect(rows[1]!.textContent).toContain("Count");
    expect(rows[2]!.textContent).toContain("₹42,000 to pay");
    expect(rows[2]!.textContent).toContain("Pay");
    expect(rows[3]!.textContent).toContain("Ramesh Patel owes ₹4,200");
    expect(rows[3]!.textContent).toContain("Oldest debt is 34 days old");
    expect(rows[3]!.textContent).toContain("Remind");
    expect(rows[3]!.querySelector("a")!.getAttribute("href")).toBe("/customers?id=c1");
    expect(rows[0]!.querySelector(".bg-primary")).not.toBeNull();
    expect(rows[1]!.querySelector(".bg-primary")).toBeNull();
  });

  it("leaves out an amount and a name without their rights, and any word or link without the page's right", async () => {
    await show({ "GET /dashboard/attention": json(200, lines) }, makeMe({ role: "Staff", permissions: ["dashboard.view", "cashbook.close"] }));
    const text = card("attention").textContent!;
    expect(text).not.toContain("Milk bread");
    expect(text).not.toContain("Should hold");
    expect(text).not.toContain("Ramesh");
    expect(linksOf("attention")).toEqual(["/cashbook"]);
    expect(text).toContain("Count");
  });

  it("offers Remind only with customers.view", async () => {
    // Staff: an Owner has every right.
    await show({ "GET /dashboard/attention": json(200, lines) }, makeMe({ role: "Staff", permissions: ALL_PERMISSIONS.filter((k) => k !== "customers.view") }));
    expect(card("attention").textContent).not.toContain("Ramesh");
  });
});

describe("the days chart", () => {
  // jsdom has no animation frames: they are run here, so that the bars are drawn.
  beforeEach(() => {
    vi.stubGlobal("requestAnimationFrame", (cb: (t: number) => void) => setTimeout(() => cb(performance.now()), 16));
    vi.stubGlobal("cancelAnimationFrame", (id: number) => clearTimeout(id));
  });
  const drawn = () => act(() => new Promise((done) => setTimeout(done, 1000)));

  it("draws 7 days or fewer as columns, today's in full colour, with the amount above each", async () => {
    await show();
    await drawn();
    const fills = [...card("days").querySelectorAll("path.recharts-rectangle")].map((p) => p.getAttribute("fill"));
    expect(fills).toEqual(["color-mix(in oklab, var(--color-primary-ink) 26%, white)", "var(--color-primary-ink)"]);
    expect([...card("days").querySelectorAll("text")].map((t) => t.textContent)).toEqual(expect.arrayContaining(["₹100", "₹200"]));
  });

  it("draws more than 7 days as the line, as before", async () => {
    const eight = Array.from({ length: 8 }, (_, i) => ({ from: `2026-12-${21 + i}`, to: `2026-12-${21 + i}`, sales: "10.00", before: null }));
    await show({ "GET /dashboard/days": json(200, { unit: "day", items: eight }) });
    await drawn();
    expect(card("days").querySelector(".recharts-area")).not.toBeNull();
    expect(card("days").querySelector("path.recharts-rectangle")).toBeNull();
  });
});

describe("from 1024 px after a server render", () => {
  it("asks each card once, and nothing for today", async () => {
    wideScreen();
    const api = server({
      ...Object.fromEntries(CARDS.map((card) => [`GET /dashboard/${card}`, json(200, answers[card])])),
      "GET /dashboard/today": json(200, todayAnswer),
    });
    sent = api.sent;
    vi.stubGlobal("fetch", api.fetchMock);
    const me = makeMe();
    const page = () => (
      <SessionProvider me={me}>
        <DashboardPage />
      </SessionProvider>
    );
    const host = document.createElement("div");
    host.innerHTML = renderToString(page());
    document.body.append(host);
    let root!: Root;
    await act(async () => {
      root = hydrateRoot(host, page());
    });
    await settle();
    const paths = sent.map((s) => s.path.split("?")[0]);
    expect(paths).not.toContain("/dashboard/today");
    expect(paths).toContain("/dashboard/figures");
    expect(new Set(paths).size).toBe(paths.length); // no card asked twice
    act(() => root.unmount());
    host.remove();
  });
});

describe("the layout from 1024 px", () => {
  beforeEach(() => wideScreen());

  it("puts the period and the branch in the title's row, beside My cards", async () => {
    await show();
    const row = document.querySelector("h1")!.parentElement!;
    expect(row.contains(button(document.body, "Month"))).toBe(true);
    expect(row.contains(button(document.body, "My cards"))).toBe(true);
    expect(row.querySelector('select[aria-label="Branch"]')).not.toBeNull();
  });

  it("draws no box around a card: the space between them parts them", async () => {
    await show();
    for (const name of shown().filter((n) => n !== "figures" && n !== "attention")) expect(card(name).className, name).toContain("lg:border-0");
  });

  it("draws the strip's lines straight, and says Items sold and Profit on goods in a line under it", async () => {
    await show();
    for (const label of ["Sales", "Bills", "In the drawer", "Owed to you"]) expect(card("figures").querySelector(`[data-figure="${label}"]`)!.className, label).not.toContain("rounded");
    expect(card("figures").querySelector(".bg-surface")).toBeNull(); // no grey boxes for items and profit
    expect(card("figures").textContent).toContain("Items sold 120.5, before: 0.");
    expect(card("figures").textContent).toContain("Profit on goods ₹33,300.");
  });

  it("says a negative drawer as an amount below zero", async () => {
    await show({ "GET /dashboard/money": json(200, { drawers: [{ branchId: B1, branchName: "Main", balance: "-50.00" }], banks: [] }) });
    expect(figureOf("In the drawer")).toContain("−₹50");
  });

  it("names what more than three low products are, with the rest counted", async () => {
    await show({ "GET /dashboard/attention": json(200, { lines: [{ kind: "low_stock", count: 5, branchId: null, branchName: null, names: ["Milk bread", "Rusk", "Cold coffee"] }] }) });
    expect(card("attention").textContent).toContain("Milk bread, Rusk, Cold coffee and 2 more");
  });

  it("draws Udhaar in the strip's place only with the figures' data, and as a card when the figures failed", async () => {
    let fail = true;
    await show({ "GET /dashboard/figures": () => (fail ? apiError(500, "INTERNAL", "Broken.") : json(200, figures)) });
    expect(card("figures").querySelector('[role="alert"]')).not.toBeNull();
    expect(card("udhaar").textContent).toContain("₹750");
  });

  it("says the drawer could not be loaded, with Try again on its card", async () => {
    let fail = true;
    await show({ "GET /dashboard/money": () => (fail ? apiError(500, "INTERNAL", "Broken.") : json(200, answers.money)) });
    expect(figureOf("In the drawer")).toContain("Could not be loaded");
    expect(figureOf("In the drawer")).not.toContain("₹");
    fail = false;
    await press("Try again", card("money"));
    expect(figureOf("In the drawer")).toContain("₹7,900");
  });

  it("draws the Udhaar card when its answer failed, with Try again, and drops it once the strip has its figure", async () => {
    let fail = true;
    await show({ "GET /dashboard/udhaar": () => (fail ? apiError(500, "INTERNAL", "Broken.") : json(200, answers.udhaar)) });
    expect(card("udhaar").querySelector('[role="alert"]')).not.toBeNull();
    expect(figureOf("Owed to you")).toContain("Could not be loaded");
    fail = false;
    await press("Try again", card("udhaar"));
    expect(figureOf("Owed to you")).toContain("₹750");
    expect(document.querySelector('[data-card="udhaar"]')).toBeNull();
  });

  it("shows the drawer as pending, not the old branch's amount, while the new branch's is asked for", async () => {
    await show({ "GET /dashboard/money": (_init, url) => (url.searchParams.get("branch") ? new Promise<Response>(() => {}) : json(200, answers.money)) });
    expect(figureOf("In the drawer")).toContain("₹7,900");
    await choose("Branch", B2);
    expect(card("figures").querySelector('[data-figure="In the drawer"] [role="img"]')).not.toBeNull();
    expect(figureOf("In the drawer")).not.toContain("₹7,900");
  });

  it("offers To do and Remind to someone with only customers.view", async () => {
    await show(
      { "GET /dashboard/attention": json(200, { lines: [], owing: { customerId: "c1", name: "Ramesh Patel", amount: "4200.00", days: 34 } }) },
      makeMe({ role: "Staff", permissions: ["dashboard.view", "customers.view"] }),
    );
    expect(card("attention").textContent).toContain("Ramesh Patel owes ₹4,200");
    expect(card("attention").textContent).toContain("Remind");
  });
});

describe("the band", () => {
  it("keeps the focus on the band while Try again loads", async () => {
    let fail = true;
    await show({ "GET /dashboard/today": () => (fail ? apiError(500, "INTERNAL", "Broken.") : json(200, todayAnswer)) });
    fail = false;
    await press("Try again", card("today"));
    expect(document.activeElement).toBe(card("today"));
  });

  it("is dimmed and busy while the new branch's day is asked for", async () => {
    await show({ "GET /dashboard/today": (_init, url) => (url.searchParams.get("branch") ? new Promise<Response>(() => {}) : json(200, todayAnswer)) });
    await choose("Branch", B2);
    expect(card("today").getAttribute("aria-busy")).toBe("true");
    expect(card("today").querySelector(".opacity-60")).not.toBeNull();
  });

  it("is left out when the API has no today, rather than a failure with a Try again", async () => {
    await show({ "GET /dashboard/today": () => apiError(404, "NOT_FOUND", "Not found.") });
    expect(document.querySelector('[data-card="today"]')).toBeNull();
    expect(card("figures")).not.toBeNull();
  });

  it("draws the faded hours at half strength, and the band's ink on the band", async () => {
    vi.stubGlobal("requestAnimationFrame", (cb: (t: number) => void) => setTimeout(() => cb(performance.now()), 16));
    vi.stubGlobal("cancelAnimationFrame", (id: number) => clearTimeout(id));
    await show();
    await act(() => new Promise((done) => setTimeout(done, 1000)));
    const fills = [...card("today").querySelectorAll("path.recharts-rectangle")].map((p) => p.getAttribute("fill"));
    expect(fills).toContain("color-mix(in srgb, currentColor 50%, transparent)");
    expect(card("today").className).toContain("[&_:focus-visible]:outline-on-primary");
  });
});

describe("the week's columns from 1024 px", () => {
  it("have the full amounts and the weekdays, today by its name", async () => {
    wideScreen();
    vi.stubGlobal("requestAnimationFrame", (cb: (t: number) => void) => setTimeout(() => cb(performance.now()), 16));
    vi.stubGlobal("cancelAnimationFrame", (id: number) => clearTimeout(id));
    await show({ "GET /dashboard/days": json(200, { ...answers.days, items: answers.days.items.map((d) => ({ ...d, sales: "12450.00" })) }) });
    await act(() => new Promise((done) => setTimeout(done, 1000)));
    expect([...card("days").querySelectorAll("svg text")].map((t) => t.textContent)).toEqual(["Sun", "Today", "₹12,450", "₹12,450"]);
  });
});

describe("the latest bills", () => {
  const bill = (paidBy: string[], udhaar: string) => ({
    id: "11111111-1111-4111-8111-111111111111",
    number: "0131",
    kind: "normal",
    date: "2026-12-28",
    at: "2026-12-28T05:00:00Z",
    branchId: B1,
    branchName: "Main",
    customerName: "Asha",
    customerPhone: "",
    total: "500.00",
    udhaar,
    cancelled: false,
    staffName: "Staff",
    paidBy,
  });

  it("names the ways each bill was paid for screen readers, with an icon for each but credit and exchange", async () => {
    await show({ "GET /dashboard/bills": json(200, { items: [bill(["cash", "upi"], "0.00"), bill(["credit"], "0.00")] }) });
    expect(card("bills").textContent).toContain("Paid by Cash and UPI");
    expect(card("bills").textContent).toContain("Paid by Credit used");
    expect(card("bills").querySelectorAll("svg[aria-hidden]").length).toBeGreaterThanOrEqual(2);
  });

  it("strikes out the amount of a cancelled bill", async () => {
    await show({ "GET /dashboard/bills": json(200, { items: [{ ...bill(["cash"], "0.00"), cancelled: true }] }) });
    expect(card("bills").querySelector(".line-through")?.textContent).toBe("₹500");
  });

  it("marks udhaar in yellow, and says it only where some was owed", async () => {
    await show({ "GET /dashboard/bills": json(200, { items: [bill(["udhaar"], "300.00"), bill(["cash"], "0.00")] }) });
    expect(card("bills").textContent).toContain("Paid by Udhaar");
    expect(card("bills").querySelector(".bg-warn-bg")).not.toBeNull();
    view!.unmount();
    await show({ "GET /dashboard/bills": json(200, { items: [bill(["udhaar"], "0.00")] }) });
    expect(card("bills").textContent).not.toContain("Paid by Udhaar");
  });
});

describe("a day with more returns than sales", () => {
  it("has its amount above the zero line, not in the bar", async () => {
    vi.stubGlobal("requestAnimationFrame", (cb: (t: number) => void) => setTimeout(() => cb(performance.now()), 16));
    vi.stubGlobal("cancelAnimationFrame", (id: number) => clearTimeout(id));
    await show({ "GET /dashboard/days": json(200, { ...answers.days, items: answers.days.items.map((d, i) => (i === 1 ? { ...d, sales: "-900.00" } : d)) }) });
    await act(() => new Promise((done) => setTimeout(done, 1000)));
    const label = [...card("days").querySelectorAll("svg text")].find((t) => t.textContent === "−₹900" && t.getAttribute("text-anchor") === "middle")!;
    const zero = [...card("days").querySelectorAll("svg text")].find((t) => t.textContent === "₹0")!;
    expect(Number(label.getAttribute("y"))).toBeLessThan(Number(zero.getAttribute("y")));
  });
});

describe("the drawer line", () => {
  it("says the drawer is not counted, and for more than a day, unless its amount is known", async () => {
    await show({ "GET /dashboard/attention": json(200, { lines: [{ kind: "drawer", count: 1, branchId: null, branchName: null }] }) });
    const row = card("attention").querySelector("li")!;
    expect(row.textContent).toContain("The cash drawer is not counted");
    expect(row.textContent).toContain("For more than a day");
    view!.unmount();
    await show({ "GET /dashboard/attention": json(200, { lines: [{ kind: "drawer", count: 1, branchId: null, branchName: null, amount: "3240.00" }] }) });
    const known = card("attention").querySelector("li")!;
    expect(known.textContent).toContain("Should hold ₹3,240");
    expect(known.textContent).not.toContain("For more than a day");
  });
});

describe("the phone", () => {
  it("opens New bill beside My cards for whoever may bill", async () => {
    await show();
    expect([...document.querySelectorAll("a")].find((a) => a.textContent === "New bill")!.getAttribute("href")).toBe("/billing");
    expect(document.querySelector('a[href="/billing"] svg')).not.toBeNull();
    expect(document.querySelector('a[href="/billing"]')!.className).toContain("bg-primary");
    view!.unmount();
    await show({}, makeMe({ role: "Staff", permissions: ["dashboard.view"] }));
    expect([...document.querySelectorAll("a")].some((a) => a.textContent === "New bill")).toBe(false);
  });

  it("shows the first five best sellers and latest bills, and all of them on a wide screen", async () => {
    const eight = [1, 2, 3, 4, 5, 6, 7, 8];
    const long = {
      "GET /dashboard/best": json(200, { items: eight.map((n) => ({ productId: `p${n}`, name: `Loaf ${n}`, unit: "pcs", qty: "1", sales: "10.00", profit: null, unknownSales: "10.00" })) }),
      "GET /dashboard/bills": json(200, { items: eight.map((n) => ({ id: `b${n}`, number: `MN/${n}`, date: "2026-12-28", branchName: "Main", customerName: "", customerPhone: "", total: "10.00", cancelled: false, paidBy: ["cash"], udhaar: "0.00" })) }),
    };
    await show(long);
    expect(["best", "bills"].map((c) => card(c as Card).querySelectorAll("li").length)).toEqual([5, 5]);
    view!.unmount();
    wideScreen();
    await show(long);
    expect(["best", "bills"].map((c) => card(c as Card).querySelectorAll("li").length)).toEqual([8, 8]);
  });

  it("draws To do with no box, and the other cards keep theirs", async () => {
    await show();
    expect(card("attention").className).not.toContain("border-line");
    expect(card("days").className).toContain("border-line");
  });

  it("keeps To do hidden when it is hidden, even ahead of the others in the order", async () => {
    await show({}, makeMe({ dashboard: { hidden: ["attention"], order: ["days", ...CARDS.filter((c) => c !== "days")] } }));
    expect(shown()[0]).toBe("days");
    expect(shown()).not.toContain("attention");
  });
});

describe("the wide page, as concept B", () => {
  beforeEach(() => wideScreen());
  const billRow = { id: "11111111-1111-4111-8111-111111111111", number: "0131", kind: "normal", date: "2026-12-28", at: "2026-12-28T05:00:00Z", branchId: B1, branchName: "Main", customerName: "Asha", customerPhone: "", total: "500.00", udhaar: "0.00", cancelled: false, staffName: "Staff", paidBy: ["cash"] };

  it("says Today for screen readers only, when today and all branches are shown", async () => {
    await show();
    expect(card("figures").querySelector("h2")!.className).toContain("sr-only");
  });

  it("keeps a title drawn when another period is chosen", async () => {
    await show();
    await press("Month");
    expect(card("figures").querySelector("h2")!.className).not.toContain("sr-only");
  });

  it("keeps the workings shut in a details, with the warnings outside it", async () => {
    await show({ "GET /dashboard/figures": json(200, { ...figures, before: null }) });
    const details = card("figures").querySelector("details")!;
    expect(details.open).toBe(false);
    expect(details.textContent).toContain("Without the GST charged");
    expect(details.textContent).toContain("Without cancelled bills");
    expect(details.textContent).not.toContain("Nothing to compare with");
    expect(card("figures").textContent).toContain("Nothing to compare with");
  });

  it("says each bill with its icon and word, the udhaar in warn colours, and no paid-by names for screen readers", async () => {
    await show({ "GET /dashboard/bills": json(200, { items: [{ ...billRow, paidBy: ["upi", "udhaar"], udhaar: "300.00" }] }) });
    expect(card("bills").textContent).toContain("UPI");
    expect(card("bills").textContent).toContain("Udhaar");
    expect(card("bills").querySelector(".bg-warn-bg")).not.toBeNull();
    expect(card("bills").querySelector(".sr-only")).toBeNull();
  });

  it("draws Needs attention rows with no icon box", async () => {
    await show();
    expect(card("attention").querySelector(".bg-surface")).toBeNull();
    expect(card("attention").querySelector("a, li > div")!.className).toContain("min-h-[70px]");
  });

  it("draws best sellers as plain rows, with no bars", async () => {
    await show();
    expect(card("best").querySelector(".bg-primary-ink")).toBeNull();
  });
});
