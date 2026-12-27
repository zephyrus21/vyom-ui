import { FieldNotes, fieldAria, labelClass, selectClass } from "@/components/feature/settings/Field.tsx";
import type { Errors } from "@/components/feature/settings/form.ts";
import { TextBox } from "@/components/feature/stock/TextBox.tsx";
import type { Rate } from "@/lib/staff.ts";
import { personRateBody } from "@/shared/staff-schemas.ts";

export type RateValues = { kind: "monthly" | "daily"; amount: string; daysOff: string; holidaysPaid: boolean };

export const rateValues = (r?: Rate | null): RateValues => ({
  kind: r?.kind ?? "monthly",
  amount: r ? r.amount.replace(/\.00$/, "") : "",
  daysOff: r && r.kind === "monthly" ? r.daysOff.replace(/\.0$/, "") : "",
  holidaysPaid: r && r.kind === "daily" ? r.holidaysPaid : true,
});

/** The pay as the API takes it, or what is wrong with it. */
export function parseRate(v: RateValues): { rate: Omit<Rate, "from">; errors?: never } | { errors: Errors; rate?: never } {
  const parsed = personRateBody.omit({ from: true }).safeParse({ ...v, amount: v.amount.trim(), daysOff: v.daysOff.trim() || "0" });
  if (parsed.success) return { rate: parsed.data };
  return { errors: Object.fromEntries(parsed.error.issues.map((i) => [String(i.path[0]), i.message])) };
}

export function RateFields({ values, set, errors, optional }: { values: RateValues; set: (patch: Partial<RateValues>) => void; errors: Errors; optional?: boolean }) {
  const amount = values.kind === "monthly" ? "Pay a month" : "Pay a day";
  return (
    <>
      <div className="min-w-0">
        <label htmlFor="rate-kind" className={labelClass}>
          Paid
        </label>
        <select id="rate-kind" value={values.kind} onChange={(e) => set({ kind: e.target.value as RateValues["kind"] })} className={selectClass} {...fieldAria("rate-kind", { error: errors.kind })}>
          <option value="monthly">By the month</option>
          <option value="daily">By the day</option>
        </select>
        <FieldNotes id="rate-kind" error={errors.kind} />
      </div>
      <TextBox id="rate-amount" label={optional ? `${amount} (optional)` : amount} inputMode="decimal" autoComplete="off" value={values.amount} frozen={false} onChange={(v) => set({ amount: v })} error={errors.amount} />
      {values.kind === "monthly" ? (
        <TextBox id="rate-daysOff" label="Paid days off a month" inputMode="decimal" autoComplete="off" placeholder="0" value={values.daysOff} frozen={false} onChange={(v) => set({ daysOff: v })} error={errors.daysOff} />
      ) : (
        <label className="flex min-h-11 items-center gap-3 text-[15px] font-medium text-ink">
          <input type="checkbox" checked={values.holidaysPaid} onChange={(e) => set({ holidaysPaid: e.target.checked })} className="h-5 w-5 shrink-0 accent-primary-ink" />
          Shop holidays are paid
        </label>
      )}
    </>
  );
}
