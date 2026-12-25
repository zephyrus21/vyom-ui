import { describe, expect, it } from "vitest";
import { makeBill } from "@/test/bill-detail.ts";
import { makeReturn } from "@/test/return-detail.ts";
import { billText, keptText, paymentText, reminderText, returnBalance, returnText, wentRows, whatsAppUrl } from "./receipt-text.ts";

const TZ = "Asia/Kolkata";

describe("billText", () => {
  it("has the bill in plain words with the receipt's figures", () => {
    const bill = makeBill({ lines: [{ name: "Hinge", price: "45", qty: "4" }], cashReceived: "200.00", change: "20.00" });
    const text = billText(bill, TZ);
    for (const part of ["Sharma Stores", "Bill\nNo. MN/N2627/0001", "24 Dec 2026", "3:00 pm", "Hinge", "4 pc × ₹45", "Total: ₹180", "Cash: ₹180", "Cash given: ₹200", "Change: ₹20", "Thank you"]) {
      expect(text).toContain(part);
    }
    expect(text).not.toMatch(/GST|HSN|[Tt]ax/);
  });

  it("titles a tax invoice with its tax, and a bill of supply with the sentence and no tax", () => {
    const gst = billText(makeBill({ kind: "gst", lines: [{ price: "1000", rate: "18" }] }), TZ);
    expect(gst).toContain("Tax invoice");
    expect(gst).toContain("GSTIN: 29ABCDE1234F1Z5");
    expect(gst).toContain("CGST: ₹90");
    expect(gst).toContain("HSN 6403");
    const supply = billText(makeBill({ kind: "supply" }), TZ);
    expect(supply).toContain("Bill of supply");
    expect(supply).toContain("Composition taxable person, not eligible to collect tax on supplies");
    expect(supply).not.toMatch(/CGST|SGST|IGST|HSN/);
  });

  it("puts a registered customer's address and the HSN on a bill of supply, and no GST words on a plain bill", () => {
    const customer = { id: null, name: "Meena", phone: "", gstin: "27ABCDE1234F1Z5", address: "2 Hill Road" };
    const bill = makeBill({ kind: "supply", customer });
    bill.lines[0]!.hsn = "3401";
    const supply = billText(bill, TZ);
    expect(supply).toContain("Address: 2 Hill Road");
    expect(supply).toContain("HSN 3401");
    expect(supply).not.toMatch(/CGST|SGST|IGST|GST \d/);
    expect(billText(makeBill({ customer }), TZ)).not.toMatch(/GST|HSN|Hill Road/);
  });

  it("prints no money given back for a cancel entered wrong", () => {
    const text = billText(makeBill({ cancelled: { at: "2026-12-25T05:00:00.000Z", byName: "Ravi", reason: "x", returnedMethod: "cash", returnedAmount: "100.00", noCash: true } }), TZ);
    expect(text).toContain("Entered wrong: no cash was given back.");
    expect(text).not.toContain("Given back (");
  });

  it("says cancelled and duplicate", () => {
    const bill = makeBill({ cancelled: { at: "2026-12-25T05:00:00.000Z", byName: "Ravi", reason: "wrong item", returnedMethod: "cash", returnedAmount: "100.00", noCash: false } });
    const text = billText(bill, TZ, true);
    expect(text).toContain("CANCELLED\nCancelled on 25 Dec 2026");
    expect(text).toContain("Duplicate");
    expect(text).toContain("Given back (Cash): ₹100");
    expect(text).not.toContain("wrong item");
  });

  it("keeps names with WhatsApp's marks, & and # readable and unformatted", () => {
    const name = "*Bold* _it_ & #1 ~x~";
    const text = billText(makeBill({ lines: [{ name, price: "10" }] }), TZ);
    expect(text).not.toContain("*Bold*");
    expect(text).not.toContain("_it_");
    expect(text).not.toContain("~x~");
    expect(text.replaceAll("\u200B", "")).toContain(name);
    expect(decodeURIComponent(whatsAppUrl("9876543210", text).split("text=")[1]!)).toBe(text);
  });

  it("leaves a single mark alone", () => {
    expect(billText(makeBill({ lines: [{ name: "Size 4*6 frame", price: "10" }] }), TZ)).toContain("Size 4*6 frame");
  });
});

describe("billText after returns", () => {
  it("says how much of a line came back and names the returns", () => {
    const bill = makeBill({ lines: [{ price: "100", qty: "3" }], returns: [{ id: "1", number: "MN/NC2627/0001", date: "2026-12-26", value: "200.00" }] });
    bill.lines[0]!.returned = "2";
    const text = billText(bill, TZ);
    expect(text).toContain("2 of 3 pc returned");
    expect(text).toContain("Return MN/NC2627/0001, 26 Dec 2026");
    expect(billText(makeBill(), TZ)).not.toMatch(/returned|Return /);
  });

  it("names the return an exchange is for", () => {
    const text = billText(makeBill({ exchangeOf: { returnId: "1", number: "MN/NC2627/0001" }, payments: [{ method: "exchange", amount: "100.00" }] }), TZ);
    expect(text).toContain("Exchange for return MN/NC2627/0001");
    expect(text).toContain("Exchange: ₹100");
  });
});

describe("whatsAppUrl", () => {
  it("puts 91 before a 10-digit number and works without one", () => {
    expect(whatsAppUrl("98765 43210", "a & b #1")).toBe("https://wa.me/919876543210?text=a%20%26%20b%20%231");
    expect(whatsAppUrl("", "hi")).toBe("https://wa.me/?text=hi");
    expect(whatsAppUrl("12345", "hi")).toBe("https://wa.me/?text=hi");
  });
});

describe("reminderText", () => {
  it("names the shop and the amount, and nothing else of the customer", () => {
    const text = reminderText({ name: "Meena", phone: "9876543210", balance: "123456.50" } as { balance: string }, { name: "Sharma Stores", currency: "₹" });
    expect(text).toContain("Sharma Stores");
    expect(text).toContain("₹1,23,456.50");
    expect(text).not.toMatch(/Meena|9876543210/);
  });
});

describe("paymentText", () => {
  const entry = {
    id: "1", receiptNo: "MN/R2627/0001", date: "2026-12-24", at: "2026-12-24T09:30:00.000Z", amount: "500.00", method: "upi" as const,
    balanceAfter: "250.00", staffName: "Asha", customer: { name: "Meena", phone: "9876543210" },
    shop: { name: "Sharma Stores", tagline: "", currency: "₹", receiptFooter: "" }, branch: { name: "Main", code: "MN", address: "", phone: "", gstin: "" },
  };
  it("says the number, amount, way and balance", () => {
    const text = paymentText(entry, TZ);
    for (const part of ["MN/R2627/0001", "24 Dec 2026", "Received: ₹500", "UPI", "Balance still owed: ₹250"]) expect(text).toContain(part);
  });
  it("marks a copy and a cancelled one, and then gives no balance", () => {
    const text = paymentText(entry, TZ, { copy: true, cancelled: true });
    expect(text).toContain("Copy");
    expect(text).toContain("CANCELLED");
    expect(text).not.toContain("Balance");
  });
});

describe("a long bill on WhatsApp", () => {
  const lines = Array.from({ length: 200 }, (_, i) => ({ name: `Stainless steel wood screw number ${i + 1}`, price: "12.50", rate: "18", hsn: "7318" }));

  it("keeps the head, the totals and the first items, and counts the rest", () => {
    const text = billText(makeBill({ kind: "gst", lines, cashReceived: "3000.00", change: "500.00" }), TZ);
    expect(whatsAppUrl("9876543210", text).length).toBeLessThanOrEqual(4000);
    for (const part of ["Sharma Stores", "No. MN/N2627/0001", "number 1\n", "Total: ₹2,950", "CGST: ", "Cash: ", "Thank you"]) expect(text).toContain(part);
    const shown = text.match(/wood screw number/g)!.length;
    expect(shown).toBeGreaterThan(10);
    expect(text).toContain(`and ${200 - shown} more items`);
  });

  it("leaves a short bill whole", () => {
    expect(billText(makeBill({ lines: [{ price: "10" }] }), TZ)).not.toContain("more item");
  });

  it("names the states", () => {
    expect(billText(makeBill({ kind: "gst", interstate: true, placeOfSupply: "27" }), TZ)).toContain("Place of supply: 27 Maharashtra");
  });
});

describe("credit kept by someone who is not the bill's customer", () => {
  const note = makeReturn({ kept: "100.00", given: "0.00", givenMethod: null, balanceAfter: "-100.00", keptBy: { name: "Meena *K*", phone: "9876543210" }, customer: { id: null, name: "Walk In", phone: "", gstin: "", address: "" } });

  it("says who holds it, and leaves the buyer as the customer", () => {
    expect(wentRows(note)).toContainEqual({ label: "Kept as credit for Meena *K* (9876543210)", value: "₹100" });
    expect(returnBalance(note)).toBe("The shop holds ₹100 for Meena *K* (9876543210)");
    const text = returnText(note, "Asia/Kolkata");
    expect(text).toContain("Kept as credit for Meena \u200B*\u200BK\u200B*\u200B (9876543210): ₹100");
    expect(text).toContain(`Customer: ${note.customer!.name}`);
  });

  it("is said with what to hand over", () => {
    expect(keptText(note)).toBe("₹100 is kept as credit on the account of Meena *K* (9876543210).");
    expect(keptText({ ...note, keptBy: { name: "", phone: "9876543210" } })).toBe("₹100 is kept as credit on the account of 9876543210.");
    expect(keptText({ ...note, keptBy: null })).toBe("₹100 is kept as credit on the customer's account.");
  });
});
