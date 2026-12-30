// @vitest-environment jsdom
import { act, type ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import StaffPage from "@/app/(app)/staff/page.tsx";
import { apiError, button, field, json, typeInto } from "@/test/dom.tsx";
import { B1, B2, down, id, makeMe, pick, renderStock, settle, server } from "@/test/stock.tsx";
import type { Reply } from "@/test/products.tsx";
import { todayIn } from "@/shared/stock-rules.ts";
import type { PermissionKey } from "@/shared/permissions.ts";
import { People } from "./People.tsx";

let address = "";
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }), usePathname: () => "/staff", useSearchParams: () => new URLSearchParams(address) }));

const today = todayIn("Asia/Kolkata");
const RAVI = id(50);
const LOGIN = { id: id(60), userId: "ravi", name: "Ravi Kumar" };
const rate = (o: object = {}) => ({ from: "2026-12-01", kind: "monthly", amount: "12000.00", daysOff: "4", holidaysPaid: true, ...o });
const row = (o: object = {}) => ({
  id: RAVI, name: "Ravi", phone: "9876500000", branchId: B1, branchName: "Main", login: null, firstDay: "2026-12-01", lastDay: null,
  mayTouchPay: true, rate: rate(), due: "4000.00", advance: "1500.00", ...o,
});
const person = (o: object = {}) => ({
  ...row(), note: "", version: 3, stretches: [{ from: "2026-12-01", to: null }], rates: [rate()], opening: null, ...o,
});
const slip = { id: id(70), number: "MN/PS/0001", kind: "monthly", from: "2026-12-01", to: "2026-12-31", madeAt: `${today}T10:00:00Z`, toPay: "11000.00", takenBack: "1000.00", undone: false };
const payment = (o: object = {}) => ({ id: id(80), number: "MN/PY/0001", kind: "pay", paidOn: "2026-12-05", amount: "7000.00", toAdvance: "0.00", ways: ["cash"], note: "", undone: false, ...o });

let view: ReturnType<typeof renderStock> | null = null;
let sent: ReturnType<typeof server>["sent"] = [];
const branches = [{ id: B1, name: "Main", code: "MN", isOpen: true }, { id: B2, name: "Annex", code: "AN", isOpen: true }];
const owner = () => makeMe({ branches });
const staff = (...permissions: PermissionKey[]) => ({ ...owner(), user: { ...owner().user, role: "Staff" as const, permissions } });

async function show(routes: Record<string, Reply> = {}, me = owner(), ui: ReactNode = <People />) {
  const api = server({
    "GET /people": json(200, { people: [row()] }),
    "GET /people/logins": json(200, { logins: [{ ...LOGIN, branchIds: [B2] }] }),
    "GET /people/:id": json(200, person()),
    [`GET /people/${RAVI}`]: json(200, person()),
    [`GET /attendance/person/${RAVI}`]: json(200, {
      month: today.slice(0, 7),
      person: {
        id: RAVI, name: "Ravi", kind: "monthly", home: { branchId: B1, name: "Main" }, stretches: [],
        days: [{ date: "2026-12-03", mark: "half", note: "Left early", by: "Asha", markedIn: null, changed: false }],
        totals: { present: 20, half: 1, off: 2, holiday: 1 }, daysOff: { used: "2.5", paid: "4" },
      },
    }),
    "GET /staff": json(200, [{ id: LOGIN.id, archivedAt: null }]),
    ...routes,
  });
  sent = api.sent;
  vi.stubGlobal("fetch", api.fetchMock);
  view = renderStock(ui, me);
  await settle();
}

const dialog = () => [...document.querySelectorAll('[role="dialog"]')].at(-1)! as HTMLElement;
const body = () => document.body.textContent!;
const click = async (e: HTMLElement) => {
  act(() => e.click());
  await settle();
};
const press = (name: string, within: ParentNode = document.body) => click(button(within, name));
const has = (name: string) => [...document.querySelectorAll("button")].some((b) => b.textContent!.trim() === name);
const type = (label: string, value: string) => act(() => typeInto(field(dialog(), label) as HTMLInputElement, value));
const choose = (label: string, value: string) => pick(field(dialog(), label) as unknown as HTMLSelectElement, value);
const open = async (name = "Ravi") => click([...document.querySelectorAll("li button")].find((b) => [...b.querySelectorAll("span")].some((e) => !e.closest("[aria-hidden]") && e.textContent!.startsWith(name)))! as HTMLElement);
const requests = (method: string, path: string) => sent.filter((s) => s.method === method && s.path.split("?")[0] === path);

afterEach(() => {
  view?.unmount();
  view = null;
  address = "";
  vi.unstubAllGlobals();
});

describe("the Staff page", () => {
  it("has a tab for each right only, and opens the one in the address", async () => {
    await show({}, owner(), <StaffPage />);
    const tabs = () => [...document.querySelectorAll("button[id^=\"staff-tab\"]")].map((b) => b.textContent);
    expect(tabs()).toEqual(["Attendance", "Pay", "People"]);
    await press("People");
    expect(body()).toContain("9876500000");
    view!.unmount();
    address = "tab=people";
    await show({}, owner(), <StaffPage />);
    expect(document.querySelector('[aria-pressed="true"]')!.textContent).toBe("People");
    view!.unmount();
    address = "tab=pay";
    await show({}, staff("advance.view"), <StaffPage />);
    expect(tabs()).toEqual([]);
    expect(body()).toContain("9876500000");
    view!.unmount();
    await show({}, staff(), <StaffPage />);
    expect(document.querySelector('[role="alert"]')).not.toBeNull();
    expect(requests("GET", "/people")).toEqual([]);
  });
});

describe("a person by address", () => {
  it("opens them on the People tab", async () => {
    address = `tab=people&person=${RAVI}`;
    await show({}, owner(), <StaffPage />);
    expect(dialog().textContent).toContain("Ravi");
    expect(requests("GET", `/people/${RAVI}`).length).toBe(1);
  });
});

describe("the list", () => {
  it("tells two of the same name apart, shows who has left when asked, and offers Add only to staff.manage", async () => {
    await show({
      "GET /people": () => {
        const left = sent.at(-1)!.path.includes("left=true");
        return json(200, { people: left ? [row({ name: "Gone", lastDay: "2026-12-20" })] : [row(), row({ id: id(51), phone: "9999900000", branchName: "Annex", login: LOGIN })] });
      },
    });
    expect(body()).toContain("9876500000");
    expect(body()).toContain("9999900000");
    expect(body()).toContain("Annex");
    expect(body()).toContain("Login ravi");
    await act(async () => typeInto(document.querySelector<HTMLInputElement>('input[type="search"]')!, "99999"));
    expect(body()).not.toContain("9876500000");
    pick(document.querySelector<HTMLSelectElement>("#people-show")!, "left");
    await act(async () => typeInto(document.querySelector<HTMLInputElement>('input[type="search"]')!, ""));
    await settle();
    expect(body()).toContain("Left 20 Dec 2026");
    view!.unmount();
    await show({}, staff("advance.view"));
    expect(has("Add person")).toBe(false);
  });
});

describe("adding a person", () => {
  it("takes the name and branch from a chosen login, sends pay and what was open, and shows the warning", async () => {
    await show({ "POST /people": json(201, { id: RAVI, warning: "Another person in this branch is also called Ravi Kumar." }) });
    await press("Add person");
    choose("Login (optional)", LOGIN.id);
    expect(field(dialog(), "Name").value).toBe("Ravi Kumar");
    expect((field(dialog(), "Branch") as unknown as HTMLSelectElement).value).toBe(B2);
    expect(field(dialog(), "First day").value).toBe(today);
    type("Pay a month (optional)", "12000");
    type("Paid days off a month", "4");
    type("Pay still due", "300");
    await press("Add person", dialog());
    const made = requests("POST", "/people")[0]!.body!;
    expect(made).toMatchObject({
      name: "Ravi Kumar", phone: "", branchId: B2, note: "", appUserId: LOGIN.id, firstDay: today,
      rate: { kind: "monthly", amount: "12000.00", daysOff: "4", holidaysPaid: true },
      opening: { due: "300.00", advance: "0.00", onDate: today },
    });
    expect(made.requestKey).toBeTruthy();
    const status = [...document.querySelectorAll('[role="status"]')].find((s) => s.textContent!.includes("also called"))!;
    expect(document.activeElement).toBe(status);
  });

  it("asks nothing about pay without the right, and keeps what was typed when saving fails", async () => {
    await show({ "POST /people": () => apiError(500, "INTERNAL", "Something went wrong.") }, staff("staff.manage"));
    await press("Add person");
    expect(dialog().textContent).not.toContain("Pay");
    type("Name", "Meena");
    choose("Branch", B1);
    await press("Add person", dialog());
    expect(field(dialog(), "Name").value).toBe("Meena");
    expect(requests("POST", "/people")[0]!.body).not.toHaveProperty("rate");
  });

  it("says what is missing and sends nothing", async () => {
    await show({}, owner());
    await press("Add person");
    await press("Add person", dialog());
    expect(dialog().textContent).toContain("Enter the person's name.");
    expect(dialog().textContent).toContain("Choose a branch.");
    expect(requests("POST", "/people")).toEqual([]);
  });
});

describe("a person", () => {
  it("shows both figures apart, their payslips, payments, attendance and pay over time", async () => {
    await show({
      [`GET /people/${RAVI}`]: json(200, person({
        payslips: [slip], payments: [payment(), payment({ id: id(81), number: "MN/AD/0001", kind: "advance", amount: "1500.00", undone: true })],
        advancesLetGo: [{ id: id(90), amount: "200.00", onDate: "2026-12-06", note: "Left the shop", undone: false }],
        rates: [rate({ from: "2026-11-01", amount: "10000.00" }), rate()], older: true,
      })),
    });
    await open();
    const t = body();
    for (const part of ["Still to pay₹4,000", "Advance to get back₹1,500", "MN/PS/0001", "₹11,000", "₹1,000 advance taken back", "Payment", "Cash", "Advance given", "Undone", "Advance let go", "Left the shop",
      "Present 20 · Half days 1 · Days off 2 · Holidays 1", "Paid days off used: 2.5 of 4", "Half day", "Left early", "From 1 Nov 2026", "₹10,000 a month"]) expect(t).toContain(part);
    await press("Show all");
    expect(requests("GET", `/people/${RAVI}`).at(-1)!.path).toContain("all=true");
    await press("Pay");
    expect(dialog().textContent).toContain("Pay");
    await press("Close", dialog());
    expect(document.activeElement).toBe(button(document.body, "Pay"));
    expect(has("Give advance")).toBe(true);
  });

  it("draws no amount the answer leaves out, and only the buttons the rights allow", async () => {
    const bare = { rate: undefined, rates: undefined, due: undefined, opening: undefined };
    await show({ [`GET /people/${RAVI}`]: json(200, person(bare)) }, staff("advance.view"));
    await open();
    expect(body()).not.toContain("Still to pay");
    expect(body()).toContain("Advance to get back₹1,500");
    for (const name of ["Pay", "Give advance", "Change pay", "Edit", "Mark as left"]) expect(has(name)).toBe(false);
    expect(body()).not.toContain("Attendance");
    view!.unmount();
    await show({ [`GET /people/${RAVI}`]: json(200, person({ ...bare, advance: undefined })) }, staff("staff.manage"));
    await open();
    expect(body()).not.toContain("₹");
    expect(has("Edit")).toBe(true);
  });

  it("offers nothing about pay, days or login on one's own record", async () => {
    await show({ [`GET /people/${RAVI}`]: json(200, person({ mayTouchPay: false, login: LOGIN })) }, staff("staff.manage", "salary.view", "salary.edit", "salary.pay", "advance.approve"));
    await open();
    expect(body()).toContain("This is your own record: only the Owner changes its pay, days and login.");
    for (const name of ["Pay", "Give advance", "Change pay", "Mark as left", "Delete", "Open from before Vyom", "Remove"]) expect(has(name)).toBe(false);
    await press("Edit");
    expect(dialog().textContent).not.toContain("First day");
    expect(dialog().textContent).not.toContain("Login");
    type("Name", "Ravi K");
    await press("Save", dialog());
    expect(requests("PATCH", `/people/${RAVI}`)[0]!.body).toEqual({ version: 3, name: "Ravi K" });
  });

  it("changes pay from a day, saying what it follows on, and removes one after asking", async () => {
    await show({ [`PUT /people/${RAVI}/rates`]: new Response(null, { status: 204 }), [`DELETE /people/${RAVI}/rates/2026-12-01`]: new Response(null, { status: 204 }) });
    await open();
    await press("Change pay");
    type("From", "2027-01-01");
    expect(dialog().textContent).toContain("Follows ₹12,000 a month from 1 Dec 2026.");
    type("Pay a month", "13000");
    await press("Save pay", dialog());
    expect(requests("PUT", `/people/${RAVI}/rates`)[0]!.body).toEqual({ from: "2027-01-01", kind: "monthly", amount: "13000.00", daysOff: "4", holidaysPaid: true });
    await click(document.querySelector<HTMLElement>('button[aria-label="Remove the pay from 1 Dec 2026"]')!);
    expect(requests("DELETE", `/people/${RAVI}/rates/2026-12-01`)).toEqual([]);
    await press("Remove", dialog());
    expect(requests("DELETE", `/people/${RAVI}/rates/2026-12-01`)).toHaveLength(1);
  });

  it("marks as left, reminding that the login still works, and takes back someone who returns", async () => {
    await show({ [`GET /people/${RAVI}`]: json(200, person({ login: LOGIN })), [`POST /people/${RAVI}/left`]: new Response(null, { status: 204 }) });
    await open();
    await press("Mark as left");
    expect(dialog().textContent).toContain("Their login ravi still works.");
    expect(dialog().querySelector('a[href="/settings?tab=staff"]')!.textContent).toBe("Logins and roles");
    expect(field(dialog(), "Last day").value).toBe(today);
    await press("Mark as left", dialog());
    expect(requests("POST", `/people/${RAVI}/left`)[0]!.body).toEqual({ lastDay: today });
    view!.unmount();
    await show({ [`GET /people/${RAVI}`]: json(200, person({ lastDay: "2026-12-20" })), [`POST /people/${RAVI}/back`]: new Response(null, { status: 204 }) });
    await open();
    expect(body()).toContain("Left. Last day 20 Dec 2026.");
    expect(has("Change last day")).toBe(true);
    await press("Came back");
    await press("Save", dialog());
    expect(requests("POST", `/people/${RAVI}/back`)[0]!.body).toEqual({ firstDay: today });
  });

  it("corrects what was open before Vyom against the figures seen", async () => {
    await show({ [`GET /people/${RAVI}`]: json(200, person({ opening: { due: "300.00", advance: "0.00", onDate: "2026-12-01" } })), [`PUT /people/${RAVI}/opening`]: new Response(null, { status: 204 }) });
    await open();
    await press("Open from before Vyom");
    type("Pay still due", "500");
    await press("Save", dialog());
    expect(requests("PUT", `/people/${RAVI}/opening`)[0]!.body).toEqual({ due: "500.00", advance: "0.00", onDate: "2026-12-01", seen: { due: "300.00", advance: "0.00" } });
  });
});

describe("after the review", () => {
  const monthStart = `${today.slice(0, 8)}01`;

  it("counts a new person's pay from this month when the first day is older, and it can be changed", async () => {
    await show({ "POST /people": json(201, { id: RAVI }) });
    await press("Add person");
    type("Name", "Meena");
    choose("Branch", B1);
    type("First day", "2019-04-01");
    type("Pay a month (optional)", "12000");
    type("Paid days off a month", "4");
    expect(field(dialog(), "Pay counts from").value).toBe(monthStart);
    await press("Add person", dialog());
    expect(requests("POST", "/people")[0]!.body).toMatchObject({ firstDay: "2019-04-01", rate: { from: monthStart } });
  });

  it("starts a first pay set later from this month too", async () => {
    await show({ [`GET /people/${RAVI}`]: json(200, person({ firstDay: "2019-04-01", rates: [], rate: null })) });
    await open();
    await press("Set pay");
    expect(field(dialog(), "From").value).toBe(monthStart);
  });

  it("loads the list again when Add person is closed after a lost answer", async () => {
    await show({ "POST /people": () => down() });
    await press("Add person");
    type("Name", "Meena");
    choose("Branch", B1);
    await press("Add person", dialog());
    const before = requests("GET", "/people").length;
    // The line's own Close: the dialog's X has the same name.
    const say = () => click([...dialog().querySelectorAll("button")].filter((b) => b.textContent === "Close").at(-1)!);
    await say();
    await say();
    expect(requests("GET", "/people").length).toBe(before + 1);
  });

  it("loads the person and the list again when one of their dialogs is closed after a lost answer", async () => {
    await show({ [`PUT /people/${RAVI}/rates`]: () => down() });
    await open();
    await press("Change pay");
    type("Pay a month", "13000");
    await press("Save pay", dialog());
    const [one, all] = [requests("GET", `/people/${RAVI}`).length, requests("GET", "/people").length];
    await press("Cancel", dialog());
    await press("Close without saving", dialog());
    expect(requests("GET", `/people/${RAVI}`).length).toBe(one + 1);
    expect(requests("GET", "/people").length).toBe(all + 1);
  });

  it("says it looks saved when the repeat after a lost answer is refused", async () => {
    const lostThen = (refusal: Response) => {
      let tries = 0;
      return () => (++tries === 1 ? down() : refusal.clone());
    };
    const SAID = "This looks saved already. Close this and check.";
    await show({ [`PUT /people/${RAVI}/opening`]: lostThen(apiError(409, "STAFF_CHANGED", "changed")) });
    await open();
    await press("Open from before Vyom");
    type("Pay still due", "500");
    await press("Save", dialog());
    await press("Save", dialog());
    expect(dialog().textContent).toContain(SAID);
    view!.unmount();
    await show({ [`GET /people/${RAVI}`]: json(200, person({ lastDay: "2026-12-20" })), [`POST /people/${RAVI}/back`]: lostThen(apiError(400, "VALIDATION", "Ravi has not left.")) });
    await open();
    await press("Came back");
    await press("Save", dialog());
    await press("Save", dialog());
    expect(dialog().textContent).toContain(SAID);
  });

  it("offers Pay only when something is due", async () => {
    await show({ [`GET /people/${RAVI}`]: json(200, person({ due: "0.00" })) });
    await open();
    expect(has("Give advance")).toBe(true);
    expect(has("Pay")).toBe(false);
  });

  it("names a whole month on a payslip as elsewhere", async () => {
    await show({ [`GET /people/${RAVI}`]: json(200, person({ payslips: [slip] })) });
    await open();
    expect(body()).toContain("December 2026 · ₹1,000 advance taken back");
  });

  it("keeps the focus on the tab chosen", async () => {
    await show({}, owner(), <StaffPage />);
    await press("People");
    expect(document.activeElement).toBe(button(document.body, "People"));
  });
});

describe("what a person has", () => {
  const holding = { assets: [{ id: id(90), no: 1, name: "Fridge", state: "person", categoryName: "Kitchen" }], next: null };
  const links = () => [...dialog().querySelectorAll('section[aria-label="Has now"] a')].map((a) => [a.textContent, a.getAttribute("href")]);

  it("is listed under Has now, each opening its asset", async () => {
    await show({ "GET /assets": json(200, holding) });
    await open();
    expect(sent.map((s) => s.path)).toContain(`/assets?person=${RAVI}`);
    expect(links()).toEqual([["A-0001 Fridge", "/assets?search=A-0001"]]);
  });

  it("shows no section with nothing held, and asks nothing without assets.view", async () => {
    await show({ "GET /assets": json(200, { assets: [], next: null }) });
    await open();
    expect(dialog().querySelector('section[aria-label="Has now"]')).toBeNull();
    view!.unmount();
    await show({}, staff("staff.manage"));
    await open();
    expect(sent.some((s) => s.path.startsWith("/assets"))).toBe(false);
  });

  it("is named after their last day is saved, which it does not stop", async () => {
    await show({ "GET /assets": json(200, holding), [`POST /people/${RAVI}/left`]: json(200, { stillHas: [{ no: 1, name: "Fridge" }, { no: 12, name: "Phone" }] }) });
    await open();
    await press("Mark as left");
    await press("Mark as left", dialog());
    expect(requests("POST", `/people/${RAVI}/left`)).toHaveLength(1);
    const said = dialog().querySelector('[role="status"]')!;
    expect(said.textContent).toBe("Ravi still has A-0001 Fridge, A-0012 Phone. Take them back in Assets.");
    expect(document.activeElement).toBe(said);
  });

  it("is named without sending to take it back who may not", async () => {
    await show({ [`POST /people/${RAVI}/left`]: json(200, { stillHas: [{ no: 1, name: "Fridge" }] }) }, staff("staff.manage"));
    await open();
    await press("Mark as left");
    await press("Mark as left", dialog());
    expect(dialog().querySelector('[role="status"]')!.textContent).toBe("Ravi still has A-0001 Fridge.");
  });
});
