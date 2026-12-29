// @vitest-environment jsdom
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ReportsPage from "@/app/(app)/reports/page.tsx";
import { SESSION_ENDED } from "@/lib/api.ts";
import { ERROR_MESSAGES } from "@/shared/errors.ts";
import { ALL_PERMISSIONS } from "@/shared/permissions.ts";
import type { ReportAnswer } from "@/shared/report-schemas.ts";
import { apiError, button, field, json, typeInto } from "@/test/dom.tsx";
import { B2, makeMe, renderStock, server, settle } from "@/test/stock.tsx";
import type { Reply } from "@/test/products.tsx";

vi.mock("next/navigation", () => import("@/test/navigation.ts"));

import { ReportChart } from "./ReportChart.tsx";
const list = {
  reports: [
    { key: "sales-day", group: "Sales", title: "Sales by day", choices: ["period", "branch"] },
    { key: "sales-bills", group: "Sales", title: "Bills", choices: ["period", "branch"] },
    { key: "stock-now", group: "Stock", title: "In stock and its worth", choices: ["branch"] },
    { key: "gst", group: "GST", title: "GST set for the accountant", choices: ["month", "gstin"], gstins: ["29AAAAA0000A1Z5", "27BBBBB0000B1Z3"] },
  ],
};

const day: ReportAnswer = {
  key: "sales-day",
  title: "Sales by day",
  from: "2026-12-01",
  to: "2026-12-28",
  branches: "All branches",
  madeAt: "2026-12-28 15:30",
  summary: [{ label: "Sales", value: "1234567.50", kind: "money" }],
  tables: [
    {
      name: "By day",
      columns: [
        { key: "day", label: "Day", kind: "date" },
        { key: "bills", label: "Bills", kind: "count" },
        { key: "sales", label: "Sales", kind: "money" },
      ],
      rows: [["2026-12-02", 1200, "1234567.50"], ["2026-12-01", 3, "-40.00"]],
      total: ["Total", 1203, "1234527.50"],
      more: 0,
    },
  ],
};
const one = (name: string, rows: ReportAnswer["tables"][number]["rows"]): ReportAnswer["tables"][number] => ({ name, columns: [{ key: "a", label: `${name} column`, kind: "text" }], rows, more: 0 });
const gst: ReportAnswer = { key: "gst", title: "GST set for the accountant", month: "2026-12", branches: "All branches", madeAt: "2026-12-28 15:30", summary: [], tables: [one("Summary", [["s"]]), one("B2B", [["b"]])] };

let view: ReturnType<typeof renderStock> | undefined;
let sent: ReturnType<typeof server>["sent"] = [];
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-28T10:00:00Z"));
  // Next tells useSearchParams about replaceState; the stand-in listens to popstate.
  const replace = window.history.replaceState.bind(window.history);
  vi.spyOn(window.history, "replaceState").mockImplementation((...args) => {
    replace(...args);
    window.dispatchEvent(new PopStateEvent("popstate"));
  });
});
afterEach(() => {
  view?.unmount();
  view = undefined;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

async function show(routes: Record<string, Reply> = {}, me = makeMe(), url = "/reports") {
  window.history.pushState(null, "", url);
  const api = server({ "GET /reports": json(200, list), "GET /reports/sales-day": json(200, day), "GET /reports/gst": json(200, gst), ...routes });
  sent = api.sent;
  vi.stubGlobal("fetch", api.fetchMock);
  view = renderStock(<ReportsPage />, me);
  await settle();
  return view.container;
}
const click = async (el: HTMLElement) => {
  act(() => el.click());
  await settle();
};
const pick = async (select: HTMLSelectElement, value: string) => {
  act(() => {
    select.value = value;
    select.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await settle();
};
const asked = () => sent.map((s) => s.path).filter((p) => p !== "/reports");
const text = () => view!.container.textContent!;
const select = (label: string) => view!.container.querySelector<HTMLSelectElement>(`select[aria-label="${label}"]`)!;

describe("the list", () => {
  it("shows only the reports the API allows, under their groups, and opens the first", async () => {
    const c = await show();
    const nav = c.querySelector('nav[aria-label="Reports"]')!;
    expect([...nav.querySelectorAll("h2")].map((h) => h.textContent)).toEqual(["Sales", "Stock", "GST"]);
    expect([...nav.querySelectorAll("button")].map((b) => b.textContent)).toEqual(list.reports.map((r) => r.title));
    expect([...select("Report").querySelectorAll("optgroup")].map((g) => g.label)).toEqual(["Sales", "Stock", "GST"]);
    expect(nav.querySelector('[aria-current="true"]')!.textContent).toBe("Sales by day");
    expect(asked()).toEqual(["/reports/sales-day?from=2026-12-01&to=2026-12-28"]);
  });

  it("refuses someone with no right to a report", async () => {
    await show({}, makeMe({ role: "Staff", permissions: ["bill.create"] }));
    expect(text()).toContain(ERROR_MESSAGES.FORBIDDEN);
    expect(sent).toEqual([]);
  });
});

describe("the address", () => {
  it("is read back: report, dates and branch", async () => {
    await show({ "GET /reports/sales-bills": json(200, { ...day, key: "sales-bills", title: "Bills" }) }, makeMe(), `/reports?report=sales-bills&period=other&from=2026-11-01&to=2026-11-30&branch=${B2}`);
    expect(asked()).toEqual([`/reports/sales-bills?from=2026-11-01&to=2026-11-30&branch=${B2}`]);
    expect(field(view!.container, "From").value).toBe("2026-11-01");
    expect(select("Branch").value).toBe(B2);
  });

  it("is written as report, dates and branch are chosen", async () => {
    const c = await show({ "GET /reports/sales-bills": json(200, { ...day, key: "sales-bills" }) });
    await click(button(c.querySelector("nav")!, "Bills"));
    await click(button(c, "7 days"));
    await pick(select("Branch"), B2);
    expect(Object.fromEntries(new URLSearchParams(window.location.search))).toEqual({ report: "sales-bills", period: "week", from: "2026-12-22", to: "2026-12-28", branch: B2 });
    expect(asked().at(-1)).toBe(`/reports/sales-bills?from=2026-12-22&to=2026-12-28&branch=${B2}`);
    await click(button(c, "Other"));
    typeInto(field(c, "From") as HTMLInputElement, "2026-12-05");
    await settle();
    expect(asked().at(-1)).toBe(`/reports/sales-bills?from=2026-12-05&to=2026-12-28&branch=${B2}`);
  });
});

describe("a choice that no longer fits", () => {
  it("shows an old bookmark's dates as Other, not as today", async () => {
    const c = await show({}, makeMe(), "/reports?report=sales-day&period=today&from=2026-12-20&to=2026-12-20");
    expect(button(c, "Other").getAttribute("aria-pressed")).toBe("true");
    expect(button(c, "Today").getAttribute("aria-pressed")).toBe("false");
    expect(asked().at(-1)).toBe("/reports/sales-day?from=2026-12-20&to=2026-12-20");
  });

  it("does not leave the old figures under a choice that could not be read", async () => {
    const c = await show({ "GET /reports/gst": (_init, url) => (url.searchParams.get("gstin")!.startsWith("29") ? json(200, gst) : apiError(500, "INTERNAL", "Broken.")) }, makeMe(), "/reports?report=gst");
    expect(text()).toContain("Summary column");
    const select = c.querySelector<HTMLSelectElement>('select[aria-label="GSTIN"]')!;
    act(() => {
      select.value = "27BBBBB0000B1Z3";
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await settle();
    expect(text()).toContain("Broken.");
    expect(text()).not.toContain("Summary column");
  });
});

describe("a report", () => {
  it("says what it is and shows every amount in full, with the totals", async () => {
    const c = await show();
    expect(c.querySelector("h2.text-xl")!.textContent).toBe("Sales by day");
    for (const part of ["1 Dec 2026 to 28 Dec 2026", "All branches", "Made 28 Dec 2026, 15:30", "₹12,34,567.50", "-₹40", "2 Dec 2026", "1,200"]) expect(text(), part).toContain(part);
    expect([...c.querySelectorAll("tfoot td, tfoot th")].map((td) => td.textContent)).toEqual(["Total", "1,203", "₹12,34,527.50"]);
    expect(text()).not.toContain("Showing");
  });

  it("scrolls a wide table inside itself with the first column fixed", async () => {
    const c = await show();
    const region = c.querySelector('[role="region"][aria-label="By day"]')!;
    expect(region.className).toContain("overflow-x-auto");
    for (const row of region.querySelectorAll("tr")) expect(row.children[0].className).toContain("sticky left-0");
  });

  it("says how many rows are not shown", async () => {
    await show({ "GET /reports/sales-day": json(200, { ...day, tables: [{ ...day.tables[0], rows: Array(500).fill(["2026-12-01", 1, "1.00"]), more: 1810 }] }) });
    expect(text()).toContain("Showing 500 of 2,310, the totals are of all.");
  });

  it("says when there is nothing", async () => {
    await show({ "GET /reports/sales-day": json(200, { ...day, tables: [{ ...day.tables[0], rows: [], total: ["Total", 0, "0.00"] }] }) });
    expect(text()).toContain("Nothing to show.");
    expect(view!.container.querySelector("table")).toBeNull();
  });

  it("without a choice of dates says it is as of now", async () => {
    const c = await show({ "GET /reports/stock-now": json(200, { ...day, key: "stock-now", title: "In stock and its worth", from: undefined, to: undefined }) }, makeMe(), "/reports?report=stock-now");
    expect(asked()).toEqual(["/reports/stock-now"]);
    expect(text()).toContain("As of now");
    expect(c.querySelector('[aria-label="Period"]')).toBeNull();
  });

  it("draws the days with none left out, shares, and the first ten, over the table they come from", async () => {
    const table = (key: string, columns: [string, "text" | "money" | "date"][], rows: ReportAnswer["tables"][number]["rows"]): ReportAnswer => ({
      ...day, key, tables: [{ name: "T", columns: columns.map(([k, kind]) => ({ key: k, label: k, kind })), rows, more: 0 }],
    });
    const draw = (answer: ReportAnswer) => {
      const drawn = renderStock(<ReportChart answer={answer} table={answer.tables[0]!} currency="₹" />);
      const html = drawn.container.innerHTML;
      drawn.unmount();
      return html;
    };
    const days = draw({ ...day, from: "2026-12-01", to: "2026-12-04" });
    for (const name of ["1 Dec", "4 Dec"]) expect(days).toContain(name);
    expect(draw({ ...day, tables: [{ ...day.tables[0]!, more: 3 }] })).not.toContain("svg"); // some days are not here
    const ways = draw(table("sales-payment", [["way", "text"], ["amount", "money"]], [["Cash", "750.00"], ["UPI", "250.00"]]));
    expect(draw(table("sales-category", [["category", "text"], ["sales", "money"]], [["Bread", "750.00"], ["Cakes", "250.00"], ["Round-off", "-0.40"]]))).toMatch(/Bread.*75%.*Cakes.*25%/);
    expect(draw(table("money-flow", [["month", "text"], ["in", "money"], ["out", "money"]], [["Nov 2026", "10.00", "5.00"], ["Dec 2026", "20.00", "7.00"]]))).toMatch(/Money in.*Money out.*Nov 2026/);
    const owing = table("customers-udhaar", [["customer", "text"], ["d30", "money"], ["older", "money"], ["owed", "money"]], [["Asha", "10.00", "0.00", "10.00"]]);
    expect(draw({ ...owing, tables: [{ ...owing.tables[0]!, total: ["Total", "10.00", "0.00", "10.00"] }] })).toMatch(/Udhaar by age.*d30.*older/);
    expect(ways).toMatch(/Cash.*₹750.*75%.*UPI.*₹250.*25%/);
    const spent = draw(table("customers-spending", [["customer", "text"], ["spent", "money"]], Array.from({ length: 12 }, (_, i) => [`C${i}`, `${i + 1}.00`])));
    expect(spent).toContain("The first 10");
    expect(spent.indexOf("C11")).toBeLessThan(spent.indexOf("C10"));
    expect(spent).not.toContain("C1<");
    expect(draw(table("sales-bills", [["way", "text"]], [["x"]]))).not.toContain("svg");
  });

  it("offers Try again when it cannot be read", async () => {
    let calls = 0;
    const c = await show({ "GET /reports/sales-day": () => (calls++ ? json(200, day) : apiError(500, "INTERNAL", "Broken.")) });
    expect(text()).toContain("Broken.");
    await click(button(c, "Try again"));
    expect(text()).toContain("₹12,34,567.50");
  });
});

describe("GST", () => {
  it("asks for a month and a GSTIN, and shows one table at a time", async () => {
    const c = await show({}, makeMe(), "/reports?report=gst");
    expect(asked()).toEqual(["/reports/gst?month=2026-12&gstin=29AAAAA0000A1Z5"]);
    expect(c.querySelectorAll("table")).toHaveLength(1);
    expect(c.querySelector("table")!.textContent).toContain("Summary column");
    await click(button(c, "B2B"));
    expect(c.querySelector("table")!.textContent).toContain("B2B column");
    await click(button(c, "Earlier month"));
    await pick(select("GSTIN"), "27BBBBB0000B1Z3");
    expect(asked().at(-1)).toBe("/reports/gst?month=2026-11&gstin=27BBBBB0000B1Z3");
  });
});

describe("download", () => {
  it("is only there with the right to export", async () => {
    const c = await show({}, makeMe({ role: "Staff", permissions: ALL_PERMISSIONS.filter((p) => p !== "reports.export") }));
    expect(text()).toContain("Print");
    expect(c.textContent).not.toContain("Download Excel");
  });

  it("says that the file is being made, keeps the page usable, and saves it", async () => {
    let answer!: (r: Response) => void;
    const c = await show({ "GET /reports/sales-day/file": () => new Promise<Response>((r) => (answer = r)) });
    URL.createObjectURL = vi.fn(() => "blob:x");
    URL.revokeObjectURL = vi.fn();
    const saved: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      saved.push(this.download);
    });
    const download = button(c, "Download Excel");
    await click(download);
    await click(download);
    expect(text()).toContain("Making the Excel file of Sales by day…");
    expect(download.getAttribute("aria-disabled")).toBe("true");
    expect(download.disabled).toBe(false);
    expect(asked().filter((p) => p.includes("/file"))).toEqual(["/reports/sales-day/file?from=2026-12-01&to=2026-12-28"]);
    await click(button(c, "Today"));
    expect(asked().at(-1)).toBe("/reports/sales-day?from=2026-12-28&to=2026-12-28");
    answer(new Response("x", { headers: { "content-disposition": 'attachment; filename="sales-day.xlsx"' } }));
    await settle();
    expect(saved).toEqual(["sales-day.xlsx"]);
    expect(text()).not.toContain("Making the");
  });

  it("says why it failed, at the button, until something else is chosen", async () => {
    const c = await show({ "GET /reports/sales-day/file": () => apiError(400, "REPORT_TOO_LONG", ERROR_MESSAGES.REPORT_TOO_LONG) });
    await click(button(c, "Download Excel"));
    expect(c.querySelector('[role="alert"]')!.textContent).toBe(`Sales by day: ${ERROR_MESSAGES.REPORT_TOO_LONG}`);
    await click(button(c, "Today"));
    expect(c.querySelector('[role="alert"]')).toBeNull();
  });
});

describe("a download after the session ended", () => {
  it("tells the page, as every other request does", async () => {
    const ended = vi.fn();
    window.addEventListener(SESSION_ENDED, ended);
    const c = await show({ "GET /reports/sales-day/file": () => apiError(401, "UNAUTHENTICATED", ERROR_MESSAGES.UNAUTHENTICATED) });
    await click(button(c, "Download Excel"));
    window.removeEventListener(SESSION_ENDED, ended);
    expect(ended).toHaveBeenCalled();
  });
});

describe("print", () => {
  const printed = () => {
    const paper: string[] = [];
    let page = "";
    vi.spyOn(window, "print").mockImplementation(() => {
      paper.push(document.getElementById("print-root")!.textContent!);
      page = document.querySelector("style[data-print]")!.textContent!;
    });
    return { paper, page: () => page };
  };

  it("has shop, title, dates, branches, time and page numbers, upright up to seven columns", async () => {
    const c = await show();
    const out = printed();
    await click(button(c, "Print"));
    for (const part of ["Bakers", "Sales by day", "1 Dec 2026 to 28 Dec 2026", "All branches", "Made 28 Dec 2026, 15:30", "₹12,34,567.50", "Total"]) expect(out.paper[0], part).toContain(part);
    expect(out.page()).toContain("size: A4;");
    expect(out.page()).toContain("counter(page)");
  });

  it("lies sideways above seven columns", async () => {
    const columns = Array.from({ length: 8 }, (_, i) => ({ key: `c${i}`, label: `C${i}`, kind: "text" as const }));
    const c = await show({ "GET /reports/sales-day": json(200, { ...day, tables: [{ name: "Wide", columns, rows: [columns.map(() => "v")], more: 0 }] }) });
    const out = printed();
    await click(button(c, "Print"));
    expect(out.page()).toContain("size: A4 landscape;");
  });

  it("prints every GST table with its name and the GSTIN", async () => {
    const c = await show({}, makeMe(), "/reports?report=gst");
    const out = printed();
    await click(button(c, "Print"));
    for (const part of ["December 2026", "GSTIN 29AAAAA0000A1Z5", "Summary", "B2B column"]) expect(out.paper[0], part).toContain(part);
  });
});

describe("consumables and assets", () => {
  const own = {
    reports: [
      { key: "stock-losses", group: "Stock", title: "Stock losses", choices: ["period", "branch", "use"] },
      { key: "suppliers-purchases", group: "Suppliers", title: "Purchases", choices: ["period", "branch", "show"] },
      { key: "assets-register", group: "Assets", title: "Assets: register", choices: ["branch"] },
    ],
  };
  const reply = (key: string) => json(200, { ...day, key, title: key });
  const routes = { "GET /reports": json(200, own), "GET /reports/stock-losses": reply("stock-losses"), "GET /reports/suppliers-purchases": reply("suppliers-purchases"), "GET /reports/assets-register": reply("assets-register") };

  it("lists the Assets group", async () => {
    const c = await show(routes, makeMe(), "/reports?report=assets-register");
    expect([...c.querySelectorAll('nav[aria-label="Reports"] h2')].map((h) => h.textContent)).toContain("Assets");
    expect(select("Goods")).toBeNull();
    expect(select("Purchases of")).toBeNull();
    expect(asked()).toEqual(["/reports/assets-register"]);
  });

  it("asks for goods for sale, own use or all", async () => {
    await show(routes, makeMe(), "/reports?report=stock-losses");
    expect([...select("Goods").options].map((o) => o.textContent)).toEqual(["For sale and own use", "For sale", "Own use"]);
    await pick(select("Goods"), "own");
    expect(new URLSearchParams(window.location.search).get("use")).toBe("own");
    expect(asked().at(-1)).toContain("use=own");
    await pick(select("Goods"), "");
    expect(asked().at(-1)).not.toContain("use=");
  });

  it("offers no such choice to who sees only one of the two, and keeps it out of what is asked", async () => {
    await show(routes, makeMe({ role: "Staff", permissions: ["reports.view", "stock.view"] }), "/reports?report=stock-losses&use=own");
    expect(select("Goods")).toBeNull();
    expect(asked().at(-1)).not.toContain("use=");
  });

  it("asks for purchases of goods, of assets or all", async () => {
    await show(routes, makeMe(), "/reports?report=suppliers-purchases");
    expect([...select("Purchases of").options].map((o) => o.textContent)).toEqual(["Goods and assets", "Goods", "Assets"]);
    await pick(select("Purchases of"), "assets");
    expect(asked().at(-1)).toContain("show=assets");
  });
});
