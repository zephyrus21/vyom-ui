import { describe, expect, it } from "vitest";
import { returnLine, returnState } from "@/test/returns.ts";
import { chosenOf, readQty, stepQty, worthOf } from "./return-form.ts";

const socks = returnLine(2, { sold: "3", back: "1", total: "300.00" });

describe("quantities", () => {
  it("reads what is typed, and says what is wrong with it", () => {
    expect(readQty(socks, "")).toEqual({ qty: 0n, problem: null });
    expect(readQty(socks, "2")).toEqual({ qty: 2000n, problem: null });
    expect(readQty(socks, "3").problem).toBe("Only 2 pc can still come back.");
    expect(readQty(socks, "1.5").problem).toBe("Enter a whole number of pc.");
    expect(readQty({ ...socks, whole: false }, "1.5")).toEqual({ qty: 1500n, problem: null });
    expect(readQty(socks, "two").problem).toBe("Enter a number such as 2.");
  });

  it("steps by one between nothing and what is left", () => {
    expect(stepQty(socks, "", 1)).toBe("1");
    expect(stepQty(socks, "2", 1)).toBe("2");
    expect(stepQty(socks, "0", -1)).toBe("0");
    expect(stepQty({ ...socks, whole: false }, "1.5", 1)).toBe("2");
  });
});

describe("what comes back", () => {
  it("leaves out lines with nothing, and starts passed dates on not sellable", () => {
    const state = returnState({ lines: [returnLine(1), returnLine(2, { passedDate: "2026-01-31" }), returnLine(3)] });
    const { lines, problems } = chosenOf(state, { 1: { qty: "1" }, 2: { qty: "1" }, 3: { qty: "0" } });
    expect(lines.map((l) => [l.lineNo, l.sellable])).toEqual([[1, true], [2, false]]);
    expect(problems).toEqual({});
    expect(chosenOf(state, { 2: { qty: "1", sellable: true } }).lines[0]!.sellable).toBe(true);
    expect(chosenOf(state, { 1: { qty: "9" } })).toMatchObject({ lines: [], problems: { 1: "Only 1 pc can still come back." } });
  });

  it("is worth what returnFigures says and goes where settle says", () => {
    const state = returnState({ standing: { open: "100.00", accountPaid: "0.00", counterPaid: "700.00", otherOpen: "0.00" } });
    const w = worthOf(state, chosenOf(state, { 2: { qty: "3" } }).lines);
    expect(w).toMatchObject({ value: 30000n, cut: 0n, lowered: 10000n, give: 20000n, lost: 0n, covered: 0n });
  });

  it("counts what was let go and what came back before", () => {
    // Two items of 50, 5 let go: the second to come back is worth 45.
    const state = returnState({
      lines: [returnLine(1, { total: "50.00", back: "1" }), returnLine(2, { total: "50.00" })],
      total: "100.00",
      short: "5.00",
      goodsBack: "50.00",
      valueBack: "50.00",
      standing: { open: "0.00", accountPaid: "0.00", counterPaid: "45.00", otherOpen: "0.00" },
    });
    expect(worthOf(state, chosenOf(state, { 2: { qty: "1" } }).lines)).toMatchObject({ value: 4500n, cut: 500n, give: 4500n });
  });
});
