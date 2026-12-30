// @vitest-environment jsdom
// Points, dates and greetings on the Customers screens. Loyalty off: not a word of them.
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import CustomersPage from "@/app/(app)/customers/page.tsx";
import { button, field, typeInto } from "@/test/dom.tsx";
import { C1, answer, customer, nothing, open, press, row, settle } from "@/test/customers.tsx";

vi.mock("next/navigation", async () => await import("@/test/navigation.ts"));

const WORDS = /point|offer|birthday|anniversary/i;
// "pointer" in a class name is the mouse's, not the shop's points.
const shown = (el: Element) => el.innerHTML.replace(/pointer/g, "");
const SETTINGS = { loyaltyEnabled: true, earnPoints: 1, earnPer: "100.00", pointsPerRupee: 10, minPoints: 100, offerPercent: "10.00", offerCap: "200.00" };
const loyalty = { points: 120, birthday: "12-24", anniversary: null as string | null, offer: "birthday" as "birthday" | "anniversary" | null };
const on = customer({ loyalty });

let screen: ReturnType<typeof open> | undefined;
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-24T06:00:00Z"));
});
afterEach(() => {
  screen?.unmount();
  screen = undefined;
  localStorage.clear();
  vi.useRealTimers();
});

const show = async (extra: Parameters<typeof open>[0] = {}, o: Partial<Parameters<typeof open>[1]> = {}) => {
  screen = open({ "GET /shop/settings": answer(SETTINGS), ...extra }, { page: <CustomersPage />, ...o });
  await settle();
  return screen;
};
const OFF = { "GET /shop/settings": answer({ loyaltyEnabled: false }) };
const page = (extra: Parameters<typeof open>[0] = {}, o: Partial<Parameters<typeof open>[1]> = {}) => show(extra, { path: `/customers?id=${C1}`, stored: on, ...o });
const text = () => document.body.textContent!;
const dialog = () => document.body.querySelector<HTMLElement>('[role="dialog"]')!;
const select = (label: string) => field(dialog(), label) as unknown as HTMLSelectElement;
const pick = (element: HTMLSelectElement, value: string) =>
  act(async () => {
    element.value = value;
    element.dispatchEvent(new Event("change", { bubbles: true }));
  });
const sentTo = (method: string, path: string) => screen!.sent.filter((s) => s.method === method && s.path === path);
const save = async () => press(button(dialog(), "Save"));

describe("loyalty off", () => {
  it("says nothing on the list, the filter, a customer, the form or the delete question", async () => {
    await show(OFF);
    expect(shown(document.body)).not.toMatch(WORDS);
    await press(button(document.body, "Add customer"));
    expect(shown(document.body)).not.toMatch(WORDS);
    screen!.unmount();
    await page(OFF, { stored: customer({ months: [] }) }); // a chart's own styles say "pointer"
    expect(shown(document.body)).not.toMatch(WORDS);
    expect(sentTo("GET", `/customers/${C1}/points`)).toEqual([]);
    await press(button(document.body, "Details"));
    expect(shown(document.body)).not.toMatch(WORDS);
    await press(button(document.body, "Edit"));
    expect(dialog().innerHTML).not.toMatch(WORDS);
    await press(button(dialog(), "Cancel"));
    await press(button(document.body, "Delete"));
    expect(dialog().innerHTML).not.toMatch(WORDS);
  });
});

describe("the dates", () => {
  const add = async () => {
    await show({ "POST /customers": answer({ id: C1 }, 201) });
    await press(button(document.body, "Add customer"));
    await act(async () => typeInto(field(dialog(), "Phone number") as HTMLInputElement, "9876543210"));
  };

  it("are a day and a month, 29 February allowed", async () => {
    await add();
    await pick(select("Birthday day"), "29");
    await pick(select("Birthday month"), "02");
    await save();
    expect(sentTo("POST", "/customers")[0].body).toEqual({ phone: "9876543210", birthday: "02-29" });
  });

  it.each([
    ["31", "04", "April has only 30 days."],
    ["5", "", "Choose both the day and the month, or neither."],
  ])("refuse %s and %s with a clear message", async (day, month, message) => {
    await add();
    await pick(select("Anniversary day"), day.padStart(2, "0"));
    await pick(select("Anniversary month"), month);
    await save();
    expect(dialog().textContent).toContain(message);
    expect(sentTo("POST", "/customers")).toEqual([]);
  });

  it("of a stored customer are shown, and clearing one sends null", async () => {
    await page({ [`PATCH /customers/${C1}`]: nothing() });
    await press(button(document.body, "Details"));
    expect(text()).toContain("24 December");
    await press(button(document.body, "Edit"));
    expect([select("Birthday day").value, select("Birthday month").value]).toEqual(["24", "12"]);
    await pick(select("Birthday day"), "");
    await pick(select("Birthday month"), "");
    await save();
    expect(sentTo("PATCH", `/customers/${C1}`)[0].body).toEqual({ version: 3, birthday: null });
  });
});

describe("the points account", () => {
  const entry = (n: number, o: Record<string, unknown>) => ({ id: `e${n}`, type: "earn", points: 10, balance: 10, at: "2026-12-20T05:00:00.000000Z", branchName: "Main", actorName: "Ravi", billId: null, billNumber: "MN/N2627/0004", returnNumber: null, ...o });
  it("lists what moved, with the balance after each", async () => {
    await page({ [`GET /customers/${C1}/points`]: answer({ points: 120, next: null, items: [entry(2, { type: "return", points: -4, balance: 120, returnNumber: "MN/NC2627/0001" }), entry(1, { balance: 124, points: 124 })] }) });
    await press(button(document.body, "Points"));
    for (const part of ["120 points", "Goods returned", "−4", "Earned on a bill", "+124", "MN/N2627/0004", "MN/NC2627/0001"]) expect(text()).toContain(part);
  });

  it("is named as lost when the customer is deleted", async () => {
    await page({ [`GET /customers/${C1}/points`]: answer({ points: 120, next: null, items: [] }) });
    await press(button(document.body, "Details"));
    await press(button(document.body, "Delete"));
    expect(dialog().textContent).toContain("Their 120 points will be lost.");
  });
});

describe("greetings", () => {
  const items = [row({ name: "Meena", loyalty }), row({ id: "00000000-0000-4000-8000-000000000002", name: "Asha", phone: "9000000001", loyalty: { points: 0, birthday: null, anniversary: "12-28", offer: null } })];
  const birthdays = async (when: "today" | "week") => {
    await press(button(document.querySelector('[aria-label="Show"]')!, "Birthdays"));
    await pick(document.querySelector<HTMLSelectElement>('select[aria-label="When"]')!, when);
    await settle();
  };
  const links = () => [...document.querySelectorAll<HTMLAnchorElement>('a[href^="https://wa.me/"]')];

  it("filters today and the next 7 days, and opens WhatsApp with name, occasion, offer and points", async () => {
    await show({ "POST /customers/search": answer({ total: 2, items }) });
    await birthdays("week");
    expect(sentTo("POST", "/customers/search").at(-1)!.body).toMatchObject({ occasion: "week" });
    expect(text()).toContain("Birthday today");
    expect(text()).toContain("Anniversary on 28 Dec");
    expect(links()[0]!.href).toContain("https://wa.me/919876543210?text=");
    expect(decodeURIComponent(links()[0]!.href)).toContain("Happy birthday, Meena! Best wishes from");
    expect(decodeURIComponent(links()[0]!.href)).toContain("10% off, up to ₹200");
    expect(decodeURIComponent(links()[0]!.href)).toContain("You have 120 points");
    expect(links()[0]!.target).toBe("_blank");
  });

  const message = async (l: Partial<typeof loyalty>) => {
    await show({ "POST /customers/search": answer({ total: 1, items: [row({ name: "Meena", loyalty: { ...loyalty, ...l } })] }) });
    await birthdays("today");
    expect(sentTo("POST", "/customers/search").at(-1)!.body).toMatchObject({ occasion: "today" });
    return decodeURIComponent(links()[0]!.href);
  };

  it("promises no offer where none is due today", async () => {
    const said = await message({ offer: null });
    expect(said).toContain("Happy birthday, Meena!");
    expect(said).not.toMatch(/offer|% off/i);
  });

  it("greets for the occasion whose offer is due, of two on one day", async () => {
    const said = await message({ anniversary: "12-24", offer: "anniversary" });
    expect(said).toContain("Happy anniversary, Meena!");
    expect(said).toContain("Our anniversary offer: 10% off");
  });

  it("is not there on the ordinary list", async () => {
    await show({ "POST /customers/search": answer({ total: 2, items }) });
    expect(links()).toEqual([]);
  });
});
