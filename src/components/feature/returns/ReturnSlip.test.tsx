// @vitest-environment jsdom
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SessionProvider } from "@/components/system/SessionProvider.tsx";
import { returnText } from "@/lib/receipt-text.ts";
import { makeReturn, type ReturnSpec } from "@/test/return-detail.ts";
import { makeMe, mount } from "@/test/dom.tsx";
import { ReturnSlip } from "./ReturnSlip.tsx";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

const mounted: ReturnType<typeof mount>[] = [];
afterEach(() => mounted.splice(0).forEach((m) => m.unmount()));
const render = (ui: ReactNode) => {
  const m = mount(<SessionProvider me={makeMe()}>{ui}</SessionProvider>);
  mounted.push(m);
  return m.container;
};

const paise = (text: string) => Math.round(Number(text.replace(/[^0-9.]/g, "")) * 100) * (text.includes("−") ? -1 : 1);
const rows = (box: Element, block: string) =>
  [...box.querySelectorAll(`[data-block="${block}"] [data-row]`)].map((r) => [r.getAttribute("data-row")!, paise(r.lastElementChild!.textContent!)] as const);

const lines = [
  { qty: "2", price: "500.00", gstRate: "18.00", hsn: "6403", taxable: "900.00", cgst: "81.00", sgst: "81.00" },
  { qty: "1", price: "100.00", gstRate: "5.00", hsn: "7318", taxable: "100.00", cgst: "2.50", sgst: "2.50" },
];
const customer = { id: null, name: "Meena", phone: "9876543210", gstin: "27ABCDE1234F1Z5", address: "2 Hill Road" };

// Each layout as what a person reads: the three papers and the WhatsApp text.
const layouts = [
  ["80", (spec: ReturnSpec) => render(<ReturnSlip note={makeReturn(spec)} paper={80} />).textContent!],
  ["58", (spec: ReturnSpec) => render(<ReturnSlip note={makeReturn(spec)} paper={58} />).textContent!],
  ["A4", (spec: ReturnSpec) => render(<ReturnSlip note={makeReturn(spec)} paper="a4" />).textContent!],
  ["WhatsApp", (spec: ReturnSpec) => returnText(makeReturn(spec), "Asia/Kolkata")],
] as const;

describe.each(layouts)("a return on %s", (_, text) => {
  it("is a Credit note for a GST invoice, with the invoice, both GSTINs, place of supply, HSN, rate and the tax split", () => {
    const t = text({ kind: "gst", customer, lines });
    for (const part of ["Credit note", "MN/C2627/0001", "26 Dec 2026", "MN/2627/0042", "20 Dec 2026", "29ABCDE1234F1Z5", "27ABCDE1234F1Z5", "Place of supply", "29 Karnataka", "6403", "18%", "7318", "5%", "CGST", "SGST", "1,000", "83.50", "Sharma Stores", "Ravi", "Meena", "Item 1", "Thank you"]) {
      expect(t).toContain(part);
    }
    expect(t).not.toContain("IGST");
  });

  it("names IGST alone across states", () => {
    const t = text({ kind: "gst", interstate: true, placeOfSupply: "27", lines: [{ taxable: "100.00", igst: "18.00", gstRate: "18.00" }] });
    expect(t).toContain("IGST");
    expect(t).not.toMatch(/CGST|SGST/);
  });

  it("is a Credit note without tax for a bill of supply", () => {
    const t = text({ kind: "supply", customer });
    for (const part of ["Credit note", "Against bill of supply MN/2627/0042", "20 Dec 2026", "29ABCDE1234F1Z5", "Composition taxable person"]) expect(t).toContain(part);
    expect(t).not.toMatch(/CGST|SGST|IGST|HSN|Taxable|Place of supply|GST \d/);
  });

  it("is a Return without a GST word for a normal bill", () => {
    const t = text({ customer });
    for (const part of ["Return", "MN/NC2627/0001", "MN/N2627/0042", "20 Dec 2026"]) expect(t).toContain(part);
    expect(t).not.toMatch(/Credit note|GST|HSN|[Tt]ax|supply|Hill Road/);
  });

  it("says where the value went, and only the parts that are not zero", () => {
    const t = text({
      lines: [{ taxable: "1000.00" }], given: "100.00", givenMethod: "upi", lowered: "200.00", exchanged: "300.00", kept: "150.00", covered: "50.00", lost: "200.00",
      exchangeBill: { id: "1", number: "MN/N2627/0050" },
    });
    for (const part of ["Taken off what you owed on this bill", "Used for the exchange", "Given back (UPI)", "Kept as credit for you", "Taken off what you owed on other bills", "Not given back: written off or let go", "MN/N2627/0050"]) expect(t).toContain(part);
    const cash = text({ lines: [{ taxable: "1000.00" }] });
    expect(cash).toContain("Given back (Cash)");
    expect(cash).not.toMatch(/Taken off|exchange|credit|written off|owed|holds/);
  });

  it("shows the customer's balance after it, when there is something to say", () => {
    expect(text({ balanceAfter: "-200.00" })).toContain("The shop holds ₹200 for you");
    expect(text({ balanceAfter: "350.00" })).toContain("Balance owed after this return: ₹350");
    expect(text({ balanceAfter: "0.00", lowered: "100.00", given: "0.00", givenMethod: null })).toContain("Balance owed after this return: ₹0");
    expect(text({ balanceAfter: "0.00" })).not.toMatch(/owed after|holds/);
  });

  it.each([
    ["all of it came off udhaar", { lowered: "100.00", given: "0.00", givenMethod: null }],
    ["some of it was used", { exchanged: "60.00", given: "40.00" }],
    ["credit was kept", { kept: "100.00", given: "0.00", givenMethod: null }],
  ])("leaves the balance of an exchange to the new bill, and names that bill: %s", (_, spec) => {
    const t = text({ ...spec, balanceAfter: "0.00", exchangeBill: { id: "1", number: "MN/N2627/0050" } });
    expect(t).not.toMatch(/owed after|holds/);
    expect(t).toContain("MN/N2627/0050");
  });

  it("shows a price only where quantity times price is the line's worth", () => {
    expect(text({ lines: [{ qty: "2", price: "500.00", taxable: "1000.00" }] })).toMatch(/price ₹500|2 pc\D*500/);
    // A paisa more or less on part of a line is no discount.
    for (const worth of ["412.51", "412.49"]) {
      const t = text({ lines: [{ price: "412.50", taxable: worth }] });
      expect(t).not.toMatch(/412\.50|after discount/);
      expect(t).toContain(worth);
    }
    const cut = text({ lines: [{ qty: "3", price: "33.33", taxable: "89.99" }] });
    expect(cut).toContain("after discount");
    expect(cut).not.toContain("33.33");
    expect(cut).toContain("89.99");
  });

  it("keeps what is only for staff off the customer's paper", () => {
    expect(text({ kind: "gst", reason: "customer was rude", outsideRules: true, lateForGst: true })).not.toMatch(/rude|too old|outside/);
  });
});

describe.each([80, 58, "a4"] as const)("the figures on %s", (paper) => {
  const cases: [string, ReturnSpec][] = [
    ["tax added", { kind: "gst", lines, roundOff: "0.00" }],
    ["prices with tax", { kind: "gst", pricesIncludeGst: true, lines }],
    ["rounded", { lines: [{ taxable: "33.33" }, { taxable: "66.33" }], roundOff: "0.34" }],
    ["part let go", { lines: [{ taxable: "50.00" }], value: "45.00" }],
    ["rounded and let go", { lines: [{ taxable: "49.60" }], roundOff: "0.40", value: "45.00" }],
    ["tax added and let go", { kind: "gst", lines, value: "1150.00" }],
  ];
  it.each(cases)("add up: %s", (_, spec) => {
    const box = render(<ReturnSlip note={makeReturn(spec)} paper={paper} />);
    const note = makeReturn(spec);
    const totals = rows(box, "totals");
    const [last, total] = totals.at(-1)!;
    expect(last).toBe("Total");
    expect(total).toBe(paise(note.value));
    const before = totals.slice(0, -1);
    if (before.length > 0) expect(before.reduce((s, [label, v]) => (label === "Taxable value" && s !== 0 ? s : s + v), 0)).toBe(total);
    const items = [...box.querySelectorAll("[data-amount]")].reduce((s, e) => s + paise(e.textContent!), 0);
    expect(items).toBe(before.length > 0 ? before[0]![1] : total);
    expect(rows(box, "went").reduce((s, [, v]) => s + v, 0)).toBe(total);
  });
});

describe("a long return", () => {
  const long = { kind: "gst" as const, lines: Array.from({ length: 60 }, (_, i) => ({ name: `N${i + 1}${"x".repeat(116)}`, taxable: "10.00", cgst: "0.90", sgst: "0.90", gstRate: "18.00" })) };
  it.each([80, 58, "a4"] as const)("has all 60 lines on %s", (paper) => {
    expect(render(<ReturnSlip note={makeReturn(long)} paper={paper} />).querySelectorAll("[data-amount]")).toHaveLength(60);
  });
  it("fits a WhatsApp link, keeping the head, the totals and where it went", () => {
    const t = returnText(makeReturn(long), "Asia/Kolkata");
    expect(encodeURIComponent(t).length).toBeLessThanOrEqual(3950);
    for (const part of ["Credit note", "MN/2627/0042", "Total: ₹708", "Given back (Cash): ₹708"]) expect(t).toContain(part);
    expect(t).toMatch(/and \d+ more items/);
  });
});

describe("a row of the totals on a narrow roll", () => {
  it("keeps the amount on the label's line: the label wraps, the amount does not drop", () => {
    const box = render(<ReturnSlip note={makeReturn({ given: "0.00", givenMethod: null, exchanged: "100.00", exchangeBill: { id: "1", number: "MN/N2627/0050" } })} paper={58} />);
    const row = [...box.querySelectorAll("[data-row]")].find((r) => r.textContent!.startsWith("Used for the exchange"))!;
    expect(row.className).not.toContain("flex-wrap");
  });
});
