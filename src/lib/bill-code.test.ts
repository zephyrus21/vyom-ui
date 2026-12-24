import { describe, expect, it } from "vitest";
import { billCode, codeBars, isBillCode } from "./bill-code.ts";

// The bar and space widths the drawn path stands for, quiet zones cut off.
function widths({ width, path }: { width: number; path: string }) {
  const bars = [...path.matchAll(/M(\d+) 0h(\d+)v1h-\d+z/g)].map((m) => [Number(m[1]), Number(m[2])]);
  expect(bars[0]![0]).toBe(10);
  const [x, w] = bars.at(-1)!;
  expect(width - x! - w!).toBe(10);
  return bars.map(([at, size], i) => `${i === 0 ? "" : at! - (bars[i - 1]![0]! + bars[i - 1]![1]!)}${size}`).join("");
}
// Symbols of the Code 128 table (ISO/IEC 15417), copied per test, so the check does not lean on the code's own table.
const STOP = "2331112";

describe("billCode", () => {
  it("leaves out the slash before the serial, so the digits pair up", () => {
    expect(billCode("MN/N2627/0042")).toBe("MN/N26270042");
    expect(billCode("AB/2627/0007")).toBe("AB/26270007");
  });
});

describe("codeBars", () => {
  it("draws MN/N26270042: B for the letters, C for the digits, checksum 40", () => {
    // Start B, M N / N, Code C, 26 27 00 42, check 40 = (104+45+92+45+184+495+156+189+0+378) % 103, stop.
    const symbols = ["211214", "113123", "113321", "113222", "113321", "113141", "321221", "312212", "212222", "112133", "231113", STOP];
    const bars = codeBars("MN/N26270042");
    expect(widths(bars)).toBe(symbols.join(""));
    expect(bars.width).toBe(11 * 11 + 13 + 20);
  });

  it("draws AB/26270007 with checksum 67", () => {
    // Start B, A B /, Code C, 26 27 00 07, check 67 = 994 % 103, stop.
    const symbols = ["211214", "111323", "131123", "113222", "113141", "321221", "312212", "212222", "122312", "141122", STOP];
    expect(widths(codeBars("AB/26270007"))).toBe(symbols.join(""));
  });

  it("keeps an odd digit in B, ahead of the pairs", () => {
    // Start B, A B / 2, Code C, 62 71 00 00, stop: 11 symbols of 11 modules, the stop's 13, two quiet zones.
    expect(codeBars(billCode("AB/2627/10000")).width).toBe(11 * 11 + 13 + 20);
  });

  it("fits 48 mm at 0.25 mm a module for the longest numbers", () => {
    for (const number of ["ABCD/N2627/999999", "ABCD/N2627/99999", "WWWW/N2627/0001"]) {
      expect(codeBars(billCode(number)).width).toBeLessThanOrEqual(192);
    }
  });
});

describe("isBillCode", () => {
  it("knows the printed code and the number itself", () => {
    for (const scan of ["MN/N26270042", "MN/N2627/0042", "AB/26270007", "AB/2627/0007", " mn/n26270042 ", "ABCD/N2627999999"]) {
      expect(isBillCode(scan), scan).toBe(true);
    }
  });
  it("refuses product barcodes, receipts, returns and half numbers", () => {
    for (const scan of ["8901234567890", "SKU-42", "MN/1234", "MN/R2627/0001", "MN/NC2627/0001", "MN/C26270001", "MN/N2627", ""]) {
      expect(isBillCode(scan), scan).toBe(false);
    }
  });
});
