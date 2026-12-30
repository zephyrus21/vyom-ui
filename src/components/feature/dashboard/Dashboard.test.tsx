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
import { apiError, button, json, typeInto } from "@/test/dom.tsx";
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
// The period: a button for each on a wide screen, one list on a phone.
const KIND = { Today: "today", "7 days": "week", Month: "month", Other: "other" } as const;
const periodTo = async (name: keyof typeof KIND) => (document.querySelector('select[aria-label="Period"]') ? choose("Period", KIND[name]) : press(name));
// What the panel leaves to its (i).
const workings = () => press("How these are worked out");
const inDialog = () => document.querySelector<HTMLElement>('[role="dialog"]')!.textContent!;
const closeWorkings = () => press("Close", document.querySelector('[role="dialog"]')!);
const label = () => card("figures").querySelector("h2")!.textContent;
const rowCount = () => card("attention").querySelectorAll("li").length;
const before = (a: Node, b: Node) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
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
    await periodTo("Month");
    for (const name of CARDS) expect(asked(name).at(-1)).toBe("from=2026-12-01&to=2026-12-28&compare=month");
    await choose("Branch", B2);
    for (const name of CARDS) expect(asked(name).at(-1)).toBe(`from=2026-12-01&to=2026-12-28&compare=month&branch=${B2}`);
    expect(label()).toBe("Sold in December 2026");
    expect(document.querySelector<HTMLSelectElement>('select[aria-label="Branch"]')!.value).toBe(B2);
  });

  it("draws the sales against those before, the steps to what was earned, and the shares, with the figures beside", async () => {
    await show({ "GET /dashboard/categories": json(200, { items: [{ categoryId: "c1", name: "Bread", sales: "900.00" }, { categoryId: "c2", name: "Cakes", sales: "100.00" }, { categoryId: null, name: "Round-off", sales: "-0.40" }] }) });
    expect(card("days").querySelector("h2")!.textContent).toBe("Sales this week");
    expect([...card("days").querySelectorAll("tr")].map((r) => r.textContent)).toEqual(["SalesThe 7 days before", expect.stringMatching(/27 .*₹100₹50$/), expect.stringMatching(/28 .*₹200₹0$/)]);
    for (const [name, label] of [["earned", "Really earned in December 2026"], ["categories", "Share of each category"], ["attendance", "Attendance today"]] as const)
      expect(card(name).querySelector(`[role="group"][aria-label="${label}"] svg`), name).not.toBeNull();
    expect(card("categories").textContent).toContain("Bread₹900");
    expect(card("categories").querySelectorAll("[data-dot]")).toHaveLength(2); // none for the round-off
    await periodTo("Month");
    expect(card("days").textContent).toContain("Sales by day");
  });

  it("names the 7 days up to another single day by that day", async () => {
    await show();
    await periodTo("Other");
    for (const [key, day] of [["From", "2026-12-20"], ["To", "2026-12-20"]] as const) {
      await act(async () => typeInto([...card("figures").querySelectorAll("label")].find((l) => l.textContent === key)!.control as HTMLInputElement, day));
      await settle();
    }
    expect(card("days").querySelector("h2")!.textContent).toBe("Sales, 7 days to 20 Dec");
    expect(card("days").textContent).not.toContain("last week");
  });

  it.each([
    ["300.00", "200.00", "50% up on last week"],
    ["100.00", "200.00", "50% down on last week"],
    ["200.00", "200.00", "Same as last week"],
    ["200.00", null, null],
  ])("sets the week against the one before: %s after %s", async (sales, was, words) => {
    await show({ "GET /dashboard/days": json(200, { unit: "day", items: [{ from: "2026-12-28", to: "2026-12-28", sales, before: was }] }) });
    if (words) expect(card("days").textContent).toContain(words);
    else expect(card("days").textContent).not.toContain("last week");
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
    await periodTo("7 days");
    await act(async () => late(json(200, { ...figures, sales: "111.00" })));
    await settle();
    expect(card("figures").textContent).toContain("₹777");
    expect(card("figures").textContent).not.toContain("₹111");
  });

  it("says the difference on the panel, and how it compares and what has no known cost behind the (i)", async () => {
    await show();
    expect(label()).toBe("Sold today");
    expect(card("figures").textContent).toContain("₹19,900 more than yesterday");
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    await workings();
    const text = inDialog();
    expect(text).toContain("Up 25% from ₹79,600");
    expect(text).toContain("Same as before: 40");
    expect(text).toContain("A bill on average₹2,487.50");
    expect(text).toContain("Items sold120.5Before: 0"); // nothing to divide by
    expect(text).toContain("Compared with yesterday.");
    expect(text).toContain("without cancelled bills");
    expect(text).toContain("Sales with a known cost ₹95,300, less their cost ₹62,000.");
    expect(text).toContain("₹4,200 of sales have no known cost, so the profit leaves them out.");
    // Not a selector on href: jsdom cannot match "&period=" in one.
    const link = [...document.querySelectorAll('[role="dialog"] a')].find((a) => a.textContent === "See products")!;
    expect(link.getAttribute("href")).toBe("/reports?report=profit-product&period=today&from=2026-12-28&to=2026-12-28");
  });

  it("says when there is nothing to compare with, and shows no profit when no cost is known", async () => {
    await show({ "GET /dashboard/figures": json(200, { ...figures, before: null, profit: { profit: "0.00", knownSales: "0.00", cost: "0.00", unknownSales: "99500.00", notFinal: "0.00" } }) });
    expect(card("figures").textContent).toContain("Nothing was sold yesterday");
    expect(figureOf("Profit on goods")).toContain("Not known");
    expect(card("best").textContent).toContain("Profit not known");
    await workings();
    expect(inDialog()).toContain("Nothing to compare with: nothing was sold yesterday.");
    expect(inDialog()).toContain("Profit on goodsNot known");
    expect(inDialog()).not.toContain("%");
  });

  it("compares the profit only when every sale's cost is known, now and before", async () => {
    const known = { ...figures, before: { ...figures.before!, profit: "30000.00" }, profit: { ...figures.profit!, unknownSales: "0.00" } };
    let now: DashboardResponse<"figures"> = figures;
    await show({ "GET /dashboard/figures": () => json(200, now) });
    await workings();
    expect(inDialog()).not.toContain("Before: ₹0"); // some sales now have no known cost
    await closeWorkings();
    now = known;
    await periodTo("7 days");
    await workings();
    expect(inDialog()).toContain("Up 11% from ₹30,000");
    await closeWorkings();
    now = { ...known, before: { ...figures.before!, profit: undefined } }; // the API leaves it out
    await periodTo("Month");
    await workings();
    expect(inDialog()).toContain("₹33,300");
    expect(inDialog()).not.toContain("Up 11%");
  });

  it("keeps Today on today past midnight", async () => {
    await show();
    vi.setSystemTime(new Date("2026-12-29T10:00:00Z"));
    await press("My cards"); // anything that draws the page again
    expect(asked("figures").at(-1)).toBe("from=2026-12-29&to=2026-12-29");
    expect(label()).toBe("Sold today");
    expect(document.querySelector<HTMLSelectElement>('select[aria-label="Period"]')!.value).toBe("today");
  });

  it("says All your branches to someone who is not the Owner", async () => {
    await show({}, makeMe({ role: "Staff", permissions: ["dashboard.view"] }));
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
    // Answered, it is on the panel, and the card goes.
    expect(figureOf("Owed to you")).toContain("₹750");
    expect(document.querySelector('[data-card="udhaar"]')).toBeNull();
    expect(asked("dues")).toHaveLength(1);
  });

  it("opens each line of Needs attention on its filtered page, in that line's branch", async () => {
    await show();
    await press("See all 7");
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

  it("says Nothing needs you", async () => {
    await show({ "GET /dashboard/attention": json(200, { lines: [] }) });
    expect(card("attention").textContent).toContain("Nothing needs you.");
  });

  const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]')!;
  const saved = () => sent.filter((s) => s.method === "PUT").map((s) => s.body);

  it("hides and moves cards with buttons, keeps the focus, and saves", async () => {
    wideScreen();
    await show();
    await press("My cards");
    await press("Hide Really earned", dialog());
    expect(columnOf("left")).toEqual(["days", "bills", "categories"]);
    expect(columnOf("right").slice(0, 2)).toEqual(["attention", "best"]);
    // The default order has Needs you right after the figures: one move takes it past them.
    await press("Move Needs attention up", dialog());
    expect(document.activeElement!.getAttribute("aria-label")).toBe("Move Needs attention up");
    expect(saved().at(-1)).toEqual({ hidden: ["earned"], order: ["attention", "figures", ...CARDS.slice(2)] });
    expect(button(dialog(), "Move Needs attention up").getAttribute("aria-disabled")).toBe("true");
    await press("Move Latest bills up", dialog());
    await press("Show Really earned", dialog());
    expect(columnOf("left")).toContain("earned");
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
    // The panel and Needs you first on a phone, then the order saved.
    expect(shown().slice(0, 4)).toEqual(["figures", "attention", "dues", "attendance"]);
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
    await press("See all 5");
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
  it("opens with Sold today: the amount, the change from yesterday, the blocks and the period as a list", async () => {
    await show();
    expect(shown()[0]).toBe("figures");
    expect(card("figures").className).toContain("dark-panel");
    expect(label()).toBe("Sold today");
    expect(card("figures").textContent).toContain("₹99,500");
    expect(card("figures").textContent).toContain("₹19,900 more than yesterday");
    expect(figuresStrip()).toEqual(["Sales", "Bills", "Profit on goods", "In the drawer", "Owed to you"]);
    // A phone has room for the bills and what is owed.
    const hidden = [...card("figures").querySelectorAll("[data-figure]")].filter((el) => /(^| )hidden( |$)/.test(el.className)).map((el) => el.getAttribute("data-figure"));
    expect(hidden).toEqual(["Profit on goods", "In the drawer"]);
    expect(document.querySelector('select[aria-label="Period"]')).not.toBeNull();
    expect(card("figures").querySelector('[role="group"][aria-label="Period"]')).toBeNull();
  });

  it("has today by the hour beside last Monday, on a white card", async () => {
    await show();
    const hours = card("today");
    expect(hours.querySelector("h2")!.textContent).toBe("Today by the hour");
    expect(hours.className).toContain("bg-panel");
    expect(hours.textContent).toContain("₹200 more than last Monday by now");
    expect(rowsOf(hours)).toEqual(["TodayLast Monday", "9 am₹300₹200", "10 am₹0₹400", "11 am₹900₹400"]);
  });

  it("claims no comparison where nothing was sold last Monday", async () => {
    await show({ "GET /dashboard/today": json(200, { sales: "1200.00", before: null, hours: [{ hour: 9, sales: "1200.00", before: "0.00" }] }) });
    expect(rowsOf(card("today"))).toEqual(["Today", "9 am₹1,200"]);
    expect(card("today").textContent).not.toContain("than last");
  });

  it("has no card of hours when nothing was sold", async () => {
    await show({ "GET /dashboard/today": json(200, { sales: "0.00", before: null, hours: [] }) });
    expect(document.querySelector('[data-card="today"]')).toBeNull();
    expect(card("figures")).not.toBeNull();
  });

  it("leaves the cards standing when the hours fail, and tries again there", async () => {
    let fail = true;
    await show({ "GET /dashboard/today": () => (fail ? apiError(500, "INTERNAL", "Broken.") : json(200, todayAnswer)) });
    expect(card("today").querySelector('[role="alert"]')!.textContent).toBe("This could not be loaded. Broken.");
    expect(card("figures").textContent).toContain("₹99,500");
    fail = false;
    await press("Try again", card("today"));
    expect(rowsOf(card("today"))).toHaveLength(4);
    expect(asked("today")).toHaveLength(2);
  });

  it("puts the panel first, then Needs you, then the person's order, with My cards last and no title of its own", async () => {
    await show();
    expect(shown().slice(0, 3)).toEqual(["figures", "attention", "days"]);
    for (const name of shown()) expect(before(card(name as Card), button(document.body, "My cards"))).toBe(true);
    expect(document.querySelector("h1")).toBeNull(); // the top of the page names it
    expect(card("attention").getAttribute("aria-label")).toBe("Needs you");
  });

  it("shows three things that need someone, and all of them when asked", async () => {
    await show();
    expect(rowCount()).toBe(3);
    await press("See all 7");
    expect(rowCount()).toBe(7);
    await press("See fewer");
    expect(rowCount()).toBe(3);
  });

  describe("folding Needs you", () => {
    const head = () => card("attention").querySelector<HTMLButtonElement>("h2 button");
    afterEach(() => localStorage.clear());

    it("folds to its heading, opens again, and this device keeps the choice", async () => {
      await show();
      expect(head()!.textContent).toBe("Needs you");
      expect(head()!.getAttribute("aria-expanded")).toBe("true");
      act(() => head()!.click());
      expect(rowCount()).toBe(0);
      expect(card("attention").textContent).not.toContain("See all");
      expect(head()!.getAttribute("aria-expanded")).toBe("false");
      view!.unmount();
      await show();
      expect(rowCount()).toBe(0);
      act(() => head()!.click());
      expect(rowCount()).toBe(3);
    });

    // Fails: the code keeps a remembered fold shut when nothing is left, with no button to open it (cards.tsx, Attention).
    // Once that is fixed this turns red: make it a plain `it`.
    it("says Nothing needs you on a device that had folded the card", async () => {
      localStorage.setItem("vyom-todo-folded", "1");
      await show({ "GET /dashboard/attention": json(200, { lines: [] }) });
      expect(card("attention").textContent).toContain("Nothing needs you.");
    });

    it("does not fold when there is nothing to do, or hide that it could not be loaded", async () => {
      localStorage.setItem("vyom-todo-folded", "1");
      await show({ "GET /dashboard/attention": json(200, { lines: [] }) });
      expect(head()).toBeNull();
      view!.unmount();
      await show({ "GET /dashboard/attention": apiError(500, "INTERNAL", "Broken.") });
      expect(card("attention").textContent).toContain("Broken.");
    });

    it("is not there from 1024 px, where the list is always open", async () => {
      localStorage.setItem("vyom-todo-folded", "1");
      wideScreen();
      await show();
      expect(head()).toBeNull();
      expect(rowCount()).toBe(7);
      expect(card("attention").textContent).not.toContain("See all");
    });
  });

  it("keeps Needs you hidden when it is hidden", async () => {
    await show({}, makeMe({ dashboard: { hidden: ["attention"], order: [...CARDS] } }));
    expect(shown()[0]).toBe("figures");
    expect(shown()).not.toContain("attention");
  });
});

describe("from 1024 px", () => {
  beforeEach(() => wideScreen());

  it("has no card of hours and asks nothing for today", async () => {
    await show();
    expect(document.querySelector('[data-card="today"]')).toBeNull();
    expect(sent.some((s) => s.path.startsWith("/dashboard/today"))).toBe(false);
  });

  it("puts the figures on top as the dark panel, then two columns, each in the person's order", async () => {
    await show();
    expect(figuresStrip()).toEqual(["Sales", "Bills", "Profit on goods", "In the drawer", "Owed to you"]);
    expect(card("figures").className).toContain("dark-panel");
    expect(columnOf("left")).toEqual(["days", "bills", "earned", "categories"]);
    expect(columnOf("right")).toEqual(["attention", "best", "money", "dues", "attendance", "consumables", "assets"]);
    expect(shown()).not.toContain("udhaar"); // the strip says what it says
    expect(card("attention").getAttribute("aria-label")).toBe("Needs you");
    expect(label()).toBe("Sold today, Mon 28 Dec");
  });

  it("leaves out a figure without its right, and asks nothing for it", async () => {
    // The API leaves the profit out without the right to it.
    await show({ "GET /dashboard/figures": json(200, { ...figures, profit: undefined }) }, makeMe({ role: "Staff", permissions: ["dashboard.view", "bill.history", "customers.view"] }));
    expect(figuresStrip()).toEqual(["Sales", "Bills", "Owed to you"]);
    expect(sent.some((s) => s.path.startsWith("/dashboard/money"))).toBe(false);
  });

  it("leaves out the drawer figure when its card is hidden, and asks nothing for it", async () => {
    await show({}, makeMe({ dashboard: { hidden: ["money"], order: [...CARDS] } }));
    expect(figuresStrip()).toEqual(["Sales", "Bills", "Profit on goods", "Owed to you"]);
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
    expect(figureOf("In the drawer")).not.toContain("Not counted yet");
    await workings();
    expect(inDialog()).toContain("In the drawer: Annex not counted yet.");
    view!.unmount();
    await show({ "GET /dashboard/money": json(200, { drawers: [{ branchId: B1, branchName: "Main", balance: null }], banks: [] }) });
    expect(figureOf("In the drawer")).toContain("Not counted yet");
  });

  it("opens each figure on its page where the person may", async () => {
    await show();
    expect(linksOf("figures")).toEqual(["/bills", "/bills", "/cashbook", "/customers"]);
    expect(figureOf("Owed to you")).toContain("₹750");
    view!.unmount();
    await show({}, makeMe({ role: "Staff", permissions: ["dashboard.view"] }));
    expect(linksOf("figures")).not.toContain("/bills");
  });

  it("has New bill among the shortcuts, as the top of the page has none", async () => {
    await show();
    expect(document.querySelector('nav[aria-label="Shortcuts"] a[href="/billing"]')!.textContent).toBe("New bill");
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

  it("says what each line is about and what to do, each with its icon", async () => {
    await show({ "GET /dashboard/attention": json(200, lines) });
    await press("See all 4");
    const rows = [...card("attention").querySelectorAll("li")];
    expect(rows).toHaveLength(4);
    expect(rows[0]!.textContent).toContain("Milk bread, Rusk");
    expect(rows[0]!.textContent).toContain("Order");
    expect(rows[1]!.textContent).toContain("Should hold ₹8,000");
    expect(rows[1]!.textContent).toContain("Count");
    expect(rows[2]!.textContent).toContain("₹42,000 to pay");
    expect(rows[2]!.textContent).toContain("Pay");
    expect(rows[3]!.textContent).toContain("Ramesh Patel owes ₹4,200");
    expect(rows[3]!.textContent).toContain("Oldest is 34 days old");
    expect(rows[3]!.textContent).toContain("Remind");
    expect(rows[3]!.querySelector("a")!.getAttribute("href")).toBe("/customers?id=c1");
    for (const row of rows) expect(row.querySelector("svg[aria-hidden], [aria-hidden] svg")).not.toBeNull();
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

  it("draws 7 days or fewer as columns, today's in full colour, with only its amount above it", async () => {
    await show();
    await drawn();
    const fills = [...card("days").querySelectorAll("path.recharts-rectangle")].map((p) => p.getAttribute("fill"));
    expect(fills).toEqual(["color-mix(in oklab, var(--color-primary) 26%, white)", "var(--color-primary)"]);
    const texts = [...card("days").querySelectorAll("svg text")].map((t) => t.textContent);
    expect(texts).toContain("₹200");
    expect(texts).not.toContain("₹100");
    // The others are for screen readers, in a table that is not seen.
    expect(card("days").querySelector(".sr-only table")!.textContent).toContain("₹100");
    expect(card("days").querySelector("details")).toBeNull();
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

  it("has the period and the branch on the dark panel, also when the figures could not be loaded", async () => {
    for (const answer of [json(200, figures), apiError(500, "INTERNAL", "Broken.")]) {
      await show({ "GET /dashboard/figures": answer });
      expect(card("figures").contains(button(document.body, "Month"))).toBe(true);
      expect(card("figures").querySelector('select[aria-label="Branch"]')).not.toBeNull();
      expect(card("figures").contains(button(document.body, "My cards"))).toBe(false);
      view!.unmount();
    }
  });

  it("has them in a row of their own above the cards when the figures are hidden", async () => {
    await show({}, makeMe({ dashboard: { hidden: ["figures"], order: [...CARDS] } }));
    for (const control of [button(document.body, "Month"), document.querySelector('select[aria-label="Branch"]')!]) {
      expect(control.closest("[data-card]")).toBeNull();
      expect(before(control, document.querySelector("[data-card]")!)).toBe(true);
    }
  });

  it("says the profit among the figures, and Items sold behind the (i)", async () => {
    await show();
    expect(figureOf("Profit on goods")).toContain("₹33,300");
    await workings();
    expect(inDialog()).toContain("Items sold120.5Before: 0");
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

  it("offers Needs you and Remind to someone with only customers.view", async () => {
    await show(
      { "GET /dashboard/attention": json(200, { lines: [], owing: { customerId: "c1", name: "Ramesh Patel", amount: "4200.00", days: 34 } }) },
      makeMe({ role: "Staff", permissions: ["dashboard.view", "customers.view"] }),
    );
    expect(card("attention").textContent).toContain("Ramesh Patel owes ₹4,200");
    expect(card("attention").textContent).toContain("Remind");
  });
});

describe("today by the hour", () => {
  it("keeps the focus on its card while Try again loads", async () => {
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

  it("draws last week's hours faded beside today's, in the card's colours", async () => {
    vi.stubGlobal("requestAnimationFrame", (cb: (t: number) => void) => setTimeout(() => cb(performance.now()), 16));
    vi.stubGlobal("cancelAnimationFrame", (id: number) => clearTimeout(id));
    await show();
    await act(() => new Promise((done) => setTimeout(done, 1000)));
    const fills = [...card("today").querySelectorAll("path.recharts-rectangle")].map((p) => p.getAttribute("fill"));
    expect(fills).toContain("var(--color-primary)");
    expect(fills).toContain("color-mix(in oklab, var(--color-primary) 26%, white)");
    expect(card("today").className).not.toContain("dark-panel");
  });
});

describe("the week's columns from 1024 px", () => {
  it("have the weekdays, today by its name, and today's full amount", async () => {
    wideScreen();
    vi.stubGlobal("requestAnimationFrame", (cb: (t: number) => void) => setTimeout(() => cb(performance.now()), 16));
    vi.stubGlobal("cancelAnimationFrame", (id: number) => clearTimeout(id));
    await show({ "GET /dashboard/days": json(200, { ...answers.days, items: answers.days.items.map((d) => ({ ...d, sales: "12450.00" })) }) });
    await act(() => new Promise((done) => setTimeout(done, 1000)));
    expect([...card("days").querySelectorAll("svg text")].map((t) => t.textContent)).toEqual(["Sun", "Today", "₹12,450"]);
    expect(rowsOf(card("days"))).toEqual(["SalesThe 7 days before", expect.stringMatching(/27 .*₹12,450₹50$/), expect.stringMatching(/28 .*₹12,450₹0$/)]);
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
    // Where the other day's column stands is the zero line: the axis is not drawn.
    const bar = card("days").querySelector("path.recharts-rectangle")!;
    expect(Number(label.getAttribute("y"))).toBeLessThan(Number(bar.getAttribute("y")) + Number(bar.getAttribute("height")));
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
  const shortcuts = () => [...document.querySelectorAll('nav[aria-label="Shortcuts"] a')].map((a) => [a.textContent, a.getAttribute("href")]);
  it("has a press away the first two of what the person does most, under Sold today", async () => {
    await show();
    expect(shortcuts()).toEqual([["New bill", "/billing"], ["Stock in", "/stock?do=in"]]);
    expect(before(card("figures"), document.querySelector('nav[aria-label="Shortcuts"]')!)).toBe(true);
    view!.unmount();
    await show({}, makeMe({ role: "Staff", permissions: ["dashboard.view", "stock.in", "credit.receive", "expense.create"] }));
    // Stock in opens on the Stock page, which this person can't see.
    expect(shortcuts()).toEqual([["Receive udhaar", "/customers?tab=udhaar"], ["Add expense", "/expenses?do=add"]]);
    view!.unmount();
    await show({}, makeMe({ role: "Staff", permissions: ["dashboard.view"] }));
    expect(document.querySelector('nav[aria-label="Shortcuts"]')).toBeNull();
    view!.unmount();
    wideScreen();
    await show();
    expect(shortcuts().map(([label]) => label)).toEqual(["New bill", "Stock in", "Receive udhaar", "Add expense"]);
  });

  it("says the bills and what is owed on the panel, for any period", async () => {
    await show();
    for (const period of ["Today", "Month"] as const) {
      await periodTo(period);
      expect(figureOf("Bills")).toContain("40");
      expect(figureOf("Owed to you")).toContain("₹750");
    }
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

  it.each([["on a phone", false], ["from 1024 px", true]])("draws every card as a white one on a grey sheet, its heading without an icon, %s", async (_, wide) => {
    if (wide) wideScreen();
    await show();
    expect(card("days").closest(".bg-surface")).not.toBeNull();
    for (const name of shown()) {
      expect(card(name as Card).className).toContain(name === "figures" ? "dark-panel" : "bg-panel");
      // The panel's (i) and the phone's fold are buttons to press, not icons of the heading.
      if (name !== "figures" && name !== "attention") expect(card(name as Card).querySelector("h2 svg"), name).toBeNull();
    }
  });

  it("keeps Needs you hidden when it is hidden, even ahead of the others in the order", async () => {
    await show({}, makeMe({ dashboard: { hidden: ["attention"], order: ["days", ...CARDS.filter((c) => c !== "days")] } }));
    expect(shown().slice(0, 2)).toEqual(["figures", "days"]); // the panel stays on top
    expect(shown()).not.toContain("attention");
  });
});

describe("the wide page, as concept B", () => {
  beforeEach(() => wideScreen());
  const billRow = { id: "11111111-1111-4111-8111-111111111111", number: "0131", kind: "normal", date: "2026-12-28", at: "2026-12-28T05:00:00Z", branchId: B1, branchName: "Main", customerName: "Asha", customerPhone: "", total: "500.00", udhaar: "0.00", cancelled: false, staffName: "Staff", paidBy: ["cash"] };

  it("names the panel by the day and the period chosen, for all to see", async () => {
    await show();
    expect(label()).toBe("Sold today, Mon 28 Dec");
    expect(card("figures").querySelector("h2")!.className).not.toContain("sr-only");
    await periodTo("Month");
    expect(label()).toBe("Sold in December 2026");
  });

  it("keeps the workings shut behind the (i), with what was sold before said on the panel", async () => {
    await show({ "GET /dashboard/figures": json(200, { ...figures, before: null }) });
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(card("figures").textContent).not.toContain("Without the GST charged");
    expect(card("figures").textContent).toContain("Nothing was sold yesterday");
    await workings();
    expect(inDialog()).toContain("Without the GST charged, and without cancelled bills.");
  });

  it("says each bill with its icon and word, the udhaar in warn colours, and no paid-by names for screen readers", async () => {
    await show({ "GET /dashboard/bills": json(200, { items: [{ ...billRow, paidBy: ["upi", "udhaar"], udhaar: "300.00" }] }) });
    expect(card("bills").textContent).toContain("UPI");
    expect(card("bills").textContent).toContain("Udhaar");
    expect(card("bills").querySelector(".bg-warn-bg")).not.toBeNull();
    expect(card("bills").querySelector(".sr-only")).toBeNull();
  });

  it("draws each Needs you row with its icon in a box", async () => {
    await show();
    for (const row of card("attention").querySelectorAll("li")) expect(row.querySelector("span.bg-tint svg")).not.toBeNull();
    expect(card("attention").querySelector("a, li > div")!.className).toContain("min-h-16");
  });

  it("draws best sellers as plain rows, with no bars", async () => {
    await show();
    expect(card("best").querySelector(".bg-primary-ink")).toBeNull();
  });
});
