// A quantity typed before a name in the scan box: "2 tape". Pure.
import { formatQty, parseQty } from "@/shared/decimal.ts";
import type { BillingProduct } from "@/shared/billing-schemas.ts";

// Up to three digits, so that a barcode followed by words is not read as an amount.
export function typedQty(text: string): { qty: string; words: string } | null {
  const [, qty, words] = /^(\d{1,3}(?:\.\d{1,3})?)\s+(\S.*)$/.exec(text.trim()) ?? [];
  // Words with no letter are the rest of a code, not a name.
  return qty && words && Number(qty) > 0 && /\p{L}/u.test(words) ? { qty: formatQty(parseQty(qty)), words } : null;
}

const oneSpaced = (text: string) => text.toLowerCase().replace(/\s+/g, " ").trim();
const literal = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
// Before a number: it does not start inside a longer one, as "2" in "12" or "5" in "1.5".
const WHOLE_NUMBER = "(?<!\\d[.,]?)";

// What Enter adds. `whole`: what the text as typed finds; `part`: what the words after the quantity find.
export function chooseMatch(text: string, whole: BillingProduct[], part: BillingProduct[]): { qty: string; product: BillingProduct } | null {
  // A name that holds the text: the number is part of the name, as in "5 Star".
  const wanted = oneSpaced(text);
  const asTyped = new RegExp((/^\d/.test(wanted) ? WHOLE_NUMBER : "") + literal(wanted));
  const typed = typedQty(text);
  // Or the number and the word after it together, the other words elsewhere: "10 mm bolt" for "Bolt 10 mm".
  const [number = "", word = ""] = wanted.split(" ");
  const size = typed && new RegExp(`${WHOLE_NUMBER}${literal(number)} ?${literal(word)}(?!\\p{L})`, "u");
  const holds = (pattern: RegExp) => whole.find((p) => pattern.test(oneSpaced(p.name)));
  const named = holds(asTyped) ?? (size ? holds(size) : undefined);
  if (!named && typed && part[0]) return { qty: typed.qty, product: part[0] };
  const product = named ?? whole[0];
  return product ? { qty: "1", product } : null;
}
