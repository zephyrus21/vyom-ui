import { formatMoney, parseMoney } from "@/shared/decimal.ts";

const WITH_PAISE = new Intl.NumberFormat("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const WHOLE = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 });

// The decimal string goes to Intl as text, so no floating-point number ever holds the money.
// The cast only tells TypeScript what Intl accepts; the API sends plain decimal text.
// Amounts without paise show none (₹1,999); otherwise two decimals (₹1,999.50).
export function moneyText(amount: string, currency: string): string {
  const format = /\.\d*[1-9]/.test(amount) ? WITH_PAISE : WHOLE;
  return `${currency}${format.format(amount as `${number}`)}`;
}

// One price when the variants agree, else the lowest and highest.
export function priceRange(prices: string[], currency: string): string {
  const values = prices.map(parseMoney);
  const low = values.reduce((a, b) => (b < a ? b : a));
  const high = values.reduce((a, b) => (b > a ? b : a));
  const lowText = moneyText(formatMoney(low), currency);
  return low === high ? lowText : `${lowText} – ${moneyText(formatMoney(high), currency)}`;
}
