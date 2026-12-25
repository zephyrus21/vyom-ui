import { describe, expect, it } from "vitest";
import { bp } from "@/test/billing.ts";
import { chooseMatch, typedQty } from "./typed.ts";

describe("typedQty", () => {
  it.each([
    ["2 tape", { qty: "2", words: "tape" }],
    ["1.5 wire", { qty: "1.5", words: "wire" }],
    ["02  wood screw", { qty: "2", words: "wood screw" }],
    ["2 7up", { qty: "2", words: "7up" }],
  ])("reads %s", (text, read) => expect(typedQty(text)).toEqual(read));

  it.each(["tape", "2", "2tape", "0 tape", "0.0 tape", "8901030 tape", "1.2345 tape", "2. tape", "8 901030 865237", "10 20"])("reads no quantity in %s", (text) => expect(typedQty(text)).toBeNull());
});

describe("chooseMatch", () => {
  const star = bp(1, { name: "5 Star bar" });
  const inch = bp(2, { name: "Tape 2 inch" });
  const teflon = bp(3, { name: "Teflon tape" });

  it("gives 1 of the product whose name holds what was typed: the number belongs to the name", () => {
    expect(chooseMatch("5 star", [star], [teflon])).toEqual({ qty: "1", product: star });
  });

  it("reads runs of spaces in the text and the name as one", () => {
    expect(chooseMatch("5  star", [star], [teflon])).toEqual({ qty: "1", product: star });
  });

  it.each([
    ["10 mm bolt", "Bolt 10 mm"],
    ["12 mm screw", "Screw 12mm"],
  ])("reads the number in %s as the size where %s has it", (text, name) => {
    const sized = bp(4, { name });
    expect(chooseMatch(text, [teflon, sized], [teflon])).toEqual({ qty: "1", product: sized });
  });

  it("does not find the number inside a longer one", () => {
    const roll = bp(4, { name: "12 tape roll" });
    expect(chooseMatch("2 tape", [roll], [teflon, roll])).toEqual({ qty: "2", product: teflon });
  });

  it("else gives the quantity of the first product the words find", () => {
    expect(chooseMatch("2 tape", [inch], [teflon, inch])).toEqual({ qty: "2", product: teflon });
  });

  it("else gives 1 of the first product the whole text finds", () => {
    expect(chooseMatch("screw wood", [inch, teflon], [])).toEqual({ qty: "1", product: inch });
    expect(chooseMatch("2 zzz", [inch], [])).toEqual({ qty: "1", product: inch });
    expect(chooseMatch("2 zzz", [], [])).toBeNull();
  });
});
