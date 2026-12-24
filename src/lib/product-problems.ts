// Where each problem of a save goes: a field, a row (by its key, not its place), or the notice above the buttons.
import type { Errors } from "@/components/feature/settings/form.ts";
import { parseQty } from "@/shared/decimal.ts";
import { productCreateBody } from "@/shared/product-schemas.ts";
import { wholeUnits } from "@/shared/stock-rules.ts";
import { sentRows, unfinished, FINISH_OPTIONS, MAX_ROWS, TOO_MANY_VARIANTS } from "./product-model.ts";
import { toBody, type Draft } from "./product-form.ts";
import { barcodeProblem } from "./stock-form.ts";

export type RowErrors = Record<string, Partial<Record<string, string>>>;
export type Units = { id: string; name: string; allowsDecimals: boolean }[];
export const CHECK = "Please check the highlighted fields and try again.";
const FIELD_KEYS = ["name", "categoryId", "unitId", "hsn", "gstRate", "lowStockLevel", "packSize", "pieceUnitId", "details"];

// A schema problem for a variant names the row that was sent as that variant (`sentKeys[index]`).
export function placeIssues(issues: { path: PropertyKey[]; message: string }[], sentKeys: string[]): { errors: Errors; rows: RowErrors } {
  const errors: Errors = {};
  const rows: RowErrors = {};
  for (const issue of issues) {
    const [head, index, field] = issue.path;
    if (head === "variants" && typeof index === "number") {
      const key = sentKeys[index];
      if (key === undefined) errors.variants ??= issue.message;
      else (rows[key] ??= {})[String(field ?? "variant")] ??= issue.message;
    } else if (head === "variants") {
      errors.variants ??= issue.message;
    } else if (head === "optionNames") {
      errors.options ??= issue.message;
    } else if (typeof head === "string" && FIELD_KEYS.includes(head)) {
      errors[head] ??= issue.message;
    } else {
      errors.form ??= CHECK;
    }
  }
  return { errors, rows };
}

export type Allowed = { cost: boolean; opening: boolean; closed: string };
export type Problems = { errors: Errors; rows: RowErrors };
// Any uuid: it only has to satisfy the schema while the draft is checked.
const ANY_KEY = "00000000-0000-4000-8000-000000000000";

export const hasProblems = (p: Problems): boolean => Object.keys(p.errors).length + Object.keys(p.rows).length > 0;

// Everything wrong with a draft: the shared schema's messages, then what it cannot tell apart from a valid value or what the
// form keeps out of the body. `closed` says why opening stock can't be added, when it can't.
export function problemsOf(d: Draft, units: Units, o: Allowed): Problems {
  const sent = sentRows(d.model);
  const parsed = productCreateBody.safeParse(toBody(d, { mode: "create", cost: o.cost, opening: o.opening, requestKey: ANY_KEY }));
  const { errors, rows } = parsed.success ? { errors: {} as Errors, rows: {} as RowErrors } : placeIssues(parsed.error.issues, sent.map((r) => r.key));
  if (d.unitId === "") errors.unitId = "Choose a unit.";
  if (d.gstRate === "") errors.gstRate = "Choose a GST rate.";
  // One message, at the option to finish, and none from the schema beside it.
  if (unfinished(d.model)) errors.options = FINISH_OPTIONS;
  if (sent.length > MAX_ROWS) errors.variants = TOO_MANY_VARIANTS;
  const unit = units.find((u) => u.id === d.unitId);
  for (const row of sent) {
    const mine = (field: string, message: string) => ((rows[row.key] ??= {})[field] = message);
    const qty = row.openingQty.trim();
    if (!o.opening && qty !== "") mine("openingQty", o.closed);
    if (o.opening && unit && !unit.allowsDecimals && qty !== "") {
      try {
        if (!wholeUnits(parseQty(qty))) mine("openingQty", `Opening stock must be a whole number (unit: ${unit.name}).`);
      } catch {
        // Not a plain quantity: the schema gives the message.
      }
    }
    const scanned = barcodeProblem(qty);
    if (o.opening && scanned !== null) mine("openingQty", scanned);
    if (o.opening && d.tracksExpiry && row.openingExpiry !== "" && qty === "") mine("openingExpiry", "Enter the opening stock for this date, or clear the date.");
  }
  return { errors, rows };
}

// Of the problems of the last save, those that are still there: each goes when its cause does, and no new one appears.
export function stillThere(then: Problems, now: Problems): Problems {
  const keep = (a: Errors, b: Errors = {}) => Object.fromEntries(Object.entries(a).filter(([k, v]) => b[k] === v));
  const rows = Object.entries(then.rows).map(([k, v]) => [k, keep(v, now.rows[k])] as const);
  return { errors: keep(then.errors, now.errors), rows: Object.fromEntries(rows.filter(([, v]) => Object.keys(v).length > 0)) };
}
