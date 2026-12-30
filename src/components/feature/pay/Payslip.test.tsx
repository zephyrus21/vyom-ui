// @vitest-environment jsdom
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Topbar } from "@/components/layout/Topbar.tsx";
import { button, json } from "@/test/dom.tsx";
import { id, makeMe, renderStock, settle, server } from "@/test/stock.tsx";
import type { Reply } from "@/test/products.tsx";
import { amountInWords } from "@/shared/bill-math.ts";
import { todayIn } from "@/shared/stock-rules.ts";
import { dayText } from "@/lib/receipt-text.ts";
import { MyPay } from "./MyPay.tsx";
import { PayslipPrint } from "./PayslipSlip.tsx";
import { PayslipView } from "./PayslipView.tsx";
import { payslipText, type Slip } from "./slip-text.ts";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }), usePathname: () => "/my-pay", useSearchParams: () => new URLSearchParams() }));

const today = todayIn("Asia/Kolkata");
const month = today.slice(0, 7);
const facts = (o: object = {}) => ({ days: 31, present: 25, half: 1, off: 5, holiday: 0, unmarked: 3, paidOff: "4", beyond: "1.5", salary: "12000.00", deduction: "580.65", earned: "11419.35", ...o });
const slip = (o: object = {}): Slip => ({
  id: id(70), number: "MN/PS/0002", kind: "monthly", personId: id(50), name: "Ravi Kumar", branchName: "Main", branch: { name: "Main", address: "12 MG Road", phone: "080 1234" }, from: "2026-12-01", to: "2026-12-31",
  madeAt: "2026-12-26T10:00:00Z", madeBy: "Asha", facts: facts(), rates: [], marks: {},
  lines: [
    { kind: "correction", forPayslipId: id(71), number: "MN/PS/0001", reason: "", amount: "-400.00" },
    { kind: "extra", forPayslipId: null, number: null, reason: "Festival bonus", amount: "1000.00" },
  ],
  corrections: [{ payslipId: id(71), number: "MN/PS/0001", from: "2026-11-01", to: "2026-11-30", why: [{ day: "2026-11-30", was: "present", now: "off" }] }],
  rounding: "-0.35", total: "12019.00", takenBack: "2000.00", toPay: "10019.00", paid: "4000.00", advanceLeft: "3000.00", undone: null, ...o,
});

let view: ReturnType<typeof renderStock> | null = null;
let sent: ReturnType<typeof server>["sent"] = [];
async function show(ui: React.ReactNode, routes: Record<string, Reply> = {}, me = makeMe()) {
  const api = server(routes);
  sent = api.sent;
  vi.stubGlobal("fetch", api.fetchMock);
  view = renderStock(ui, me);
  await settle();
}
beforeEach(() => localStorage.clear());
afterEach(() => {
  view?.unmount();
  view = null;
  vi.unstubAllGlobals();
});

// What Print would copy: the hidden paper.
const paper = () => document.querySelector("[hidden]")!.textContent!;
const click = async (e: HTMLElement) => {
  act(() => e.click());
  await settle();
};

describe("amounts in words", () => {
  it.each([
    [0n, "Zero Rupees Only"],
    [100n, "One Rupee Only"],
    [1_00_000_00n, "One Lakh Rupees Only"],
    [1_00_00_000_00n, "One Crore Rupees Only"],
    [12_50_00_000_50n, "Twelve Crore Fifty Lakh Rupees and Fifty Paise Only"],
  ])("%s", (paise, words) => expect(amountInWords(paise)).toBe(words));
});

describe.each([["A4", "a4"], ["80 mm", "80"]])("the payslip on %s", (label, stored) => {
  beforeEach(() => localStorage.setItem("vyom-paper", stored));

  it("says who, for when, every figure, in words, and what was paid by today", async () => {
    await show(<PayslipPrint slip={slip()} />);
    expect(button(document.body, label).getAttribute("aria-pressed")).toBe("true");
    for (const part of [
      "Bakers", "12 MG Road", "080 1234", "MN/PS/0002", "Ravi Kumar", "December 2026",
      "Present 25", "Half days 1", "Days off 5", "Holidays 0", "Paid days off: 4", "3 days not marked: paid",
      "Salary₹12,000", "1½ days off beyond 4−₹580.65", "Festival bonus₹1,000",
      "Correction for November 2026 · MN/PS/0001", "−₹400", "Changed since payslip MN/PS/0001:", "30 Nov: Present → Day off",
      "Rounding−₹0.35", "Total₹12,019", "Advance taken back−₹2,000", "Advance left after it₹3,000", "To pay₹10,019",
      "Ten Thousand Nineteen Rupees Only",
    ]) expect(paper(), part).toContain(part);
    expect(paper()).toContain(`Paid so far, on ${dayText(today)}₹4,000`);
    expect(paper()).not.toContain("undone");
    // The answer carries its branch: nothing else is asked for the head of the paper.
    expect(sent).toEqual([]);
  });

  it("leaves out what doesn't apply, and a payslip of corrections has no days", async () => {
    await show(<PayslipPrint slip={slip({ kind: "correction", from: null, to: null, rounding: "0.00", takenBack: "0.00", advanceLeft: "0.00", lines: [{ kind: "correction", forPayslipId: id(71), number: "MN/PS/0001", reason: "", amount: "400.00" }] })} />);
    for (const gone of ["Rounding", "Advance", "Present 25", "not marked", "Salary", "Total"]) expect(paper(), gone).not.toContain(gone);
    expect(paper()).toContain("Corrections");
  });

  it("mentions an open advance also when nothing is taken back", async () => {
    await show(<PayslipPrint slip={slip({ takenBack: "0.00" })} />);
    expect(paper()).toContain("Advance left after it₹3,000");
    expect(paper()).not.toContain("Advance taken back");
    expect(payslipText(slip({ takenBack: "0.00" }) as never, staffMe().shop)).toContain("Advance left after it: ₹3,000");
  });

  it("says plainly that an undone payslip was undone, with nothing about paying", async () => {
    await show(<PayslipPrint slip={slip({ paid: "0.00", undone: { at: "2026-12-27T10:00:00Z", reason: "Wrong days", by: "Asha" } })} />);
    expect(paper()).toContain("This payslip was undone on 27 Dec 2026: Wrong days");
    expect(paper()).not.toContain("Paid so far");
  });
});

describe("daily pay on paper", () => {
  it("has the rate of a day and no salary", async () => {
    const rate = { from: "2026-12-01", kind: "daily" as const, amount: "500.00", daysOff: "0", holidaysPaid: false };
    await show(<PayslipPrint slip={slip({ kind: "daily", from: "2026-12-20", to: "2026-12-26", rates: [rate, { ...rate, from: "2026-12-24", amount: "600.00" }] })} />);
    expect(paper()).toContain("Daily pay: ₹500 a day, ₹600 a day from 24 Dec 2026");
    expect(paper()).toContain("Pay for the days₹11,419.35");
    expect(paper()).not.toContain("Salary");
  });
});

describe("the WhatsApp text", () => {
  it("is short and has the same figures", () => {
    const text = payslipText(slip(), makeMe().shop);
    for (const part of [
      "Bakers", "Payslip MN/PS/0002", "Ravi Kumar", "December 2026", "Salary: ₹12,000", "Festival bonus: ₹1,000",
      "Rounding: −₹0.35", "Advance taken back: −₹2,000", "To pay: ₹10,019", `Paid so far, on ${dayText(today)}: ₹4,000`,
    ]) expect(text, part).toContain(part);
    expect(payslipText(slip({ undone: { at: "2026-12-27T10:00:00Z", reason: "x", by: null } }), makeMe().shop)).toMatch(/undone/i);
  });

  const viewing = async (me = makeMe()) =>
    show(
      <PayslipView id={id(70)} onClose={() => {}} onChanged={() => {}} />,
      { [`GET /pay/payslips/${id(70)}`]: json(200, { ...slip(), later: [], settled: [] }), [`GET /people/${id(50)}`]: json(200, { id: id(50), phone: "9876500000", due: "0.00", mayTouchPay: true }) },
      me,
    );

  it("goes to the person's phone", async () => {
    await viewing();
    expect(document.querySelector('a[href^="https://wa.me/919876500000?text="]')!.textContent).toBe("WhatsApp");
    expect(button(document.body, "Print")).toBeTruthy();
  });

  it("lets the contact be chosen where the person was not read", async () => {
    await viewing({ ...makeMe(), user: { ...makeMe().user, role: "Staff", permissions: ["salary.view"] } });
    expect(document.querySelector('a[href^="https://wa.me/?text="]')).not.toBeNull();
  });
});

const mine = (o: object = {}) => ({
  marks: { [`${month}-01`]: "present", [`${month}-02`]: "half", [`${month}-03`]: "off" },
  daysOff: { used: "1.5", paid: "4" },
  payslips: [{ id: id(70), number: "MN/PS/0002", kind: "monthly", from: "2026-12-01", to: "2026-12-31", madeAt: "2026-12-26T10:00:00Z", toPay: "10019.00", takenBack: "2000.00", undone: false }],
  payments: [
    { id: id(80), number: "MN/PY/0001", kind: "pay", paidOn: `${month}-05`, amount: "4000.00", toAdvance: "0.00", ways: ["cash"], undone: false },
    { id: id(81), number: "MN/PY/0002", kind: "advance", paidOn: `${month}-06`, amount: "5000.00", toAdvance: "0.00", ways: ["upi"], undone: true },
  ],
  stretches: [{ from: "2025-01-01", to: null }],
  due: "6019.00",
  advance: "3000.00",
  ...o,
});
const staffMe = () => makeMe({ role: "Staff", ownPay: true });

describe("My attendance and pay", () => {
  it("shows the month, what is open, and opens a payslip to print without sending or acting", async () => {
    await show(<MyPay />, { "GET /me/pay": json(200, mine()), [`GET /me/payslips/${id(70)}`]: json(200, slip()) }, staffMe());
    const body = () => document.body.textContent!;
    for (const part of ["Still to be paid to you₹6,019", "Advance to pay back₹3,000", "Present 1 · Half days 1 · Days off 1 · Holidays 0", "Paid days off: 1½ used of 4, 2½ left", "MN/PS/0002", "Payment", "₹4,000", "Advance given", "Undone"]) {
      expect(body(), part).toContain(part);
    }
    expect(body()).not.toContain("not confirmed yet");
    // The page also asks what they hold.
    expect(sent.map((s) => s.path).filter((p) => p !== "/me/assets")).toEqual([`/me/pay?month=${month}`]);
    await click([...document.querySelectorAll("button")].find((b) => b.textContent!.startsWith("MN/PS/0002"))!);
    expect(button(document.body, "Print")).toBeTruthy();
    expect(paper()).toContain("To pay₹10,019");
    expect(body()).not.toContain("WhatsApp");
    expect(body()).not.toContain("Undo payslip");
  });

  it("says what is earned for daily pay, and goes to earlier months but not later ones", async () => {
    await show(<MyPay />, { "GET /me/pay": json(200, mine({ daysOff: undefined, earnedSoFar: "1500.00", payslips: [], payments: [] })) }, staffMe());
    expect(document.body.textContent).toContain("Earned, not confirmed yet₹1,500");
    expect(document.body.textContent).toContain("No payslips in this month.");
    expect(button(document.body, "Later month").getAttribute("aria-disabled")).toBe("true");
    await click(button(document.body, "Earlier month"));
    expect(sent.at(-1)!.path).not.toContain(`month=${month}`);
  });

  it("goes back no further than the first month, and greys the days they were not on the staff", async () => {
    await show(<MyPay />, { "GET /me/pay": json(200, mine({ marks: {}, stretches: [{ from: `${month}-03`, to: null }] })) }, staffMe());
    const days = [...document.querySelectorAll('[aria-label="Calendar"] [role="listitem"]')].map((d) => d.textContent);
    expect(days.slice(0, 3)).toEqual(["1not on the staff", "2not on the staff", expect.not.stringContaining("not on the staff")]);
    expect(button(document.body, "Earlier month").getAttribute("aria-disabled")).toBe("true");
    await click(button(document.body, "Earlier month"));
    // The page also asks what they hold.
    expect(sent.map((s) => s.path).filter((p) => p !== "/me/assets")).toEqual([`/me/pay?month=${month}`]);
  });

  it("says so plainly when the shop switched it off meanwhile, and shows nothing old", async () => {
    let off = false;
    const refusal = "This shop doesn't show staff their own attendance and pay.";
    await show(<MyPay />, { "GET /me/pay": () => (off ? json(403, { error: { code: "FORBIDDEN", message: refusal } }) : json(200, mine())) }, staffMe());
    off = true;
    await click(button(document.body, "Earlier month"));
    expect(document.querySelector('[role="alert"]')!.textContent).toContain(refusal);
    expect(document.body.textContent).not.toContain("₹");
  });
});

describe("What I have", () => {
  const held = json(200, { assets: [{ no: 7, name: "Phone", since: "2026-12-01", condition: "good" }] });
  const section = () => document.querySelector('section[aria-label="What I have"]');

  it("stands beside one's own pay", async () => {
    await show(<MyPay />, { "GET /me/pay": json(200, mine()), "GET /me/assets": held }, staffMe());
    expect(section()!.textContent).toContain("A-0007 Phone");
    expect(section()!.textContent).toContain("Since 1 Dec 2026 · Good");
  });

  it("is shown also when the shop hides pay from its staff", async () => {
    const refusal = "This shop doesn't show staff their own attendance and pay.";
    await show(<MyPay />, { "GET /me/pay": json(403, { error: { code: "FORBIDDEN", message: refusal } }), "GET /me/assets": held }, staffMe());
    expect(document.body.textContent).toContain(refusal);
    expect(section()!.textContent).toContain("A-0007 Phone");
  });

  it("is left out with nothing held", async () => {
    await show(<MyPay />, { "GET /me/pay": json(200, mine()), "GET /me/assets": json(200, { assets: [] }) }, staffMe());
    expect(section()).toBeNull();
  });

  const hidden = () => makeMe({ role: "Staff", ownPay: false, linked: true });

  it("is the whole page where the shop hides pay, which is not asked for", async () => {
    await show(<><Topbar /><MyPay /></>, { "GET /me/assets": held }, hidden()); // the page's name is in the top
    expect(document.querySelector("h1")!.firstChild!.textContent).toBe("What I have"); // the branch stands beside it
    expect(section()!.textContent).toContain("A-0007 Phone");
    expect(sent.map((s) => s.path)).toEqual(["/me/assets"]);
    expect(document.body.textContent).not.toContain("attendance");
  });

  it("says so there when nothing is with them", async () => {
    await show(<MyPay />, { "GET /me/assets": json(200, { assets: [] }) }, hidden());
    expect(document.body.textContent).toContain("Nothing is with you at the moment.");
  });

  it("says there why it could not be read, and tries again", async () => {
    let asked = 0;
    await show(<MyPay />, { "GET /me/assets": () => (asked++ === 0 ? json(500, { error: { code: "INTERNAL", message: "It broke." } }) : json(200, { assets: [{ no: 7, name: "Phone", since: "2026-12-01", condition: "good" }] })) }, hidden());
    expect(document.body.textContent).toContain("It broke.");
    expect(document.body.textContent).not.toContain("Nothing is with you");
    await click([...document.querySelectorAll("button")].find((b) => /again|retry/i.test(b.textContent!))!);
    expect(section()!.textContent).toContain("A-0007 Phone");
  });
});
