// @vitest-environment jsdom
import { act, type ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { apiError, button, field, json, typeInto } from "@/test/dom.tsx";
import { B1, down, id, makeMe, pick, renderStock, settle, server } from "@/test/stock.tsx";
import type { Reply } from "@/test/products.tsx";
import { todayIn } from "@/shared/stock-rules.ts";
import type { PermissionKey } from "@/shared/permissions.ts";
import { PersonView } from "../people/PersonView.tsx";
import { PayMonth } from "./PayMonth.tsx";
import { PayslipForm } from "./PayslipForm.tsx";
import { PayslipView } from "./PayslipView.tsx";
import { StaffPayForm } from "./StaffPayForm.tsx";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }), usePathname: () => "/staff", useSearchParams: () => new URLSearchParams() }));

const today = todayIn("Asia/Kolkata");
const month = today.slice(0, 7);
const RAVI = id(50);
const SLIP = id(70);
const NOV = id(71);
const PAY = id(80);

const facts = (o: object = {}) => ({ days: 31, present: 25, half: 1, off: 5, holiday: 0, unmarked: 3, paidOff: "4", beyond: "1.5", salary: "12000.00", deduction: "580.65", earned: "11419.35", ...o });
const correction = (o: object = {}) => ({
  payslipId: NOV, number: "MN/PS/0001", from: "2026-11-01", to: "2026-11-30", why: [{ day: "2026-11-30", was: "present", now: "off" }], amount: "-400.00", ...o,
});
const next = (o: { period?: object | null; facts?: object | null; corrections?: ReturnType<typeof correction>[]; due?: string; advance?: string } = {}) => {
  const period = o.period === undefined ? { kind: "monthly", month: "2026-12", from: "2026-12-01", to: "2026-12-31", early: false } : (o.period as { from: string; to: string } | null);
  const earned = o.facts === undefined ? facts() : (o.facts as { earned: string } | null);
  const corrections = o.corrections ?? [correction()];
  return {
    period, facts: earned, corrections, due: o.due ?? "0.00", advance: o.advance ?? "5000.00",
    seen: { from: (period as { from: string } | null)?.from ?? null, to: (period as { to: string } | null)?.to ?? null, earned: earned?.earned ?? "0.00", corrections: corrections.map((c) => ({ payslipId: c.payslipId, amount: c.amount })) },
  };
};
const slip = (o: object = {}) => ({
  id: SLIP, number: "MN/PS/0002", kind: "monthly", personId: RAVI, name: "Ravi Kumar", branchName: "Main", branch: { name: "Main", address: "", phone: "" }, from: "2026-12-01", to: "2026-12-31",
  madeAt: "2026-12-26T10:00:00Z", madeBy: "Asha", facts: facts(), rates: [], marks: {},
  lines: [{ kind: "correction", forPayslipId: NOV, number: "MN/PS/0001", reason: "", amount: "-400.00" }, { kind: "extra", forPayslipId: null, number: null, reason: "Festival bonus", amount: "1000.00" }],
  corrections: [correction({ amount: undefined })], rounding: "-0.35", total: "12019.00", takenBack: "2000.00", toPay: "10019.00", paid: "0.00", advanceLeft: "3000.00",
  undone: null, later: [], settled: [], ...o,
});
const person = (o: object = {}) => ({
  id: RAVI, name: "Ravi Kumar", phone: "", branchId: B1, branchName: "Main", login: null, firstDay: "2026-11-01", lastDay: null, mayTouchPay: true,
  due: "10019.00", advance: "3000.00", note: "", version: 1, stretches: [], ...o,
});
const payment = (o: object = {}) => ({
  id: PAY, number: "MN/PY/0001", kind: "pay", personId: RAVI, personName: "Ravi Kumar", branchId: B1, branchName: "Main", paidOn: today, amount: "500.00", toAdvance: "0.00", note: "",
  actorName: "Asha", at: `${today}T10:00:00Z`, parts: [{ way: "cash", accountId: null, accountName: null, amount: "500.00" }], undone: null, ...o,
});
const monthRow = (o: object = {}) => ({
  id: RAVI, name: "Ravi Kumar", kind: "monthly", earned: "11419.35", takenBack: "0.00", paid: "0.00", due: "0.00", advance: "5000.00", difference: "-400.00", differences: 1, left: false, unmarked: 3,
  mayTouchPay: true, payslips: [], next: { kind: "monthly", month }, ...o,
});
const monthOf = (...people: ReturnType<typeof monthRow>[]) => ({
  people, totals: { earned: "11419.35", takenBack: "1.00", paid: "2.00", due: "3.00", advance: "5000.00", difference: "-400.00" },
});
const here = { today, lastCountAt: null, accounts: [], upiAccountId: null, cardAccountId: null };

let view: ReturnType<typeof renderStock> | null = null;
let sent: ReturnType<typeof server>["sent"] = [];
const owner = () => makeMe();
const staff = (...permissions: PermissionKey[]) => ({ ...owner(), user: { ...owner().user, role: "Staff" as const, permissions } });

async function show(ui: ReactNode, routes: Record<string, Reply> = {}, me = owner()) {
  const api = server({
    "GET /pay": json(200, monthOf(monthRow())),
    [`GET /pay/people/${RAVI}/next`]: json(200, next()),
    [`POST /pay/people/${RAVI}/payslips`]: json(201, slip()),
    [`GET /pay/payslips/${SLIP}`]: json(200, slip()),
    [`GET /people/${RAVI}`]: json(200, person()),
    "GET /cashbook/here": json(200, here),
    [`GET /attendance/person/${RAVI}`]: json(200, { month, person: null }),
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
const requests = (method: string, path: string) => sent.filter((s) => s.method === method && s.path.split("?")[0] === path);
const confirmed = () => requests("POST", `/pay/people/${RAVI}/payslips`);
const form = <PayslipForm personId={RAVI} name="Ravi Kumar" onClose={() => {}} onSaved={() => {}} />;
const BACK = "Take back from advance of ₹5,000";

afterEach(() => {
  view?.unmount();
  view = null;
  vi.unstubAllGlobals();
});

describe("the pay month", () => {
  it("shows the totals, each person's figures and what needs a look", async () => {
    await show(<PayMonth />);
    expect(requests("GET", "/pay")[0]!.path).toBe(`/pay?month=${month}`);
    const totals = document.querySelector('[aria-label="Totals"]')!.textContent!;
    expect(totals).toContain("Still to pay₹3");
    expect(totals).toContain("Taken back₹1");
    for (const words of ["3 days not marked", "Correction −₹400", "Not confirmed yet", "₹11,419.35"]) expect(body()).toContain(words);
    await press("Earlier month");
    expect(requests("GET", "/pay")).toHaveLength(2);
  });

  it("says so when corrections add up to zero and opens the form, and says what is open for someone who left", async () => {
    await show(<PayMonth />, { "GET /pay": json(200, monthOf(monthRow({ difference: "0.00", differences: 2, left: true, unmarked: 0, next: null }))) });
    for (const words of ["Corrections that add up to ₹0", "Left", "Advance ₹5,000 to get back"]) expect(body()).toContain(words);
    await click(document.querySelector<HTMLButtonElement>('[aria-label="People"] li button')!);
    expect(requests("GET", `/pay/people/${RAVI}/next`)).toHaveLength(1);
  });

  it("gives one's own row no buttons and says why, and asks nothing without salary.view", async () => {
    await show(<PayMonth />, { "GET /pay": json(200, monthOf(monthRow({ mayTouchPay: false }))) }, staff("salary.view", "salary.edit", "salary.pay"));
    const row = document.querySelector('[aria-label="People"] li')!;
    expect(row.textContent).toContain("Ravi Kumar");
    expect(row.textContent).toContain("only the Owner");
    expect(row.querySelectorAll("button")).toHaveLength(0);
    view!.unmount();
    await show(<PayMonth />, {}, staff("attendance.view"));
    expect(sent).toEqual([]);
  });

  it("pays a daily worker for today in two taps", async () => {
    const period = { kind: "daily", from: today, to: today, lastTo: today };
    await show(<PayMonth />, {
      "GET /pay": json(200, monthOf(monthRow({ kind: "daily", difference: "0.00", differences: 0, unmarked: 0, next: { kind: "daily", from: today, lastTo: today } }))),
      [`GET /pay/people/${RAVI}/next`]: json(200, next({ period, facts: facts({ present: 1, earned: "500.00", salary: "500.00" }), corrections: [], advance: "0.00" })),
    });
    expect(body()).toContain("Earned so far");
    await click(document.querySelector<HTMLButtonElement>('[aria-label="People"] li button')!);
    await press("Confirm and pay", dialog());
    expect(confirmed()[0]!.body).toMatchObject({ to: today, takeBack: "0.00", lines: [], pay: { amount: "500.00", date: today, parts: [{ way: "cash", amount: "500.00" }] } });
    expect(confirmed()[0]!.headers["x-branch-id"]).toBe(B1);
  });
});

describe("the payslip form", () => {
  it("counts Ravi Kumar's month as the design shows it, and confirms and pays it", async () => {
    await show(form);
    expect(dialog().querySelector("h2")!.textContent).toBe("Ravi Kumar · December 2026");
    for (const words of ["3 days not marked: paid", "1½ days off beyond 4", "−₹580.65", "30 Nov: Present → Day off", "−₹400"]) expect(body()).toContain(words);
    expect(field(dialog(), BACK).value).toBe("5000.00");
    await press("Add extra");
    type("Extra: reason", "Festival bonus");
    type("Extra: amount", "1000");
    type(BACK, "2000");
    for (const words of ["Rounding−₹0.35", "To pay₹10,019", "₹3,000 stays"]) expect(body()).toContain(words);
    expect(field(dialog(), "Pay now").value).toBe("10019.00");
    await press("Confirm and pay", dialog());
    expect(confirmed()[0]!.body).toMatchObject({
      seen: next().seen,
      takeBack: "2000.00",
      lines: [{ kind: "extra", reason: "Festival bonus", amount: "1000.00" }, { kind: "correction", forPayslipId: NOV, amount: "-400.00" }],
      pay: { amount: "10019.00" },
    });
  });

  it("takes a correction in part or later, and keeps the prefilled amount within the total", async () => {
    await show(form, { [`GET /pay/people/${RAVI}/next`]: json(200, next({ advance: "20000.00" })) });
    const back = "Take back from advance of ₹20,000";
    expect(field(dialog(), back).value).toBe("11019.00");
    pick(field(dialog(), "Correction for November 2026") as unknown as HTMLSelectElement, "part");
    type("Part to take in", "100");
    expect(field(dialog(), back).value).toBe("11319.00");
    type(back, "11400");
    expect(body()).toContain("At most ₹11,319 can be taken back on this payslip.");
    expect(field(dialog(), back).value).toBe("11400");
    type(back, "0");
    await press("Confirm", dialog());
    expect(confirmed()[0]!.body).toMatchObject({ lines: [{ kind: "correction", forPayslipId: NOV, amount: "-100.00" }], takeBack: "0.00" });
    expect(confirmed()[0]!.body!.pay).toBeUndefined();
  });

  it("says which payslip the changed days are against, also when no day differs", async () => {
    await show(form, { [`GET /pay/people/${RAVI}/next`]: json(200, next({ corrections: [correction(), correction({ payslipId: id(72), number: "MN/PS/0003", from: "2026-10-01", to: "2026-10-31", why: [], amount: "400.00" })] })) });
    expect(body()).toContain("Changed since payslip MN/PS/0001: 30 Nov: Present → Day off");
    expect(body()).toContain("No mark differs from payslip MN/PS/0003");
  });

  it("offers only Confirm without salary.pay", async () => {
    await show(form, {}, staff("salary.view", "salary.edit"));
    expect(has("Confirm and pay")).toBe(false);
    expect(has("Confirm")).toBe(true);
    expect(requests("GET", "/cashbook/here")).toEqual([]);
  });

  it("asks about a month not over, keeps the answer, and shows new figures without losing what was typed", async () => {
    let answers = 0;
    await show(form, {
      [`POST /pay/people/${RAVI}/payslips`]: () => {
        answers++;
        if (answers === 1) return apiError(409, "MONTH_NOT_OVER", "This month is not over yet. The days left count as not marked, so as paid.");
        if (answers === 2) return json(409, { error: { code: "PAY_CHANGED", message: "The figures changed while you were looking at them. Check them and confirm again.", details: { next: next({ facts: facts({ salary: "13000.00", earned: "12419.35" }) }) } } });
        return json(201, slip());
      },
    });
    await press("Add extra");
    type("Extra: reason", "Festival bonus");
    type("Extra: amount", "1000");
    await press("Confirm and pay", dialog());
    expect(body()).toContain("This month is not over yet");
    await press("Confirm and pay anyway", dialog());
    expect(confirmed()[1]!.body!.early).toBe(true);
    expect(body()).toContain("The figures changed while you were looking at them.");
    expect(body()).toContain("₹13,000");
    expect(field(dialog(), "Extra: reason").value).toBe("Festival bonus");
    await press("Confirm and pay anyway", dialog());
    expect(confirmed()[2]!.body).toMatchObject({ early: true, seen: { earned: "12419.35" } });
  });

  it("sends the same request again after a lost connection", async () => {
    let tries = 0;
    const onSaved = vi.fn();
    await show(<PayslipForm personId={RAVI} name="Ravi Kumar" onClose={() => {}} onSaved={onSaved} />, {
      [`POST /pay/people/${RAVI}/payslips`]: () => (++tries === 1 ? down() : json(201, slip())),
    });
    await press("Confirm and pay", dialog());
    await press("Try again", dialog());
    expect(confirmed()[1]!.body).toEqual(confirmed()[0]!.body);
    expect(onSaved).toHaveBeenCalledTimes(1);
  });

  it("offers no Confirm while a difference against someone who left is only left for later", async () => {
    await show(form, { [`GET /pay/people/${RAVI}/next`]: json(200, next({ period: null, facts: null, advance: "0.00" })) });
    expect(has("Turn into advance")).toBe(true);
    expect(has("Confirm")).toBe(false);
    expect(has("Confirm and pay")).toBe(false);
    expect(has("Add extra")).toBe(false);
  });

  it("turns a difference of someone who left into an advance and keeps what was typed", async () => {
    let turned = false;
    const other = correction({ payslipId: id(73), from: "2026-10-01", to: "2026-10-31", why: [], amount: "200.00" });
    await show(form, {
      [`GET /pay/people/${RAVI}/next`]: () => json(200, next({ period: null, facts: null, corrections: turned ? [other] : [correction(), other], advance: turned ? "400.00" : "0.00" })),
      [`POST /pay/payslips/${NOV}/difference`]: () => ((turned = true), json(201, { settledId: id(90) })),
    });
    await press("Add extra");
    type("Extra: reason", "Last bonus");
    await press("Turn into advance");
    await press("Turn into advance", dialog());
    expect(requests("POST", `/pay/payslips/${NOV}/difference`)[0]!.body).toMatchObject({ as: "advance", amount: "-400.00", reason: "" });
    expect(body()).not.toContain("30 Nov: Present → Day off");
    expect(body()).toContain("turned into an advance");
    expect(field(dialog(), "Extra: reason").value).toBe("Last bonus");
    expect(field(dialog(), "Take back from advance of ₹400")).toBeTruthy();
  });
});

describe("a payslip", () => {
  it("shows the confirmed figures, undoes with a reason and shows a refusal as it is", async () => {
    await show(<PayslipView id={SLIP} onClose={() => {}} onChanged={() => {}} />, {
      [`GET /pay/payslips/${SLIP}`]: json(200, slip({ paid: "19.00", later: [{ payslipId: id(72), number: "MN/PS/0003", amount: "-50.00" }] })),
      [`POST /pay/payslips/${SLIP}/undo`]: apiError(400, "VALIDATION", "More was paid to Ravi Kumar than would be due without this payslip. Undo a payment first."),
    });
    for (const words of ["Festival bonus", "₹12,019", "₹10,019", "Paid so far₹19", "₹3,000", "MN/PS/0003", "3 days not marked: paid"]) expect(body()).toContain(words);
    await press("Undo payslip");
    type("Reason", "Wrong bonus");
    await press("Undo payslip", dialog());
    expect(requests("POST", `/pay/payslips/${SLIP}/undo`)[0]!.body).toMatchObject({ reason: "Wrong bonus" });
    expect(body()).toContain("Undo a payment first.");
  });

  it("undoes what was let go, and offers nothing on one's own", async () => {
    const settled = [{ id: id(90), kind: "let_go", amount: "-400.00", reason: "Small", by: "Asha", at: `${today}T10:00:00Z`, undone: false }];
    await show(<PayslipView id={SLIP} onClose={() => {}} onChanged={() => {}} />, {
      [`GET /pay/payslips/${SLIP}`]: json(200, slip({ settled })),
      [`POST /pay/settled/${id(90)}/undo`]: json(200, slip()),
    });
    await press("Undo");
    type("Reason", "Mistake");
    await press("Undo", dialog());
    expect(requests("POST", `/pay/settled/${id(90)}/undo`)[0]!.body).toMatchObject({ reason: "Mistake" });
    view!.unmount();
    await show(<PayslipView id={SLIP} onClose={() => {}} onChanged={() => {}} />, { [`GET /people/${RAVI}`]: json(200, person({ mayTouchPay: false })) }, staff("salary.view", "salary.edit", "salary.pay"));
    expect(has("Undo payslip")).toBe(false);
    expect(has("Pay")).toBe(false);
  });
});

describe("paying", () => {
  it("is filled with what is due and keeps both yeses", async () => {
    let answers = 0;
    const onDone = vi.fn();
    const onClose = vi.fn();
    await show(<StaffPayForm person={person() as never} kind="pay" onClose={onClose} onDone={onDone} />, {
      [`POST /pay/people/${RAVI}/payments`]: () => {
        answers++;
        if (answers === 1) return apiError(409, "MORE_THAN_DUE", "Only 10019.00 is due, so 981.00 would be an advance. Pay anyway?");
        if (answers === 2) return apiError(409, "BIG_ADVANCE", "That makes their advances more than one month's pay. Give it anyway?");
        return json(201, { ...payment(), belowZero: false });
      },
    });
    expect(field(dialog(), "Amount").value).toBe("10019.00");
    type("Amount", "11000");
    await press("Pay", dialog());
    await press("Pay anyway", dialog());
    await press("Pay anyway", dialog());
    expect(requests("POST", `/pay/people/${RAVI}/payments`)[2]!.body).toMatchObject({ kind: "pay", amount: "11000.00", anyway: true, bigAdvance: true });
    expect(onDone).toHaveBeenCalled();
    expect(onClose).toHaveBeenCalled();
  });
});

describe("on a person", () => {
  const view = () => <PersonView id={RAVI} onClose={() => {}} onChanged={() => {}} onDeleted={() => {}} />;
  const row = { id: PAY, number: "MN/PY/0001", kind: "advance", paidOn: today, amount: "500.00", toAdvance: "0.00", ways: ["cash"], note: "", undone: false };
  const gone = { id: id(91), amount: "100.00", onDate: today, note: "Left", undone: false };
  const routes = {
    [`GET /people/${RAVI}`]: json(200, person({ payslips: [], payments: [row], advancesLetGo: [gone] })),
    [`GET /pay/payments/${PAY}`]: json(200, payment({ kind: "advance" })),
  };

  it("undoes an advance, asking about the cash when a count covered it", async () => {
    let tries = 0;
    await show(view(), {
      ...routes,
      [`POST /pay/payments/${PAY}/undo`]: () =>
        ++tries === 1 ? json(409, { error: { code: "CASH_QUESTION", message: "Answer the question about the cash.", details: { lastCountAt: null } } }) : json(200, { ...payment(), belowZero: false }),
    });
    await click([...document.querySelectorAll("button")].find((b) => b.textContent!.startsWith("Advance given"))!);
    await press("Undo advance", dialog());
    type("Reason", "Twice");
    await press("Undo advance", dialog());
    await click([...dialog().querySelectorAll("label")].find((l) => l.textContent === "Yes")!);
    await press("Undo advance", dialog());
    expect(requests("POST", `/pay/payments/${PAY}/undo`)[1]!.body).toMatchObject({ reason: "Twice", cashBack: "now" });
  });

  it("lets an advance go and undoes that", async () => {
    await show(view(), { ...routes, [`POST /pay/people/${RAVI}/let-go`]: json(201, { id: id(92) }), [`POST /pay/entries/${id(91)}/undo`]: new Response(null, { status: 204 }) });
    await press("Let advance go");
    expect(field(dialog(), "Amount").value).toBe("3000.00");
    type("Reason", "Will not come back");
    await press("Let it go", dialog());
    expect(requests("POST", `/pay/people/${RAVI}/let-go`)[0]!.body).toMatchObject({ amount: "3000.00", reason: "Will not come back" });
    await press("Undo");
    type("Reason", "Came back");
    await press("Undo", dialog());
    expect(requests("POST", `/pay/entries/${id(91)}/undo`)[0]!.body).toMatchObject({ reason: "Came back" });
  });
});

describe("after the review", () => {
  const lostClose = async () => {
    const say = () => click([...dialog().querySelectorAll("button")].filter((b) => b.textContent === "Close").at(-1)!);
    await say();
    await say();
  };

  it("counts a payment dialog closed after a lost answer as maybe saved", async () => {
    const onDone = vi.fn();
    await show(<StaffPayForm person={person() as never} kind="advance" onClose={() => {}} onDone={onDone} />, { [`POST /pay/people/${RAVI}/payments`]: () => down() });
    type("Amount", "100");
    await press("Give advance", dialog());
    await lostClose();
    expect(onDone).toHaveBeenCalled();
  });

  it("loads the month again when the payslip form is closed after a lost answer", async () => {
    await show(<PayMonth />, { [`POST /pay/people/${RAVI}/payslips`]: () => down() });
    await click(document.querySelector<HTMLButtonElement>('[aria-label="People"] li button')!);
    await press("Confirm and pay", dialog());
    await lostClose();
    expect(requests("GET", "/pay")).toHaveLength(2);
  });

  it("loads again when an undo is closed after a lost answer", async () => {
    const onChanged = vi.fn();
    await show(<PayslipView id={SLIP} onClose={() => {}} onChanged={onChanged} />, { [`POST /pay/payslips/${SLIP}/undo`]: () => down() });
    await press("Undo payslip");
    type("Reason", "Twice");
    await press("Undo payslip", dialog());
    await lostClose();
    expect(onChanged).toHaveBeenCalled();
  });

  it("does not doubt the first try when the repeat gets a question", async () => {
    let tries = 0;
    await show(<StaffPayForm person={person() as never} kind="pay" onClose={() => {}} onDone={() => {}} />, {
      [`POST /pay/people/${RAVI}/payments`]: () => (++tries === 1 ? down() : apiError(409, "MORE_THAN_DUE", "Only 1.00 is due.")),
    });
    await press("Pay", dialog());
    await press("Try again", dialog());
    expect(has("Pay anyway")).toBe(true);
    expect(body()).not.toContain("Your first try may have been saved");
  });

  it("forgets 'Only the corrections now' when the correction in their favour is gone", async () => {
    let gone = false;
    const plus = correction({ payslipId: id(73), from: "2026-10-01", to: "2026-10-31", why: [], amount: "200.00" });
    await show(form, {
      [`GET /pay/people/${RAVI}/next`]: () => json(200, next({ corrections: gone ? [correction()] : [correction(), plus] })),
      [`POST /pay/payslips/${id(73)}/difference`]: () => ((gone = true), json(201, { settledId: id(90) })),
    });
    await click(dialog().querySelector<HTMLInputElement>('input[type="checkbox"]')!);
    await click([...dialog().querySelectorAll("button")].filter((b) => b.textContent === "Let it go")[1]!);
    type("Reason", "Small");
    await press("Let it go", dialog());
    expect(body()).toContain("Salary");
  });

  it("keeps a typed take-back in view when the advance is paid back elsewhere", async () => {
    let paidBack = false;
    await show(form, {
      [`GET /pay/people/${RAVI}/next`]: () => json(200, next({ advance: paidBack ? "0.00" : "5000.00" })),
      [`POST /pay/people/${RAVI}/payslips`]: () => ((paidBack = true), apiError(400, "VALIDATION", "Less advance is open now.")),
    });
    type(BACK, "2000");
    await press("Confirm and pay", dialog());
    expect(field(dialog(), "Take back from advance of ₹0").value).toBe("2000");
    expect(body()).toContain("At most ₹0 can be taken back on this payslip.");
  });

  it("drops the chosen last day after a refusal or new figures that don't have it", async () => {
    const period = { kind: "daily", from: "2026-12-20", to: "2026-12-26", lastTo: "2026-12-26" };
    const daily = json(200, next({ period, corrections: [], advance: "0.00" }));
    for (const refusal of [apiError(400, "VALIDATION", "No."), json(409, { error: { code: "PAY_CHANGED", message: "Changed.", details: { next: next({ period, corrections: [] }) } } })]) {
      await show(form, { [`GET /pay/people/${RAVI}/next`]: (_, url) => (url.searchParams.has("to") ? json(200, next({ period: { ...period, to: url.searchParams.get("to") }, corrections: [] })) : daily.clone()), [`POST /pay/people/${RAVI}/payslips`]: refusal });
      await act(async () => typeInto(document.querySelector<HTMLInputElement>("#slip-to")!, "2026-12-24"));
      await settle();
      await press("Confirm and pay", dialog());
      expect(document.querySelector<HTMLInputElement>("#slip-to")!.value).toBe("2026-12-26");
      expect(sent.filter((s) => s.path.includes("/next")).at(-1)!.path).not.toContain("to=");
      view!.unmount();
    }
  });

  it("asks again about an advance when a deduction is added after the yes", async () => {
    await show(form, { [`POST /pay/people/${RAVI}/payslips`]: apiError(409, "MORE_THAN_DUE", "More than is due.") });
    type("Pay now", "20000");
    await press("Confirm and pay", dialog());
    expect(has("Confirm and pay anyway")).toBe(true);
    await press("Add deduction");
    type("Deduction: reason", "Broken cup");
    type("Deduction: amount", "100");
    expect(has("Confirm and pay anyway")).toBe(false);
  });

  it("words a daily worker's days without calling unpaid holidays paid", async () => {
    const period = { kind: "daily", from: "2026-12-20", to: "2026-12-26", lastTo: "2026-12-26" };
    await show(form, { [`GET /pay/people/${RAVI}/next`]: json(200, next({ period, facts: facts({ present: 5, half: 0, holiday: 2 }), corrections: [] })) });
    expect(body()).toContain("Days: 5 present, 0 half days, 2 holidays");
    expect(body()).not.toContain("Pay for 5 days");
  });

  it("offers the undo of a payment from a branch one does not have to the Owner only", async () => {
    const routes = { [`GET /people/${RAVI}`]: json(200, person({ payments: [{ ...payment(), ways: ["cash"], undone: false }] })), [`GET /pay/payments/${PAY}`]: json(200, payment({ branchId: id(99), branchName: "Annex" })) };
    const view_ = <PersonView id={RAVI} onClose={() => {}} onChanged={() => {}} onDeleted={() => {}} />;
    const openPayment = () => click([...document.querySelectorAll("button")].find((b) => b.textContent!.startsWith("Payment"))!);
    await show(view_, routes, staff("salary.view", "salary.pay"));
    await openPayment();
    expect(has("Undo payment")).toBe(false);
    expect(body()).toContain("This is from Annex.");
    view!.unmount();
    await show(view_, routes);
    await openPayment();
    expect(has("Undo payment")).toBe(true);
  });

  it("shows branch and phone where two people have the same name", async () => {
    await show(<PayMonth />, {
      "GET /pay": json(200, monthOf(
        monthRow({ branchName: "Main", phone: "9876500000" } as object),
        monthRow({ id: id(51), branchName: "Annex", phone: "" } as object),
        monthRow({ id: id(52), name: "Sunita", branchName: "Depot", phone: "9000000000" } as object),
      )),
    });
    const rows = [...document.querySelectorAll('[aria-label="People"] li')].map((l) => l.textContent!);
    expect(rows[0]).toContain("Main · 9876500000");
    expect(rows[1]).toContain("Annex");
    expect(rows[2]).not.toContain("Depot");
  });
});
