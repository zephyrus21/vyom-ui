import { describe, expect, it } from "vitest";
import { ApiError } from "@/lib/api.ts";
import { amountProblem, chooseText, fractionProblem, isLossNow, lostAnswer, measureOf, savedMessage, variantLabel, variantOptionLabel } from "@/lib/stock-form.ts";

describe("fractionProblem", () => {
  it("refuses decimals for a unit that takes whole numbers, in words that say how to enter it", () => {
    expect(fractionProblem("2.5", { unit: "pair", wholeUnit: true, pieces: null })).toBe("Enter a whole number, such as 2. “pair” can't be split.");
  });

  it("refuses decimals in packs, and says how to count loose pieces", () => {
    expect(fractionProblem("2.5", { unit: "box", wholeUnit: true, pieces: "pcs" })).toBe("Enter a whole number, such as 2. To count loose pcs, choose pcs above.");
  });

  it("allows decimals for a unit that takes them, and whole numbers always", () => {
    expect(fractionProblem("2.5", { unit: "m", wholeUnit: false, pieces: null })).toBeNull();
    expect(fractionProblem("2", { unit: "pair", wholeUnit: true, pieces: null })).toBeNull();
  });

  it("leaves unreadable text to the shared schema, which gives its own message", () => {
    expect(fractionProblem("two", { unit: "pair", wholeUnit: true, pieces: null })).toBeNull();
  });
});

describe("measureOf", () => {
  const product = { unitId: "u-box", unitName: "box", pieceUnitId: "u-pcs", pieceUnitName: "pcs", packSize: "100" };
  const units = [
    { id: "u-box", name: "box", allowsDecimals: false },
    { id: "u-pcs", name: "pcs", allowsDecimals: true },
  ];

  it("counts the pieces in the piece unit, with its own decimals", () => {
    expect(measureOf(product, "pieces", units)).toEqual({ name: "pcs", wholeUnit: false, pack: false });
    expect(measureOf(product, "packs", units)).toEqual({ name: "box", wholeUnit: true, pack: true });
  });
});

describe("chooseText", () => {
  it("keeps the option names as they are spelled, joined with and", () => {
    expect(chooseText(["RAM", "Colour"])).toBe("Choose RAM and Colour.");
    expect(chooseText(["Size"])).toBe("Choose Size.");
  });
});

describe("isLossNow", () => {
  it("starts from the reason until the person chooses by hand", () => {
    expect(isLossNow(null, true)).toBe(true);
    expect(isLossNow(null, false)).toBe(false);
  });

  it("keeps the person's own choice when the reason changes", () => {
    expect(isLossNow(false, true)).toBe(false);
    expect(isLossNow(true, false)).toBe(true);
  });
});

describe("lostAnswer", () => {
  it("counts a network error, a 500 and a 502 as a lost answer", () => {
    expect(lostAnswer(new ApiError("INTERNAL", 0, "x"))).toBe(true);
    expect(lostAnswer(new ApiError("INTERNAL", 500, "x"))).toBe(true);
    expect(lostAnswer(new ApiError("INTERNAL", 502, "x"))).toBe(true);
  });

  it("does not count a refusal or a busy answer, which says nothing was saved", () => {
    expect(lostAnswer(new ApiError("BUSY", 503, "x"))).toBe(false);
    expect(lostAnswer(new ApiError("NOT_ENOUGH_STOCK", 409, "x"))).toBe(false);
    expect(lostAnswer(new Error("x"))).toBe(false);
  });
});

describe("variantOptionLabel", () => {
  it("shows the option values with the stock of that variant", () => {
    expect(variantOptionLabel({ optionValues: ["6", "Black"], stock: { packs: "4", loose: "0" } }, "pair", null)).toBe("6 / Black (4 pair)");
  });
});

describe("variantLabel and savedMessage", () => {
  it("joins option values with a slash", () => {
    expect(variantLabel(["6", "Black"])).toBe("6 / Black");
    expect(variantLabel([])).toBe("");
  });

  it("says what was added or taken out, and the new amount", () => {
    const shoe = { name: "Running shoe", unitName: "pair", pieceUnitName: null };
    expect(savedMessage("in", { qty: "2", inPieces: false }, shoe, ["6", "Black"], { packs: "14", loose: "0" })).toBe("Added 2 pair of Running shoe, 6 / Black. Now 14 pair in stock.");
    const screw = { name: "Wood screw", unitName: "box", pieceUnitName: "pcs" };
    expect(savedMessage("out", { qty: "5", inPieces: true }, screw, [], { packs: "2", loose: "35" })).toBe("Took out 5 pcs of Wood screw. Now 2 box + 35 pcs in stock.");
  });
});

describe("amountProblem", () => {
  const whole = { unit: "pair", wholeUnit: true, pieces: null };
  it("takes eight or more digits before the point for a barcode, before anything else", () => {
    expect(amountProblem("12345678.5", whole)).toBe("That looks like a barcode. Enter the quantity again.");
    expect(amountProblem("00000000", whole)).toBe("That looks like a barcode. Enter the quantity again.");
    expect(amountProblem("9999999", whole)).toBeNull();
  });
  it("gives the usual message for text and for nothing", () => {
    expect(amountProblem("two", whole)).toBe("Enter a quantity above zero, such as 2 or 2.5.");
    expect(amountProblem("", whole)).toBe("Enter a quantity above zero, such as 2 or 2.5.");
    expect(amountProblem("2.5", whole)).toBe("Enter a whole number, such as 2. “pair” can't be split.");
  });
});
