// The expense form's values, and what is sent for them.
import { whenFor } from "@/lib/cashbook.ts";
import { DAYS_BACK } from "@/shared/cashbook.ts";
import { formatMoney, parseMoney } from "@/shared/decimal.ts";
import { expenseBody, type ExpenseBody, type ExpensePaymentBody, type ExpenseWay } from "@/shared/expense-schemas.ts";
import { money, positiveMoney } from "@/shared/product-schemas.ts";

export const WAY_TEXT: Record<ExpenseWay, string> = { cash: "Cash", upi: "UPI", card: "Card", transfer: "Bank transfer", cheque: "Cheque" };

export type Part = { way: ExpenseWay; accountId: string | null; amount: string };
// How it is paid. `split` null: one way for the whole amount. `accountId` null: the branch's account.
export type PayValues = { way: ExpenseWay; accountId: string | null; split: Part[] | null; date: string | null; when: "now" | "before" | null };
export type ExpenseValues = PayValues & {
  categoryId: string;
  amount: string;
  costDate: string;
  taken: boolean; // without the pay right: the cash is already out of the drawer
  gst: string;
  payee: string;
  payeeBillNo: string;
  note: string;
};
export type ExpenseErrors = Partial<Record<"categoryId" | "amount" | "costDate" | "paidDate" | "parts" | "gst" | "payee" | "payeeBillNo" | "note", string>>;
export type PayContext = { today: string; accounts: number; lastCountAt: string | null; timezone: string };

export const blankPay: PayValues = { way: "cash", accountId: null, split: null, date: null, when: null };
export const blankForm = (today: string): ExpenseValues => ({ ...blankPay, categoryId: "", amount: "", costDate: today, taken: false, gst: "", payee: "", payeeBillNo: "", note: "" });

export const firstDay = (today: string): string => new Date(Date.parse(today) - DAYS_BACK * 86_400_000).toISOString().slice(0, 10);
const dayProblem = (date: string, today: string): string | undefined => (date < firstDay(today) || date > today || date === "" ? `Choose today or a day up to ${DAYS_BACK} days back.` : undefined);

/** A typed amount in paise, or null. */
export const paiseOf = (text: string): bigint | null => {
  const parsed = positiveMoney.safeParse(text);
  return parsed.success ? parseMoney(parsed.data) : null;
};

/** What is sent for a payment of `total` made on `date`, or what is wrong with its parts. */
export function paymentOf(values: PayValues, total: string, date: string, ctx: PayContext): { pay?: ExpensePaymentBody; problem?: string } {
  const account = (way: ExpenseWay, chosen: string | null) => (way === "cash" || ctx.accounts < 2 ? null : chosen);
  let parts: Part[];
  if (values.split === null) parts = [{ way: values.way, accountId: account(values.way, values.accountId), amount: total }];
  else {
    if (values.split.some((p) => paiseOf(p.amount) === null)) return { problem: "Enter an amount for each part." };
    if (new Set(values.split.map((p) => p.way)).size < values.split.length) return { problem: "Use each way of payment once." };
    if (values.split.reduce((sum, p) => sum + paiseOf(p.amount)!, 0n) !== paiseOf(total)) return { problem: "The parts must add up to the amount." };
    parts = values.split.map((p) => ({ way: p.way, accountId: account(p.way, p.accountId), amount: formatMoney(paiseOf(p.amount)!) }));
  }
  const cash = ctx.lastCountAt !== null && parts.some((p) => p.way === "cash");
  return { pay: { date, parts, ...(cash && { cash: values.when ?? whenFor(date, ctx.lastCountAt, ctx.timezone) }) } };
}

const textErrors = (values: ExpenseValues): ExpenseErrors => {
  const errors: ExpenseErrors = {};
  for (const key of ["payee", "payeeBillNo", "note"] as const) {
    const parsed = expenseBody.shape[key].safeParse(values[key]);
    if (!parsed.success) errors[key] = parsed.error.issues[0]!.message;
  }
  return errors;
};

const gstProblem = (gst: string, amount: string): string | undefined => {
  if (gst.trim() === "") return undefined;
  const parsed = money.safeParse(gst);
  if (!parsed.success) return parsed.error.issues[0]!.message;
  const total = paiseOf(amount);
  return total !== null && parseMoney(parsed.data) >= total ? "The GST must be less than the amount." : undefined;
};

const clean = (errors: ExpenseErrors): ExpenseErrors => Object.fromEntries(Object.entries(errors).filter(([, v]) => v !== undefined));

export function createBody(values: ExpenseValues, ctx: PayContext & { canPay: boolean }): { body?: Omit<ExpenseBody, "requestKey">; errors: ExpenseErrors } {
  const amount = positiveMoney.safeParse(values.amount);
  const paying: PayValues | null = ctx.canPay ? values : values.taken ? { ...blankPay, date: values.date, when: values.when } : null;
  const date = values.date ?? values.costDate;
  const made = paying && amount.success ? paymentOf(paying, amount.data, date, ctx) : {};
  const errors = clean({
    ...textErrors(values),
    categoryId: values.categoryId === "" ? "Choose what it was for." : undefined,
    amount: amount.success ? undefined : amount.error.issues[0]!.message,
    costDate: dayProblem(values.costDate, ctx.today),
    paidDate: paying && values.date !== null ? dayProblem(values.date, ctx.today) : undefined,
    parts: made.problem,
    gst: gstProblem(values.gst, values.amount),
  });
  if (Object.keys(errors).length > 0) return { errors };
  return {
    errors,
    body: {
      categoryId: values.categoryId,
      costDate: values.costDate,
      amount: amount.data!,
      gst: values.gst.trim() === "" ? null : money.parse(values.gst),
      payee: values.payee.trim(),
      payeeBillNo: values.payeeBillNo.trim(),
      note: values.note.trim(),
      pay: made.pay ?? null,
    },
  };
}

/** Only what differs from `was`, so that a field nobody touched is never written over. */
export function patchBody(was: ExpenseValues, values: ExpenseValues, today: string): { body?: Record<string, string | null>; errors: ExpenseErrors } {
  const changed = (["categoryId", "costDate", "amount", "gst", "payee", "payeeBillNo", "note"] as const).filter((k) => values[k].trim() !== was[k].trim());
  const errors = clean({
    ...textErrors(values),
    amount: changed.includes("amount") && paiseOf(values.amount) === null ? "Enter an amount above 0." : undefined,
    costDate: changed.includes("costDate") ? dayProblem(values.costDate, today) : undefined,
    gst: gstProblem(values.gst, values.amount),
  });
  if (Object.keys(errors).length > 0) return { errors };
  return { errors, body: Object.fromEntries(changed.map((k) => [k, k === "gst" && values[k].trim() === "" ? null : values[k].trim()])) };
}
