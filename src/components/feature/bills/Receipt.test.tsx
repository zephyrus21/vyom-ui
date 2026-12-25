// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { SessionProvider } from "@/components/system/SessionProvider.tsx";
import type { BillDetail } from "@/shared/billing-schemas.ts";
import { codeBars } from "@/lib/bill-code.ts";
import { makeBill, type BillSpec } from "@/test/bill-detail.ts";
import { makeMe, mount } from "@/test/dom.tsx";
import type { ReactNode } from "react";
import { A4Invoice } from "./A4Invoice.tsx";
import { PaymentReceipt, Receipt } from "./Receipt.tsx";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

const mounted: ReturnType<typeof mount>[] = [];
afterEach(() => mounted.splice(0).forEach((m) => m.unmount()));
const render = (ui: ReactNode) => {
  const m = mount(<SessionProvider me={makeMe()}>{ui}</SessionProvider>);
  mounted.push(m);
  return m.container;
};
// A spec, or a bill already made.
const made = (spec: BillSpec | BillDetail) => ("number" in spec && "tagline" in spec ? (spec as BillDetail) : makeBill(spec as BillSpec));
const layouts = [
  ["80", (spec: BillSpec | BillDetail) => <Receipt bill={made(spec)} width={80} />],
  ["58", (spec: BillSpec | BillDetail) => <Receipt bill={made(spec)} width={58} />],
  ["A4", (spec: BillSpec | BillDetail) => <A4Invoice bill={made(spec)} />],
] as const;

// '−₹1,23,456.50' -> -12345650
const paise = (text: string) => Math.round(Number(text.replace(/[^0-9.]/g, "")) * 100) * (text.includes("−") ? -1 : 1);
const rows = (box: Element, block: string) =>
  [...box.querySelectorAll(`[data-block="${block}"] > [data-row]`)].map((r) => [r.getAttribute("data-row")!, paise(r.lastElementChild!.textContent!)] as const);

const lines = [
  { price: "999.99", qty: "3", rate: "18", discount: { kind: "percent" as const, value: "7" } },
  { price: "45.55", qty: "2", rate: "5", hsn: "7318" },
  { price: "120.10", qty: "1", rate: "12" },
];
const bill = { kind: "amount" as const, value: "33.33" };
const cases: [string, BillSpec][] = [
  ["normal", { lines, billDiscount: bill, short: "1.00" }],
  ["supply", { kind: "supply", lines, billDiscount: bill, short: "1.00" }],
  ["gst, prices include tax", { kind: "gst", pricesIncludeGst: true, lines, billDiscount: bill, short: "1.00" }],
  ["gst, tax added", { kind: "gst", lines, billDiscount: bill, short: "1.00" }],
  ["interstate", { kind: "gst", interstate: true, lines, billDiscount: bill, short: "1.00" }],
  ["gst, tax added, no discount", { kind: "gst", lines: [{ price: "99.99", rate: "18" }] }],
  ["nothing but a total", { lines: [{ price: "100" }] }],
];

describe.each(layouts)("figures on %s", (_, ui) => {
  it.each(cases)("add up: %s", (_name, spec) => {
    const box = render(ui(spec));
    const stored = makeBill(spec);
    const totals = rows(box, "totals");
    const [last, total] = totals.at(-1)!;
    expect(last).toBe("Total");
    expect(total).toBe(paise(stored.total));
    const before = totals.slice(0, -1);
    if (before.length > 0) {
      // Top line, then everything added to it. "Taxable value" after a discount is a line drawn under what is above.
      let running = before[0]![1];
      for (const [label, value] of before.slice(1)) {
        if (label === "Taxable value") expect(value).toBe(running);
        else running += value;
      }
      expect(running).toBe(total);
    }
    // The items add up to the top line of the sum.
    const items = [...box.querySelectorAll("[data-amount]")].reduce((s, e) => s + paise(e.textContent!), 0);
    expect(items).toBe(before.length > 0 ? before[0]![1] : total);
    // What was paid and let go is the total.
    expect(rows(box, "paid").reduce((s, [, v]) => s + v, 0)).toBe(total);
    // Where prices carry the tax, the tax is shown apart and is part of the figures above.
    if (spec.kind === "gst") {
      const s = box.querySelector("[data-block=hsn]")!;
      expect(s.textContent).toContain("6403");
      expect(paise(stored.taxable) + paise(stored.cgst) + paise(stored.sgst) + paise(stored.igst) + Math.round(Number(stored.roundOff) * 100)).toBe(total);
    }
  });
});

describe.each(layouts)("words on %s", (_, ui) => {
  it("prints stored figures as they are, without working them out again", () => {
    const spec: BillSpec = { subtotal: "111.00", discount: "7.00", roundOff: "-0.25", total: "4321.00" };
    const text = render(ui(spec)).textContent!;
    for (const part of ["₹111", "−₹7", "−₹0.25", "₹4,321"]) expect(text).toContain(part);
  });

  it("is a plain Bill without a GST word for a shop without a GSTIN", () => {
    const text = render(ui({})).textContent!;
    expect(text).toContain("Bill");
    expect(text).not.toMatch(/GST|HSN|[Tt]ax|supply/);
  });

  it("is a Tax invoice with both GSTINs, place of supply, HSN, rate and IGST", () => {
    const box = render(ui({ kind: "gst", interstate: true, placeOfSupply: "27", customer: { id: null, name: "Meena", phone: "", gstin: "27ABCDE1234F1Z5", address: "2 Hill Road" }, lines }));
    const text = box.textContent!;
    for (const part of ["Tax invoice", "29ABCDE1234F1Z5", "27ABCDE1234F1Z5", "Place of supply", "27", "7318", "18%", "IGST", "2 Hill Road"]) expect(text).toContain(part);
    expect(text).not.toMatch(/CGST|SGST/);
    const hsn = box.querySelector("[data-block=hsn]")!.textContent!;
    for (const part of ["6403", "7318"]) expect(hsn).toContain(part);
  });

  it("is a Bill of supply with the composition sentence and no tax", () => {
    const text = render(ui({ kind: "supply", lines })).textContent!;
    expect(text).toContain("Bill of supply");
    expect(text).toContain("Composition taxable person, not eligible to collect tax on supplies");
    expect(text).not.toMatch(/CGST|SGST|IGST|HSN|Tax invoice|Taxable/);
  });

  it("shows udhaar added and the balance after", () => {
    const text = render(ui({ lines: [{ price: "500" }], payments: [{ method: "upi", amount: "200.00" }, { method: "udhaar", amount: "300.00" }], udhaar: "300.00", balanceAfter: "750.00" })).textContent!;
    for (const part of ["Udhaar added", "₹300", "Balance owed", "₹750"]) expect(text).toContain(part);
  });

  it("says the shop holds the money when the balance is below zero", () => {
    const text = render(ui({ balanceAfter: "-200.00" })).textContent!;
    expect(text).toContain("The shop holds ₹200 for you");
  });

  it("says nothing of a zero balance without udhaar", () => {
    expect(render(ui({ balanceAfter: "0.00" })).textContent).not.toMatch(/alance|holds/);
  });

  it("marks Cancelled and gives no balance then", () => {
    const text = render(ui({ balanceAfter: "300.00", cancelled: { at: "2026-12-25T05:00:00.000Z", byName: "Ravi", reason: "oops", returnedMethod: null, returnedAmount: "0.00", noCash: false } })).textContent!;
    expect(text).toContain("CANCELLED");
    expect(text).not.toMatch(/Balance|oops/);
  });

  it("has the footer and the shop's time, in black on white", () => {
    const box = render(ui({ footer: "No exchange without the bill" }));
    expect(box.textContent).toContain("No exchange without the bill");
    expect(box.textContent).toContain("3:00 pm");
    expect(box.innerHTML).not.toMatch(/text-(ink|primary|danger)|bg-(panel|surface|primary)/);
  });
});

describe("marks and A4", () => {
  it("marks a Duplicate only when asked", () => {
    expect(render(<Receipt bill={makeBill()} width={80} duplicate />).textContent).toContain("Duplicate");
    expect(render(<A4Invoice bill={makeBill()} duplicate />).textContent).toContain("Duplicate");
    expect(render(<Receipt bill={makeBill()} width={80} />).textContent).not.toContain("Duplicate");
  });

  it("prints the address and the stored HSN on a bill of supply, on both slips and A4", () => {
    const bill = makeBill({ kind: "supply", customer: { id: null, name: "Meena", phone: "", gstin: "27ABCDE1234F1Z5", address: "2 Hill Road" } });
    bill.lines[0]!.hsn = "3401";
    for (const ui of [<Receipt key="80" bill={bill} width={80} />, <Receipt key="58" bill={bill} width={58} />, <A4Invoice key="a4" bill={bill} />]) {
      const text = render(ui).textContent!;
      for (const part of ["2 Hill Road", "HSN", "3401"]) expect(text).toContain(part);
    }
  });

  it("has no Payment heading on a bill with nothing to pay", () => {
    const box = render(<A4Invoice bill={makeBill({ billDiscount: { kind: "percent", value: "100" }, payments: [] })} />);
    expect(box.textContent).toContain("₹0");
    expect(box.querySelector("[data-block=paid]")).toBeNull();
  });

  it("has the amount in words, and the number in the header that repeats on each page", () => {
    const box = render(<A4Invoice bill={makeBill({ kind: "gst", lines: [{ price: "1000", rate: "18" }] })} />);
    expect(box.textContent).toContain("One Thousand One Hundred Eighty Rupees Only");
    expect(box.querySelector("thead")!.textContent).toContain("MN/N2627/0001");
  });
});

describe.each(layouts)("what came back on %s", (_, ui) => {
  const spec: BillSpec = { lines: [{ price: "100", qty: "3" }, { price: "50" }], returns: [
    { id: "1", number: "MN/NC2627/0001", date: "2026-12-26", value: "100.00" },
    { id: "2", number: "MN/NC2627/0002", date: "2026-12-27", value: "100.00" },
  ] };
  const came = () => {
    const bill = makeBill(spec);
    bill.lines[0]!.returned = "2";
    return bill;
  };

  it("says how much of a line came back, and names the returns", () => {
    const text = render(ui(came())).textContent!;
    for (const part of ["2 of 3 pc returned", "MN/NC2627/0001", "26 Dec 2026", "MN/NC2627/0002", "27 Dec 2026"]) expect(text).toContain(part);
    expect(text).not.toContain("0 of 1");
  });

  it("says nothing of returns on a bill without any", () => {
    expect(render(ui(makeBill())).textContent).not.toMatch(/[Rr]eturn|xchange/);
  });

  it("names the return an exchange's new bill is for, and Exchange as a way of payment", () => {
    const text = render(ui(makeBill({ exchangeOf: { returnId: "1", number: "MN/NC2627/0001" }, payments: [{ method: "exchange", amount: "100.00" }] }))).textContent!;
    expect(text).toContain("Exchange for return MN/NC2627/0001");
    expect(text).toContain("Exchange₹100");
  });
});

describe("the bill's barcode", () => {
  const bill = makeBill({ number: "MN/N2627/0042" });
  it.each([
    ["80 mm", <Receipt key="80" bill={bill} width={80} />, 0.375],
    ["58 mm", <Receipt key="58" bill={bill} width={58} />, 0.25],
    ["A4", <A4Invoice key="a4" bill={bill} />, 0.33],
  ] as const)("is drawn on %s in whole modules, with the number under it", (_, ui, module) => {
    const svg = render(ui).querySelector("svg[data-barcode]") as SVGElement;
    const bars = codeBars("MN/N26270042");
    expect(svg.querySelector("path")!.getAttribute("d")).toBe(bars.path);
    // The path is scaled itself: a viewBox would stretch it to the box, which the browser rounds to whole pixels.
    expect(svg.getAttribute("viewBox")).toBeNull();
    const [, across] = /^scale\(([\d.]+) [\d.]+\)$/.exec(svg.querySelector("path")!.getAttribute("transform")!)!;
    expect((Number(across) * 25.4) / 96).toBeCloseTo(module, 9);
    expect(parseFloat(svg.style.width)).toBeCloseTo(bars.width * module, 6);
    expect(svg.style.width.endsWith("mm")).toBe(true);
    expect(svg.getAttribute("shape-rendering")).toBe("crispEdges");
    expect(svg.nextElementSibling!.textContent).toBe("MN/N2627/0042");
  });

  it("is not on a payment receipt", () => {
    const entry = { id: "1", receiptNo: "MN/R2627/0001", date: "2026-12-24", at: "2026-12-24T09:30:00.000Z", amount: "5.00", method: "cash" as const,
      balanceAfter: "0.00", staffName: "Asha", customer: { name: "", phone: "" }, shop: { name: "S", tagline: "", currency: "₹", receiptFooter: "" }, branch: { name: "Main", code: "MN", address: "", phone: "", gstin: "" } };
    expect(render(<PaymentReceipt entry={entry} />).querySelector("svg[data-barcode]")).toBeNull();
  });
});

describe("PaymentReceipt", () => {
  const entry = {
    id: "1", receiptNo: "MN/R2627/0001", date: "2026-12-24", at: "2026-12-24T09:30:00.000Z", amount: "500.00", method: "cash" as const,
    balanceAfter: "0.00", staffName: "Asha", customer: { name: "Meena", phone: "9876543210" },
    shop: { name: "Sharma Stores", tagline: "", currency: "₹", receiptFooter: "Thank you" }, branch: { name: "Main", code: "MN", address: "1 MG Road", phone: "", gstin: "29ABCDE1234F1Z5" },
  };
  it("shows number, date, amount, way and balance, with no GST word", () => {
    const text = render(<PaymentReceipt entry={entry} />).textContent!;
    for (const part of ["Payment receipt", "MN/R2627/0001", "24 Dec 2026", "₹500", "Cash", "Balance still owed", "₹0", "Meena"]) expect(text).toContain(part);
    expect(text).not.toMatch(/GST|Copy|CANCELLED/);
  });
  it("marks Copy and Cancelled", () => {
    const text = render(<PaymentReceipt entry={entry} copy cancelled />).textContent!;
    expect(text).toContain("Copy");
    expect(text).toContain("CANCELLED");
    expect(text).not.toContain("Balance");
  });
});
