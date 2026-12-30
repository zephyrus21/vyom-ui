// Helpers for the stock-in and stock-out forms. The API's rules are enforced by the shared schemas and the server; these
// say what can be said before sending, in the form's words.
import { ApiError } from "@/lib/api.ts";
import type { PermissionKey } from "@/shared/permissions.ts";
import { stockInBody } from "@/shared/product-schemas.ts";
import { formatQty, parseQty } from "@/shared/decimal.ts";
import { stockText } from "@/shared/stock-rules.ts";

export type Count = "packs" | "pieces";
export type Unit = { id: string; name: string; allowsDecimals: boolean };
export type Reason = { id: string; name: string; isLoss: boolean; isUse?: boolean };
export type Fields = {
  variantId: string;
  count: Count;
  qty: string;
  noDate: boolean;
  date: string;
  source: string;
  notes: string;
  reasonId: string;
  // null until the person ticks or unticks "This is a loss" by hand; until then it follows the reason.
  loss: boolean | null;
  // Who took what is used; "" for no one named.
  personId: string;
};
export const BLANK_FIELDS: Fields = { variantId: "", count: "packs", qty: "", noDate: false, date: "", source: "", notes: "", reasonId: "", loss: null, personId: "" };

// The message for a quantity with decimals where the unit takes whole numbers. `pieces` is the piece unit's name when
// the count is in packs, so the message can say how to count loose pieces. Unreadable text is left to the shared schema.
export function fractionProblem(qty: string, o: { unit: string; wholeUnit: boolean; pieces: string | null }): string | null {
  let value: bigint;
  try {
    value = parseQty(qty.trim());
  } catch {
    return null;
  }
  if (value % 1_000n === 0n) return null;
  if (o.pieces !== null) return `Enter a whole number, such as 2. To count loose ${o.pieces}, choose ${o.pieces} above.`;
  if (o.wholeUnit) return `Enter a whole number, such as 2. “${o.unit}” can't be split.`;
  return null;
}

// A scanner types into whatever has the focus. Eight digits or more are a barcode, not an amount.
const BARCODE_LIKE = /^\d{8,}(\.\d*)?$/;
export const barcodeProblem = (qty: string): string | null => (BARCODE_LIKE.test(qty.trim()) ? "That looks like a barcode. Enter the quantity again." : null);

// What was searched for and not found may be a new barcode: in one piece, with a digit in it, and not as short as a size.
export const looksLikeBarcode = (text: string): boolean => /^(?=.*\d)\S{4,64}$/.test(text);

// What is wrong with a typed quantity, or null. The barcode message comes before every other.
export function amountProblem(qty: string, o: { unit: string; wholeUnit: boolean; pieces: string | null }): string | null {
  const scanned = barcodeProblem(qty);
  if (scanned !== null) return scanned;
  const read = stockInBody.shape.qty.safeParse(qty);
  return read.success ? fractionProblem(qty, o) : read.error.issues[0].message;
}

// The unit a quantity is counted in, and whether it must be whole. Units not yet loaded are not checked here.
export function measureOf(
  p: { unitId: string; unitName: string; pieceUnitId: string | null; pieceUnitName: string | null; packSize: string | null },
  count: Count,
  units: Unit[] | null,
) {
  const pieces = count === "pieces";
  const unit = units?.find((u) => u.id === (pieces ? p.pieceUnitId : p.unitId));
  return {
    name: (pieces ? p.pieceUnitName : p.unitName) ?? p.unitName,
    wholeUnit: unit !== undefined && !unit.allowsDecimals,
    pack: !pieces && p.packSize !== null,
  };
}

// The quantity as the server reads it: '2.000' and '2' are the same amount. Text that is not a quantity stays as typed.
export function normalizedQty(text: string): string {
  try {
    return formatQty(parseQty(text.trim()));
  } catch {
    return text.trim();
  }
}

export const isLossNow = (choice: boolean | null, reasonIsLoss: boolean): boolean => choice ?? reasonIsLoss;

// A lost answer may have been saved: a network error, or a 500 or 502. A refusal or a busy answer says nothing was saved.
export const lostAnswer = (error: unknown): boolean => error instanceof ApiError && error.code === "INTERNAL";

export const variantLabel = (optionValues: string[]): string => optionValues.join(" / ");

// "6 / Black (4 pair)": the variant in a list, with what it holds.
export const variantOptionLabel = (v: { optionValues: string[]; stock: { packs: string; loose: string } }, unit: string, pieceUnit: string | null): string =>
  `${variantLabel(v.optionValues)} (${stockText(v.stock, unit, pieceUnit)})`;

// "2 pair" of what is sold without stock, or null when nothing is.
export const shortText = (short: { packs: string; loose: string }, unit: string, pieceUnit: string | null): string | null =>
  parseQty(short.packs) === 0n && parseQty(short.loose) === 0n ? null : stockText(short, unit, pieceUnit);

// The words for asking which variant: "Choose RAM and Colour.", from the product's option names.
export const chooseText = (optionNames: string[]): string => `Choose ${optionNames.join(" and ")}.`;

// What is said after a save: "Added 2 pair of Running shoe, 6 / Black. Now 14 pair in stock."
export function savedMessage(
  mode: "in" | "out" | "use",
  line: { qty: string; inPieces: boolean },
  product: { name: string; unitName: string; pieceUnitName: string | null },
  optionValues: string[],
  stock: { packs: string; loose: string },
): string {
  const label = variantLabel(optionValues);
  const unit = line.inPieces ? product.pieceUnitName : product.unitName;
  const amount = `${{ in: "Added", out: "Took out", use: "Used" }[mode]} ${line.qty} ${unit} of ${product.name}${label ? `, ${label}` : ""}`;
  return `${amount}. Now ${stockText(stock, product.unitName, product.pieceUnitName)} in stock.`;
}

export const PAST_DATE = "That date has passed. Stock with a past date can't be added.";

// 'YYYY-MM-DD' strings compare in date order.
export const isPast = (date: string, today: string): boolean => date !== "" && date < today;

// For what is for own use the consumables rights replace the stock and item rights, as the API has it.
const RIGHTS = {
  view: ["stock.view", "consumables.view"],
  create: ["items.create", "consumables.create"],
  edit: ["items.edit", "consumables.edit"],
  delete: ["items.delete", "consumables.delete"],
  in: ["stock.in", "consumables.issue"],
  out: ["stock.out", "consumables.adjust"],
  expiry: ["stock.expiry", "consumables.adjust"],
} as const satisfies Record<string, readonly [PermissionKey, PermissionKey]>;
export const rightFor = (ownUse: boolean, act: keyof typeof RIGHTS): PermissionKey => RIGHTS[act][ownUse ? 1 : 0];

/** Said under a month's worth of uses, on the dashboard and in "Used this month". */
export const usesWithoutCost = (n: number) => (n === 1 ? "1 use has no known cost" : `${n} uses have no known cost`);
