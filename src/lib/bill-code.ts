// The barcode on a receipt: Code 128 of the bill's number. Letters go in set B and digits in pairs in set C, so the
// longest number is 187 modules and fits a 58 mm roll (48 mm printable) at 0.25 mm, which is 2 dots at 203 dpi.

// Bar and space widths of the symbols 0 to 105, six digits each, then the stop.
const SYMBOLS = (
  "212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 221312 231212 112232 122132 122231 113222 123122 123221 " +
  "223211 221132 221231 213212 223112 312131 311222 321122 321221 312212 322112 322211 212123 212321 232121 111323 131123 131321 " +
  "112313 132113 132311 211313 231113 231311 112133 112331 132131 113123 113321 133121 313121 211331 231131 213113 213311 213131 " +
  "311123 311321 331121 312113 312311 332111 314111 221411 431111 111224 111422 121124 121421 141122 141221 112214 112412 122114 " +
  "122411 142112 142211 241211 221114 413111 241112 134111 111242 121142 121241 114212 124112 124211 411212 421112 421211 212141 " +
  "214121 412121 111143 111341 131141 114113 114311 411113 411311 113141 114131 311141 411131 211412 211214 211232 2331112"
).split(" ");
const START_B = 104;
const CODE_C = 99;
const STOP = 106;
const QUIET = 10;

/** 'MN/N2627/0042' -> 'MN/N26270042'. */
export const billCode = (number: string): string => number.replace(/\/(?=\d+$)/, "");

/** The bars for a billCode: the width in modules, quiet zones included, and an SVG path one unit high. */
export function codeBars(code: string): { width: number; path: string } {
  const digits = /\d*$/.exec(code)![0];
  const pairs = digits.slice(digits.length % 2);
  const values = [...code.slice(0, code.length - pairs.length)].map((char) => char.charCodeAt(0) - 32);
  if (pairs) values.push(CODE_C, ...pairs.match(/\d\d/g)!.map(Number));
  const check = values.reduce((sum, value, i) => sum + value * (i + 1), START_B) % 103;

  let x = QUIET;
  let path = "";
  for (const symbol of [START_B, ...values, check, STOP]) {
    [...SYMBOLS[symbol]!].forEach((size, i) => {
      if (i % 2 === 0) path += `M${x} 0h${size}v1h-${size}z`;
      x += Number(size);
    });
  }
  return { width: x + QUIET, path };
}

/** A scan that is a bill's barcode, or a bill's number typed: not a product, receipt or return. */
export const isBillCode = (scan: string): boolean => /^[A-Z0-9]{2,4}\/N?\d{4}\/?\d{4,}$/i.test(scan.trim());
