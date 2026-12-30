// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { ERROR_MESSAGES } from "@/shared/errors.ts";
import { useBranch } from "@/lib/branch-store.ts";
import { METHOD_KEY } from "@/lib/payment.ts";
import { useUIStore } from "@/lib/ui-store.ts";
import { B2, button, field, makeMe, typeInto } from "@/test/dom.tsx";
import { C1, E, PAYMENT, SALE, BILL, answer, billRow, customer, entry, nothing, open, press, receipt, refused, row, settle } from "@/test/customers.tsx";
import { makeBill } from "@/test/bill-detail.ts";
import { act } from "react";
import CustomersPage from "./page.tsx";

vi.mock("next/navigation", async () => await import("@/test/navigation.ts"));

let screen: ReturnType<typeof open> | undefined;
afterEach(() => {
  screen?.unmount();
  screen = undefined;
  localStorage.clear();
  vi.useRealTimers();
});

const show = async (extra: Parameters<typeof open>[0] = {}, o: Partial<Parameters<typeof open>[1]> = {}) => {
  screen = open(extra, { page: <CustomersPage />, ...o });
  await settle();
  return screen;
};
const customerPage = (extra: Parameters<typeof open>[0] = {}, o: Partial<Parameters<typeof open>[1]> = {}) => show(extra, { path: `/customers?id=${C1}`, ...o });
const text = () => document.body.textContent!;
const has = (name: string) => [...document.body.querySelectorAll("button, a")].some((b) => b.textContent?.trim() === name);
const dialog = () => document.body.querySelector<HTMLElement>('[role="dialog"]')!;
const input = (label: string) => field(dialog(), label) as HTMLInputElement;
const type = (element: HTMLInputElement, value: string) => act(async () => typeInto(element, value));
const sentTo = (method: string, path: string) => screen!.sent.filter((s) => s.method === method && s.path === path);
const down = () => {
  throw new TypeError("Failed to fetch");
};
const PAY = `/customers/${C1}/payments`;
const chip = (name: string) => button(document.querySelector('[aria-label="Show"]')!, name);
const select = (label: string) => document.querySelector<HTMLSelectElement>(`select[aria-label="${label}"]`)!;
const choose = async (label: string, value: string) => {
  await act(async () => {
    select(label).value = value;
    select(label).dispatchEvent(new Event("change", { bubbles: true }));
  });
  await settle();
};
const remindLink = () => document.querySelector<HTMLAnchorElement>('a[aria-label="Remind on WhatsApp"]');
const moreButton = () => document.querySelector<HTMLButtonElement>('button[aria-label="More for this account"]');

describe("who sees what", () => {
  it("is not allowed without customers.view or credit.receive", async () => {
    await show({}, { permissions: ["credit.manage", "bill.history"] });
    expect(text()).toContain(ERROR_MESSAGES.FORBIDDEN);
    expect(screen!.sent).toEqual([]);
  });

  it("gives someone with only credit.receive a phone field and neither list", async () => {
    await show({ "POST /customers/lookup": answer({ customer: { id: C1, name: "Nimmi Traders", balance: "1500.00", limitLeft: null } }) }, { permissions: ["credit.receive"] });
    expect(document.querySelector('[aria-label="Show"]')).toBeNull();
    expect(document.getElementById("customer-search")).toBeNull();
    expect(screen!.sent).toEqual([]);
    await type(field(document.body, "Phone number") as HTMLInputElement, "+91 98765 43210");
    await press(button(document.body, "Find"));
    expect(sentTo("POST", "/customers/lookup")[0].body).toEqual({ phone: "9876543210" });
    expect(text()).toContain("Nimmi Traders");
    expect(text()).toContain("Owes ₹1,500");
    expect(window.location.href).not.toContain("9876543210");
    await press(button(document.body, "Receive udhaar"));
    expect(input("Amount").value).toBe("1500.00");
  });

  it("drops an answer for a number that has been typed over", async () => {
    let release!: (r: Response) => void;
    await show({ "POST /customers/lookup": () => new Promise<Response>((r) => (release = r)) }, { permissions: ["credit.receive"] });
    const phone = field(document.body, "Phone number") as HTMLInputElement;
    await type(phone, "9876543210");
    await press(button(document.body, "Find"));
    await type(phone, "900");
    await act(async () => release(answer({ customer: { id: C1, name: "Old answer", balance: "1.00", limitLeft: null } })));
    await settle();
    expect(text()).not.toContain("Old answer");
  });

  it("drops the old balance and offers Try again when reading again after a payment fails", async () => {
    let looks = 0;
    const found = (balance: string) => answer({ customer: { id: C1, name: "Nimmi Traders", balance, limitLeft: null } });
    await show(
      {
        "POST /customers/lookup": () => (++looks === 1 ? found("1500.00") : looks === 2 ? down() : found("1000.00")),
        [`POST ${PAY}`]: answer(receipt()),
      },
      { permissions: ["credit.receive"] },
    );
    const quick = () => document.querySelector("#quick-title")!.closest("section")!;
    await type(field(document.body, "Phone number") as HTMLInputElement, "9876543210");
    await press(button(document.body, "Find"));
    await press(button(document.body, "Receive udhaar"));
    await press(button(dialog(), "Receive"));
    expect(quick().textContent).not.toContain("Owes ₹1,500");
    expect(quick().textContent).not.toContain("Receive udhaar");
    await press(button(quick(), "Try again"));
    expect(quick().textContent).toContain("Owes ₹1,000");
  });

  const quickly = async (extra: Parameters<typeof open>[0]) => {
    await show(extra, { permissions: ["credit.receive"] });
    await type(field(document.body, "Phone number") as HTMLInputElement, "9876543210");
    await press(button(document.body, "Find"));
    await press(button(document.body, "Receive udhaar"));
    await press(button(dialog(), "Receive"));
  };
  const owing = (balance: string) => answer({ customer: { id: C1, name: "Nimmi Traders", balance, limitLeft: null } });

  it("keeps the receipt of a saved payment when the lookup after it fails", async () => {
    let looks = 0;
    await quickly({ "POST /customers/lookup": () => (++looks === 1 ? owing("1500.00") : down()), [`POST ${PAY}`]: answer(receipt()) });
    expect(dialog().textContent).toContain("Payment received");
    expect(dialog().textContent).toContain("MN/R2627/0002");
  });

  it("keeps the reason of a refused payment when the lookup after it fails, also on a second try", async () => {
    let looks = 0;
    await quickly({ "POST /customers/lookup": () => (++looks === 1 ? owing("1500.00") : down()), [`POST ${PAY}`]: () => refused(400, "VALIDATION", "Not now.") });
    expect(dialog().textContent).toContain("Not now.");
    await press(button(dialog(), "Receive"));
    expect(dialog().textContent).toContain("Not now.");
    expect(looks).toBe(3);
  });

  it("reads the owed amount again into the open dialog after a refusal", async () => {
    let looks = 0;
    await quickly({ "POST /customers/lookup": () => owing(++looks === 1 ? "1500.00" : "400.00"), [`POST ${PAY}`]: () => refused(400, "VALIDATION", "Not now.") });
    expect(dialog().textContent).toContain("Owes ₹400");
  });

  it("says when no customer has the number, and drops an answer for a number since changed", async () => {
    let release!: (r: Response) => void;
    let calls = 0;
    await show({ "POST /customers/lookup": () => (++calls === 1 ? new Promise<Response>((r) => (release = r)) : answer({ customer: null })) }, { permissions: ["credit.receive"] });
    const phone = field(document.body, "Phone number") as HTMLInputElement;
    await type(phone, "9876543210");
    await press(button(document.body, "Find"));
    await type(phone, "9000000000");
    await press(button(document.body, "Find"));
    await act(async () => release(answer({ customer: { id: C1, name: "Old answer", balance: "1.00", limitLeft: null } })));
    await settle();
    expect(text()).toContain("No customer has this number.");
    expect(text()).not.toContain("Old answer");
  });

  it("has the quick way under Owing only with credit.receive", async () => {
    await show({}, { permissions: ["customers.view"] });
    await press(chip("Owing 1"));
    expect(document.body.querySelector("#quick-phone")).toBeNull();
    expect(text()).toContain("₹1,500");
    screen!.unmount();
    await show();
    expect(document.querySelector("#quick-phone")).toBeNull();
    await press(chip("Owing 1"));
    expect(document.querySelector("#quick-phone")).not.toBeNull();
  });
});

describe("the list", () => {
  it("searches by the body, never the address, with sorts, filters and paging", async () => {
    await show({
      "POST /customers/search": (init) => {
        const { offset } = JSON.parse(init.body as string) as { offset: number };
        return answer({ total: 51, items: offset === 0 ? Array.from({ length: 50 }, (_, i) => row({ id: E(i), name: `Person ${i}` })) : [row({ name: "Last one" })] });
      },
    });
    const last = () => sentTo("POST", "/customers/search").at(-1)!;
    expect(last().body).toEqual({ sort: "name", offset: 0 });
    expect(text()).toContain("Showing 50 of 51 customers");
    await press(button(document.body, "Show more"));
    expect(last().body).toMatchObject({ offset: 50 });
    expect(text()).toContain("Last one");
    vi.useFakeTimers();
    await act(async () => typeInto(field(document.body, "Search by name or phone") as HTMLInputElement, "9876"));
    await act(async () => vi.advanceTimersByTime(300));
    vi.useRealTimers();
    await settle();
    expect(last()).toMatchObject({ path: "/customers/search", body: { search: "9876", offset: 0 } });
    expect(window.location.search).toBe("");
    await choose("Sort by", "spend");
    await press(chip("Not seen lately"));
    expect(last().body).toEqual({ search: "9876", sort: "spend", lapsed: 30, offset: 0 });
    await choose("Not seen for", "60");
    expect(last().body).toEqual({ search: "9876", sort: "spend", lapsed: 60, offset: 0 });
    await choose("Not seen for", "90");
    expect(last().body).toEqual({ search: "9876", sort: "spend", lapsed: 90, offset: 0 });
    // With words in the search, "Owing" is the ordinary list of those who owe.
    await press(chip("Owing 1"));
    expect(chip("Owing 1").getAttribute("aria-pressed")).toBe("true");
    expect(last().body).toEqual({ search: "9876", sort: "spend", owing: true, offset: 0 });
    expect(document.querySelector("#quick-phone")).toBeNull();
    expect(document.querySelector('[id^="c-"]')).not.toBeNull();
    await press(chip("Everyone"));
    expect(last().body).toEqual({ search: "9876", sort: "spend", offset: 0 });
  });

  it("keeps the newest answer when an older one comes later", async () => {
    let release!: (r: Response) => void;
    let calls = 0;
    await show({ "POST /customers/search": () => (++calls === 1 ? new Promise<Response>((r) => (release = r)) : answer({ total: 1, items: [row({ name: "Newer" })] })) });
    await choose("Sort by", "visits");
    await act(async () => release(answer({ total: 1, items: [row({ name: "Older" })] })));
    await settle();
    expect(text()).toContain("Newer");
    expect(text()).not.toContain("Older");
  });

  it("says on a row how many bills, when the last was, and that nothing is owed", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-24T06:00:00Z"));
    const items = [
      row({ id: E(1), visits: 4, lastVisit: "2026-12-24", balance: "0.00" }),
      row({ id: E(2), visits: 1, lastVisit: "2026-12-20" }),
      row({ id: E(3), visits: 2, lastVisit: "2025-12-20" }),
      row({ id: E(4), visits: 0, lastVisit: null }),
    ];
    await show({ "POST /customers/search": answer({ total: 4, items }) });
    const said = items.map((i) => document.getElementById(`c-${i.id}`)!.textContent);
    expect(said[0]).toContain("4 bills, last today");
    expect(said[0]).toContain("Owes nothing");
    expect(said[1]).toContain("1 bill, last 20 Dec");
    expect(said[1]).not.toContain("2026");
    expect(said[2]).toContain("2 bills, last 20 Dec 2025");
    expect(said[3]).toContain("No bills yet");
  });

  it("opens who owes from ?tab=udhaar", async () => {
    await show({}, { path: "/customers?tab=udhaar" });
    expect(chip("Owing 1").getAttribute("aria-pressed")).toBe("true");
    expect(document.getElementById(`o-${C1}`)).not.toBeNull();
  });

  it("opens a customer by id and comes back", async () => {
    await show();
    await press(document.getElementById(`c-${C1}`)!);
    expect(window.location.search).toBe(`?id=${C1}`);
    await press(button(document.body, "Details"));
    expect(text()).toContain("12 Market Road");
    await press(button(document.body, "All customers"));
    expect(window.location.search).toBe("");
    expect(document.activeElement?.id).toBe(`c-${C1}`);
  });

  it("adds a customer only with customers.edit, and offers the one who has the number", async () => {
    await show({}, { permissions: ["customers.view"] });
    expect(has("Add customer")).toBe(false);
    screen!.unmount();
    await show({
      "POST /customers": refused(409, "CUSTOMER_PHONE_TAKEN", "Another customer already has that phone number."),
      "POST /customers/lookup": answer({ customer: { id: C1, name: "Nimmi Traders", balance: "0.00", limitLeft: null } }),
    });
    await press(button(document.body, "Add customer"));
    await type(input("Phone number"), "098765 43210");
    await type(input("Name"), "Nimmi");
    await press(button(dialog(), "Save"));
    expect(sentTo("POST", "/customers")[0].body).toEqual({ phone: "9876543210", name: "Nimmi" });
    expect(text()).toContain("Another customer already has that phone number.");
    await press(button(dialog(), "Open that customer"));
    expect(window.location.search).toBe(`?id=${C1}`);
  });
});

describe("a customer", () => {
  it("says what an undo undid, and marks the entry it undid as undone or partly undone", async () => {
    const undo = (amount: string) => entry(5, { type: "reversal", amount, balance: "2000.00", on: "2026-12-24", reverses: PAYMENT.id, reversible: null });
    const lines = async (items: unknown[]) => {
      await customerPage({ [`GET /customers/${C1}/entries`]: answer({ items, next: null }) });
      return [...document.querySelectorAll("[data-entry]")].map((li) => li.textContent!);
    };
    let [undone, paid] = await lines([undo("500.00"), PAYMENT]);
    expect(undone).toContain("Undone: payment of ₹500, 20 Dec");
    expect(paid).toContain("Undone");
    expect(paid).not.toContain("Partly undone");
    screen!.unmount();
    [undone, paid] = await lines([undo("200.00"), PAYMENT]);
    expect(paid).toContain("Partly undone");
    screen!.unmount();
    [undone] = await lines([undo("500.00")]);
    expect(undone).toContain("Undone");
    expect(undone).not.toContain("Undone:");
  });

  it("says in words what a return did to the account", async () => {
    const items = [
      entry(6, { type: "refund", amount: "100.00", balance: "0.00", method: "cash" }),
      entry(5, { type: "return_used", amount: "50.00", balance: "-100.00" }),
      entry(4, { type: "return", amount: "-300.00", balance: "-150.00", billId: BILL, billNumber: "MN/N2627/0004" }),
    ];
    await customerPage({ [`GET /customers/${C1}/entries`]: answer({ items, next: null }) });
    const shown = [...document.querySelectorAll("[data-entry]")].map((e) => e.textContent!);
    expect(shown[0]).toContain("Money handed back");
    expect(shown[1]).toContain("Used for exchange");
    expect(shown[2]).toContain("Goods returned");
    expect(shown[2]).toContain("MN/N2627/0004");
  });

  it("shows the account newest first, each entry with its icon, in plain words, with balances, who and where", async () => {
    await customerPage({
      [`GET /customers/${C1}/entries`]: answer({ items: [entry(3, { type: "write_off", amount: "-100.00", balance: "1400.00", note: "Old friend" }), PAYMENT, SALE], next: null }),
    });
    const items = [...document.querySelectorAll<HTMLElement>("[data-entry]")];
    const lines = items.map((li) => li.textContent!);
    expect(lines.map((l) => l.slice(0, 6))).toEqual(["Let go", "Paid b", "Bill o"]);
    expect(items.map((li) => li.dataset.side)).toEqual(["got", "got", "gave"]);
    for (const item of items) expect(item.querySelector("[aria-hidden] svg")).not.toBeNull();
    expect(lines[0]).toContain("−₹100");
    expect(lines[0]).toContain("Old friend");
    expect(lines[0]).toContain("Then owes ₹1,400");
    expect(lines[1]).toContain("UPI");
    expect(lines[1]).toContain("MN/R2627/0001");
    expect(lines[2]).toContain("+₹2,000");
    expect(lines[2]).toContain("20 Dec 2026");
    expect(lines[2]).toContain("Ravi");
    expect(lines[2]).toContain("Main");
    // In few words on the line; the rest is inside, shown once it is pressed.
    const summaries = items.map((li) => li.querySelector("details > summary")!.textContent!);
    expect(summaries[1]).toContain("Paid by UPI");
    expect(summaries[2]).toContain("MN/N2627/0004, ");
    expect(summaries[2]).not.toContain("Ravi");
    for (const item of items) expect(item.querySelector("details")!.open).toBe(false);
  });

  it.each([["cash", "Paid in cash"], ["upi", "Paid by UPI"], ["card", "Paid by card"]])("names a payment by %s", async (method, said) => {
    await customerPage({ [`GET /customers/${C1}/entries`]: answer({ items: [{ ...PAYMENT, method }], next: null }) });
    expect(document.querySelector("[data-entry] summary")!.textContent).toContain(said);
  });

  it("says a day as today, without this year, and with another year", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-24T06:00:00Z"));
    await customerPage({
      [`GET /customers/${C1}/entries`]: answer({ items: [entry(3, { on: "2026-12-24", billNumber: "MN/N3" }), entry(2, { on: "2026-12-20", billNumber: "MN/N2" }), entry(1, { on: "2025-12-20", billNumber: "MN/N1" })], next: null }),
    });
    const meta = [...document.querySelectorAll("[data-entry] summary > span > span:last-child")].map((e) => e.textContent);
    expect(meta).toEqual(["MN/N3, today", "MN/N2, 20 Dec", "MN/N1, 20 Dec 2025"]);
  });

  it("says what the shop holds, never a negative debt, and hands back only then", async () => {
    await customerPage({}, { stored: customer({ balance: "-200.00" }) });
    expect(text()).toContain("Shop holds ₹200 for them");
    expect(text()).not.toContain("−₹200");
    expect(has("Receive udhaar")).toBe(false);
    expect(has("Let go")).toBe(false);
    expect(has("Hand back")).toBe(true);
    screen!.unmount();
    await customerPage();
    expect(has("Hand back")).toBe(false);
  });

  it("shows buttons and bills only with their rights", async () => {
    // The API gives a bill's id only to someone with bill.history.
    await customerPage({ [`GET /customers/${C1}/entries`]: answer({ items: [PAYMENT, { ...SALE, billId: null }], next: null }) }, { permissions: ["customers.view"] });
    for (const name of ["Receive payment", "Let go", "Old balance", "Limit", "Undo", "Edit", "Delete", "Print a copy", "MN/N2627/0004"]) expect(has(name), name).toBe(false);
    expect(moreButton()).toBeNull();
    expect(sentTo("POST", "/bills/search")).toEqual([]);
    expect(document.querySelector('[aria-label="Customer"]')!.textContent).not.toContain("Bills");
    screen!.unmount();
    await customerPage({}, { permissions: ["customers.view", "credit.manage"] });
    expect(has("Undo")).toBe(true);
    expect(has("Print a copy")).toBe(false);
    screen!.unmount();
    await customerPage();
    for (const name of ["Receive payment", "Let go", "Old balance", "Undo", "Print a copy"]) expect(has(name), name).toBe(true);
    await press(button(document.body, "Details"));
    for (const name of ["Limit", "Edit", "Delete"]) expect(has(name), name).toBe(true);
    expect(sentTo("POST", "/bills/search")[0].body).toEqual({ customerId: C1 });
  });

  it("opens a bill of one's branches, and names one of another without a link", async () => {
    await customerPage({
      [`GET /customers/${C1}/entries`]: answer({ items: [SALE, entry(4, { billId: null, billNumber: "AN/N2627/0009" })], next: null }),
      "POST /bills/search": answer({ items: [billRow()], next: null, staff: [] }),
      [`GET /bills/${BILL}`]: answer({ ...makeBill(), id: BILL, number: "MN/N2627/0004" }),
    });
    expect(text()).toContain("AN/N2627/0009");
    expect(has("AN/N2627/0009")).toBe(false);
    await press(button(document.querySelectorAll("[data-entry]")[0]!, "MN/N2627/0004"));
    expect(sentTo("GET", `/bills/${BILL}`)).toHaveLength(1);
    expect(dialog().textContent).toContain("MN/N2627/0004");
  });

  it("loads the entries before", async () => {
    await customerPage({
      [`GET /customers/${C1}/entries`]: (_init, url) => answer(url.searchParams.get("before") ? { items: [SALE], next: null } : { items: [PAYMENT], next: PAYMENT.id }),
    });
    await press(button(document.body, "Show older entries"));
    expect(document.querySelectorAll("[data-entry]")).toHaveLength(2);
  });

  const tabLabels = () => [...document.querySelectorAll<HTMLButtonElement>('[aria-label="Customer"] button')].map((b) => b.textContent);
  const tabPressed = (name: string) => [...document.querySelectorAll<HTMLButtonElement>('[aria-label="Customer"] button')].find((b) => b.textContent === name)!.getAttribute("aria-pressed");

  it("has the four tabs for the Owner with loyalty on, with Account chosen", async () => {
    await customerPage({}, { stored: customer({ loyalty: { points: 120, birthday: null, anniversary: null, offer: null } }), role: "Owner" });
    expect(tabLabels()).toEqual(["Account", "Bills", "Points", "Details"]);
    expect(tabPressed("Account")).toBe("true");
  });

  it("has no Bills without bill.history, and no Points without loyalty", async () => {
    await customerPage({}, { permissions: ["customers.view", "credit.manage"] });
    expect(tabLabels()).toEqual(["Account", "Details"]);
    screen!.unmount();
    await customerPage();
    expect(tabLabels()).toEqual(["Account", "Bills", "Details"]);
  });

  it("shows no foot when it would hold nothing, and labels the account as a region", async () => {
    await customerPage({}, { permissions: ["customers.view"], stored: customer({ balance: "0.00" }) });
    const account = document.querySelector<HTMLElement>('[aria-labelledby="customer-tab-account"]')!;
    expect(account.getAttribute("role")).toBe("region");
    expect(account.nextElementSibling).toBeNull();
  });

  it("shows Account when a reload finds the chosen tab no longer offered", async () => {
    let reads = 0;
    await customerPage({
      [`GET /customers/${C1}`]: () => answer(++reads === 1 ? customer({ loyalty: { points: 120, birthday: null, anniversary: null, offer: null } }) : customer()),
      [`POST ${PAY}`]: answer(receipt()),
    });
    await press(button(document.body, "Receive payment"));
    // The Points tab is pressed while the payment is open; the payment's reload then finds loyalty off.
    await press(button(document.body, "Points"));
    await press(button(dialog(), "Receive"));
    expect([...document.querySelectorAll('[aria-label="Customer"] button')].map((b) => b.textContent)).toEqual(["Account", "Bills", "Details"]);
    expect(document.querySelector('[aria-label="Customer"] button[aria-pressed="true"]')!.textContent).toBe("Account");
  });

  it("keeps Details chosen after a Limit is saved from it", async () => {
    await customerPage({ [`PUT /customers/${C1}/limit`]: nothing() });
    await press(button(document.body, "Details"));
    await press(button(document.body, "Limit"));
    await press(button(dialog(), "Continue"));
    await press(button(dialog(), "Remove the limit"));
    expect(document.querySelector('[aria-label="Customer"] button[aria-pressed="true"]')!.textContent).toBe("Details");
  });

  it("puts the older entries under the others", async () => {
    await customerPage({
      [`GET /customers/${C1}/entries`]: (_init, url) => answer(url.searchParams.get("before") ? { items: [SALE], next: null } : { items: [PAYMENT], next: PAYMENT.id }),
    });
    await press(button(document.body, "Show older entries"));
    expect([...document.querySelectorAll("[data-entry]")].map((li) => li.textContent!.slice(0, 6))).toEqual(["Paid b", "Bill o"]);
  });

  it("offers a WhatsApp reminder only while money is owed", async () => {
    await customerPage();
    const link = remindLink()!;
    expect(link.textContent).toBe("Remind");
    expect(link.getAttribute("href")).toContain("https://wa.me/919876543210?text=");
    expect(decodeURIComponent(link.getAttribute("href")!)).toContain("₹1,500 is due");
    expect(link.target).toBe("_blank");
    expect(link.rel).toContain("noopener");
    screen!.unmount();
    await customerPage({}, { stored: customer({ balance: "-200.00" }) });
    expect(remindLink()).toBeNull();
  });

  it("keeps Let go and Old balance behind More for this account until it is pressed", async () => {
    await customerPage();
    expect(text()).toContain("Owes ₹1,500");
    const hidden = (name: string) => button(document.body, name).parentElement!.classList.contains("hidden");
    expect(moreButton()!.getAttribute("aria-expanded")).toBe("false");
    for (const name of ["Let go", "Old balance"]) expect(hidden(name), name).toBe(true);
    await press(moreButton()!);
    expect(moreButton()!.getAttribute("aria-expanded")).toBe("true");
    for (const name of ["Let go", "Old balance"]) expect(hidden(name), name).toBe(false);
    await press(moreButton()!);
    expect(hidden("Let go")).toBe(true);
    screen!.unmount();
    await customerPage({}, { stored: customer({ balance: "-200.00" }) });
    expect(hidden("Hand back")).toBe(true);
    await press(moreButton()!);
    expect(hidden("Hand back")).toBe(false);
  });

  it("keeps Receive payment, Let go and Old balance on Account, and Edit, Limit and Delete on Details", async () => {
    await customerPage();
    for (const name of ["Receive payment", "Let go", "Old balance"]) expect(has(name), name).toBe(true);
    for (const name of ["Edit", "Limit", "Delete"]) expect(has(name), name).toBe(false);
    await press(button(document.body, "Details"));
    for (const name of ["Edit", "Limit", "Delete"]) expect(has(name), name).toBe(true);
    expect(has("Receive payment")).toBe(false);
  });

  it("keeps the chosen tab after a payment", async () => {
    await customerPage({ [`POST ${PAY}`]: answer(receipt()) });
    await press(button(document.body, "Account"));
    await press(button(document.body, "Receive payment"));
    await press(button(dialog(), "Receive"));
    expect(tabPressed("Account")).toBe("true");
    expect(sentTo("GET", `/customers/${C1}`)).toHaveLength(2);
  });

  it("prints a copy of a payment, marked when it was undone", async () => {
    await customerPage({ [`GET /customers/${C1}/entries/${PAYMENT.id}/receipt`]: answer({ ...receipt({ id: PAYMENT.id }), copy: true, reversed: true }) });
    await press(button(document.body, "Print a copy"));
    expect(dialog().textContent).toContain("CANCELLED");
    expect(dialog().textContent).toContain("Copy");
    expect(has("Print")).toBe(true);
  });
});

describe("receiving a payment", () => {
  const start = async (extra: Parameters<typeof open>[0] = {}, o: Partial<Parameters<typeof open>[1]> = {}) => {
    await customerPage({ [`POST ${PAY}`]: answer(receipt()), ...extra }, o);
    await press(button(document.body, "Receive payment"));
  };

  it("suggests the whole balance, shows what will still be owed, and refuses more or nothing", async () => {
    await start();
    expect(input("Amount").value).toBe("1500.00");
    await type(input("Amount"), "500");
    expect(dialog().textContent).toContain("Will still owe ₹1,000");
    for (const [value, message] of [["1500.01", "Only ₹1,500 is owed. Enter that or less."], ["0", "Enter an amount above zero"], ["", "Enter an amount above zero"]]) {
      await type(input("Amount"), value);
      await press(button(dialog(), "Receive"));
      expect(dialog().textContent).toContain(message);
    }
    expect(sentTo("POST", PAY)).toEqual([]);
  });

  it("takes part of it, starting with the method used last, then gives a receipt and the new balance", async () => {
    localStorage.setItem("vyom-pay-method", "upi");
    await start({ [`POST ${PAY}`]: answer(receipt({ method: "card" })) });
    expect((document.getElementById("pay-upi") as HTMLInputElement).checked).toBe(true);
    await act(async () => document.getElementById("pay-card")!.click());
    await type(input("Amount"), "500");
    await press(button(dialog(), "Receive"));
    expect(sentTo("POST", PAY)[0].body).toEqual({ requestKey: expect.any(String), amount: "500.00", method: "card" });
    expect(sentTo("POST", PAY)[0].headers["x-branch-id"]).toBeTruthy();
    expect(dialog().textContent).toContain("MN/R2627/0002");
    expect(dialog().textContent).toContain("still owes ₹1,000");
    expect(has("Print")).toBe(true);
    expect(localStorage.getItem("vyom-pay-method")).toBe("card");
    expect(sentTo("GET", `/customers/${C1}`)).toHaveLength(2);
  });

  it("is taken in a closed branch, while the other udhaar actions are not offered", async () => {
    await start({}, { closed: true });
    expect(dialog()).not.toBeNull();
    for (const name of ["Let go", "Old balance", "Undo"]) expect(has(name), name).toBe(false);
    screen!.unmount();
    await customerPage({}, { closed: true, role: "Owner" });
    expect(has("Let go")).toBe(true);
  });

  it("sends once however often it is pressed", async () => {
    await start({ [`POST ${PAY}`]: () => new Promise<Response>(() => {}) });
    const save = button(dialog(), "Receive");
    await act(async () => {
      save.click();
      save.click();
    });
    await act(async () => save.click());
    expect(sentTo("POST", PAY)).toHaveLength(1);
  });

  for (const [what, first] of [["a lost answer", down], ["BUSY", () => refused(503, "BUSY", ERROR_MESSAGES.BUSY)]] as const) {
    it(`freezes after ${what}, tries again with the same key and body, and warns before closing`, async () => {
      let calls = 0;
      await start({ [`POST ${PAY}`]: () => (++calls === 1 ? first() : answer(receipt())) });
      await press(button(dialog(), "Receive"));
      expect(input("Amount").matches(":disabled")).toBe(true);
      const leaving = new Event("beforeunload", { cancelable: true });
      window.dispatchEvent(leaving);
      expect(leaving.defaultPrevented).toBe(true);
      await press(button(dialog(), "Close"));
      expect(dialog().textContent).toContain("may have gone through");
      await press(button(dialog(), "Keep open"));
      // The drawer could not be read either: that notice's own button sits in the frozen part, where CSS hides it.
      await press([...dialog().querySelectorAll("button")].find((b) => b.textContent === "Try again" && !b.matches(":disabled"))!);
      const sent = sentTo("POST", PAY);
      expect(sent).toHaveLength(2);
      expect(sent[1].body).toEqual(sent[0].body);
      expect(dialog().textContent).toContain("MN/R2627/0002");
    });
  }

  it("frees the form after a refusal, reads the balance again, and uses a new key", async () => {
    let calls = 0;
    await start({ [`POST ${PAY}`]: () => (++calls === 1 ? refused(400, "VALIDATION", "Only 100.00 is owed. Enter that or less.") : answer(receipt())) });
    await press(button(dialog(), "Receive"));
    expect(dialog().textContent).toContain("Only ₹100 is owed.");
    expect(input("Amount").matches(":disabled")).toBe(false);
    expect(sentTo("GET", `/customers/${C1}`)).toHaveLength(2);
    await press(button(dialog(), "Receive"));
    const sent = sentTo("POST", PAY);
    expect(sent[1].body!.requestKey).not.toBe(sent[0].body!.requestKey);
  });

  it("shows one message, with the amount and its sign, when the balance was less than typed", async () => {
    let calls = 0;
    await start({
      [`POST ${PAY}`]: () => (++calls === 1 ? refused(400, "VALIDATION", "Only 100.00 is owed. Enter that or less.") : answer(receipt())),
      [`GET /customers/${C1}`]: answer(customer({ balance: "100.00" })),
    });
    await type(input("Amount"), "500");
    await press(button(dialog(), "Receive"));
    expect(dialog().textContent).toContain("Only ₹100 is owed. Enter that or less.");
    expect(dialog().textContent).not.toContain("Only 100.00");
    expect(dialog().textContent).not.toContain("That is more than is owed.");
  });

  it("treats an answer it can't read as a lost one", async () => {
    await start({ [`POST ${PAY}`]: answer({}) });
    await press(button(dialog(), "Receive"));
    expect(dialog().textContent).toContain("may or may not have been saved");
  });

  it("sends the person to the account when the branch changes under a frozen payment", async () => {
    await start({ [`POST ${PAY}`]: down });
    await press(button(dialog(), "Receive"));
    await act(async () => useBranch.getState().setActive(makeMe().shop.id, B2));
    await settle();
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(useUIStore.getState().message).toContain("Check the account");
  });

  it("remembers the method used under the key the payment lib names", async () => {
    await start({ [`POST ${PAY}`]: answer(receipt({ method: "upi" })) });
    await press(button(dialog(), "Receive"));
    expect(localStorage.getItem(METHOD_KEY)).toBe("upi");
  });

  it("asks before it throws away a typed amount", async () => {
    await start();
    await type(input("Amount"), "5");
    await press(button(dialog(), "Cancel"));
    expect(dialog().textContent).toContain("Close without saving?");
  });
});

describe("udhaar actions", () => {
  const act_ = async (name: string, extra: Parameters<typeof open>[0], o: Partial<Parameters<typeof open>[1]> = {}) => {
    await customerPage(extra, o);
    if (name !== "Undo") await press(moreButton()!);
    await press(button(document.body, name));
  };

  it("lets go only after a reason and a confirmation naming the amount", async () => {
    const path = `/customers/${C1}/write-offs`;
    await act_("Let go", { [`POST ${path}`]: answer({ id: E(8), balance: "1300.00" }) });
    await type(input("Amount"), "200");
    await press(button(dialog(), "Continue"));
    expect(dialog().textContent).toContain("Please give a reason.");
    await type(input("Reason"), "Old friend");
    await type(input("Amount"), "1600");
    await press(button(dialog(), "Continue"));
    expect(dialog().textContent).toContain("Only ₹1,500 is owed.");
    await type(input("Amount"), "200");
    await press(button(dialog(), "Continue"));
    expect(sentTo("POST", path)).toEqual([]);
    expect(dialog().textContent).toContain("Let go ₹200");
    expect(dialog().textContent).toContain("will owe ₹1,300");
    await press(button(dialog(), "Let go ₹200"));
    expect(sentTo("POST", path)[0].body).toEqual({ requestKey: expect.any(String), amount: "200.00", reason: "Old friend" });
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(sentTo("GET", `/customers/${C1}`)).toHaveLength(2);
  });

  it("sends a confirmed write-off once however often it is pressed", async () => {
    const path = `/customers/${C1}/write-offs`;
    await act_("Let go", { [`POST ${path}`]: () => new Promise<Response>(() => {}) });
    await type(input("Amount"), "200");
    await type(input("Reason"), "Old friend");
    await press(button(dialog(), "Continue"));
    const confirm = button(dialog(), "Let go ₹200");
    await act(async () => {
      confirm.click();
      confirm.click();
    });
    await act(async () => confirm.click());
    expect(sentTo("POST", path)).toHaveLength(1);
  });

  it("enters an old balance with a date that is not in the future", async () => {
    const path = `/customers/${C1}/opening`;
    await act_("Old balance", { [`POST ${path}`]: answer({ id: E(8), balance: "1800.00" }) });
    await type(input("Amount"), "300");
    expect(input("Owed since").max).toBe(input("Owed since").value);
    await type(input("Owed since"), "2999-01-01");
    await press(button(dialog(), "Continue"));
    expect(dialog().textContent).toContain("The date can't be in the future.");
    await type(input("Owed since"), "2026-01-05");
    await press(button(dialog(), "Continue"));
    expect(dialog().textContent).toContain("₹300");
    expect(dialog().textContent).toContain("will owe ₹1,800");
    await press(button(dialog(), "Add ₹300"));
    expect(sentTo("POST", path)[0].body).toEqual({ requestKey: expect.any(String), amount: "300.00", date: "2026-01-05" });
  });

  it("hands back no more than the shop holds", async () => {
    const path = `/customers/${C1}/refunds`;
    await act_("Hand back", { [`POST ${path}`]: answer({ id: E(8), balance: "0.00" }) }, { stored: customer({ balance: "-200.00" }) });
    expect(input("Amount").value).toBe("200.00");
    await type(input("Amount"), "201");
    await press(button(dialog(), "Continue"));
    expect(dialog().textContent).toContain("The shop holds only ₹200");
    await type(input("Amount"), "200");
    await press(button(dialog(), "Continue"));
    await press(button(dialog(), "Hand back ₹200"));
    expect(sentTo("POST", path)[0].body).toEqual({ requestKey: expect.any(String), amount: "200.00", method: "cash" });
  });

  it("undoes an entry with a reason and a confirmation naming the new balance, and shows the refusal as it is", async () => {
    const path = `/customers/${C1}/entries/${PAYMENT.id}/reverse`;
    await act_("Undo", { [`POST ${path}`]: refused(400, "VALIDATION", "The credit this would take away was already used on a bill. Cancel that bill first.") });
    await type(input("Reason"), "Wrong person");
    await press(button(dialog(), "Continue"));
    expect(dialog().textContent).toContain("₹500");
    expect(dialog().textContent).toContain("will owe ₹2,000");
    await press(button(dialog(), "Undo ₹500"));
    expect(sentTo("POST", path)[0].body).toEqual({ requestKey: expect.any(String), reason: "Wrong person" });
    expect(dialog().textContent).toContain("Cancel that bill first.");
  });

  it("sets a limit or none, after a confirmation, and says it only stops new udhaar", async () => {
    const path = `/customers/${C1}/limit`;
    await customerPage({ [`PUT ${path}`]: nothing() });
    await press(button(document.body, "Details"));
    await press(button(document.body, "Limit"));
    expect(dialog().textContent).toContain("only stops new udhaar");
    await act(async () => document.getElementById("limit-some")!.click());
    await type(input("Limit amount"), "5000");
    await press(button(dialog(), "Continue"));
    expect(dialog().textContent).toContain("₹5,000");
    await press(button(dialog(), "Set limit ₹5,000"));
    expect(sentTo("PUT", path)[0].body).toEqual({ limit: "5000.00" });
    await press(button(document.body, "Limit"));
    await press(button(dialog(), "Continue"));
    await press(button(dialog(), "Remove the limit"));
    expect(sentTo("PUT", path)[1].body).toEqual({ limit: null });
  });

  it("can be closed after the connection drops while saving a limit", async () => {
    await customerPage({ [`PUT /customers/${C1}/limit`]: down });
    await press(button(document.body, "Details"));
    await press(button(document.body, "Limit"));
    await press(button(dialog(), "Continue"));
    await press(button(dialog(), "Remove the limit"));
    expect(dialog().textContent).toContain("may or may not have been saved");
    await press(button(dialog(), "Cancel"));
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });
});

describe("editing and deleting", () => {
  it("sends nothing when nothing was changed", async () => {
    await customerPage();
    await press(button(document.body, "Details"));
    await press(button(document.body, "Edit"));
    await press(button(dialog(), "Save"));
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(sentTo("PATCH", `/customers/${C1}`)).toEqual([]);
  });

  it("shows what is stored now after a version conflict, keeps what was typed, and saves only that", async () => {
    let stored = customer();
    let calls = 0;
    await customerPage({
      [`GET /customers/${C1}`]: () => answer(stored),
      [`PATCH /customers/${C1}`]: () => {
        if (++calls > 1) return nothing();
        stored = customer({ version: 4, name: "Nimmi & Sons", address: "14 Market Road" });
        return refused(409, "CUSTOMER_CHANGED", ERROR_MESSAGES.CUSTOMER_CHANGED);
      },
    });
    await press(button(document.body, "Details"));
    await press(button(document.body, "Edit"));
    await type(input("Name"), "Nimmi Stores");
    await press(button(dialog(), "Save"));
    expect(dialog().textContent).toContain("Name: Nimmi & Sons");
    // What is stored is already on screen, so the person is not told to reload.
    expect(dialog().textContent).toContain("Check what is stored now, then save again.");
    expect(dialog().textContent).not.toContain("Reload");
    expect(input("Name").value).toBe("Nimmi Stores");
    expect(input("Address").value).toBe("14 Market Road");
    await press(button(dialog(), "Save"));
    expect(sentTo("PATCH", `/customers/${C1}`)[1].body).toEqual({ version: 4, name: "Nimmi Stores" });
  });

  it("explains a delete, is refused with a balance, and goes back to the list after one", async () => {
    let calls = 0;
    await customerPage({ [`DELETE /customers/${C1}`]: () => (++calls === 1 ? refused(409, "HAS_BALANCE", ERROR_MESSAGES.HAS_BALANCE) : nothing()) });
    await press(button(document.body, "Details"));
    await press(button(document.body, "Delete"));
    expect(dialog().textContent).toContain("Bills keep the name");
    expect(dialog().textContent).toContain("can't be undone");
    await press(button(dialog(), "Delete customer"));
    expect(dialog().textContent).toContain(ERROR_MESSAGES.HAS_BALANCE);
    await press(button(dialog(), "Delete customer"));
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(window.location.search).toBe("");
  });

  it("counts a delete whose answer was lost as done when the repeat finds nothing", async () => {
    let calls = 0;
    await customerPage({ [`DELETE /customers/${C1}`]: () => (++calls === 1 ? down() : refused(404, "NOT_FOUND", ERROR_MESSAGES.NOT_FOUND)) });
    await press(button(document.body, "Details"));
    await press(button(document.body, "Delete"));
    await press(button(dialog(), "Delete customer"));
    expect(dialog().textContent).toContain("may or may not have been saved");
    await press(button(dialog(), "Delete customer"));
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });

  it("shows NOT_FOUND as an error when the first try gets it", async () => {
    await customerPage({ [`DELETE /customers/${C1}`]: refused(404, "NOT_FOUND", ERROR_MESSAGES.NOT_FOUND) });
    await press(button(document.body, "Details"));
    await press(button(document.body, "Delete"));
    await press(button(dialog(), "Delete customer"));
    expect(dialog().textContent).toContain(ERROR_MESSAGES.NOT_FOUND);
  });
});

describe("who owes", () => {
  const head = () => document.querySelector(".dark-panel");
  const total = () => head()?.textContent;
  const bar = () => head()!.querySelector<HTMLElement>("i");
  const owedRequests = () => sentTo("GET", "/customers/owing?sort=amount&offset=0");
  const owedAnswer = (o: Record<string, unknown>) => ({ "GET /customers/owing": answer({ total: 1, owed: "1500.00", items: [], ...o }) });

  it("says what is owed and paid back at the head, on everyone and on owing, and nothing where that is not known", async () => {
    await show();
    expect(total()).toBe("Owed to you₹1,500₹500 paid backthis month");
    expect(owedRequests()).toHaveLength(1);
    await press(chip("Owing 1"));
    expect(total()).toBe("Owed to you₹1,500₹500 paid backthis month");
    screen!.unmount();
    await show({ "GET /customers/owing": down });
    expect(total()).toBeUndefined();
    expect(chip("Owing").textContent).toBe("Owing");
    expect(text()).toContain("Nimmi Traders");
  });

  it("draws the bar as far as what was paid is of paid and owed", async () => {
    await show();
    expect(bar()!.style.width).toBe("25%");
    screen!.unmount();
    await show(owedAnswer({ paidBack: "0.00" }));
    expect(bar()!.style.width).toBe("0%");
    expect(total()).toContain("₹0 paid back");
  });

  it("has no paid back and no bar for an answer without it", async () => {
    await show(owedAnswer({}));
    expect(total()).toBe("Owed to you₹1,500");
    expect(bar()).toBeNull();
  });

  it("counts on Owing how many owe, and says no count of none", async () => {
    await show(owedAnswer({ total: 3 }));
    expect(chip("Owing 3").getAttribute("aria-pressed")).toBe("false");
    screen!.unmount();
    await show(owedAnswer({ total: 0 }));
    expect(chip("Owing").textContent).toBe("Owing");
  });

  it("shows the total, two sorts, how old, and call and reminder links that open only on a press", async () => {
    await show();
    await press(chip("Owing 1"));
    expect(text()).toContain("Receive a payment");
    expect(text()).toContain("₹1,500");
    expect(text()).toContain("1 customer owes");
    expect(text()).toContain("12 days");
    const links = [...document.querySelectorAll("a")];
    expect(links.find((a) => a.textContent === "Call")!.getAttribute("href")).toBe("tel:9876543210");
    const remind = remindLink()!;
    expect(remind.textContent).toBe("Remind");
    expect(remind.getAttribute("href")).toContain("https://wa.me/919876543210?text=");
    expect(decodeURIComponent(remind.getAttribute("href")!)).toContain("₹1,500 is due");
    expect(remind.target).toBe("_blank");
    expect(remind.rel).toContain("noopener");
    // Once for the total at the head of the page, once for the list.
    expect(owedRequests()).toHaveLength(2);
    expect([...select("Sort by").options].map((o) => o.textContent)).toEqual(["Largest first", "Oldest first"]);
    await choose("Sort by", "age");
    expect(sentTo("GET", "/customers/owing?sort=age&offset=0")).toHaveLength(1);
  });
});

describe("where a customer opens", () => {
  const list = () => document.getElementById("customer-search")!.closest<HTMLElement>("[data-list]")!;

  it("is beside the list on a wide screen, the row marked and the list read again after a change", async () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener() {}, removeEventListener() {} }));
    await show({ [`POST /customers/${C1}/payments`]: answer(receipt()) });
    await press(document.getElementById(`c-${C1}`)!);
    expect(document.getElementById(`c-${C1}`)!.getAttribute("aria-current")).toBe("true");
    const before = sentTo("POST", "/customers/search").length;
    await press(button(document.body, "Receive payment"));
    await press(button(dialog(), "Receive"));
    expect(sentTo("POST", "/customers/search").length).toBeGreaterThan(before);
    vi.unstubAllGlobals();
  });

  it("says what is owed in words, and its payment dialog lies outside any container", async () => {
    await show({ "POST /customers/lookup": answer({ customer: { id: C1, name: "Nimmi Traders", balance: "1500.00", limitLeft: null } }) });
    await press(chip("Owing 1"));
    expect(document.getElementById(`o-${C1}`)!.textContent).toContain("Owes ₹1,500");
    await type(field(document.body, "Phone number") as HTMLInputElement, "9876543210");
    await press(button(document.body, "Find"));
    await press(button(document.body, "Receive udhaar"));
    // `position: fixed` inside a container-type element is wrong in older Safari and Android.
    expect(dialog().closest('[class*="@container"]')).toBeNull();
  });

  it("is alone on a phone, with the way back", async () => {
    await customerPage();
    expect(list().className).toContain("max-lg:hidden");
    await press(button(document.body, "All customers"));
    expect(list().className).not.toContain("max-lg:hidden");
  });
});

describe("the tabs of a customer, reviewed", () => {
  it("shows Receive payment and no Bills tab to someone with customers.view and credit.receive only", async () => {
    await customerPage({}, { permissions: ["customers.view", "credit.receive"] });
    expect(has("Receive payment")).toBe(true);
    expect(document.querySelector('[aria-label="Customer"]')!.textContent).not.toContain("Bills");
  });
});
