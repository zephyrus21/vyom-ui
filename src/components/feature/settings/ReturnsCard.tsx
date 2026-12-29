"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Loader2 } from "lucide-react";
import type { z } from "zod";
import { api, messageOf } from "@/lib/api.ts";
import { toast } from "@/lib/ui-store.ts";
import { settingsBody, settingsResponse } from "@/shared/product-schemas.ts";
import { changedFields, fieldErrors, useSavedForm } from "./form.ts";
import { partTitle, FieldNotes, fieldAria, inputClass, labelClass, primaryButton, secondaryButton } from "./Field.tsx";
import { openSection } from "@/components/ui/Strip.tsx";

type Settings = z.infer<typeof settingsResponse>;
type Ways = Pick<Settings, "returnMoney" | "returnExchange" | "returnCredit">;
type Values = Ways & { days: string };

const WAYS: [keyof Ways, string][] = [
  ["returnMoney", "Money back"],
  ["returnExchange", "Exchange"],
  ["returnCredit", "Credit for next time"],
];
const DAYS_HINT = "Counted from the day of the bill, 1 to 365. Leave empty for no limit.";

/** What the rules mean, in one sentence. `days`: null for no limit, undefined while what is typed is not a limit. */
export function returnRule(ways: Ways, days: number | null | undefined): string {
  const allowed = [
    ways.returnMoney && "give money back",
    ways.returnExchange && "exchange them",
    ways.returnCredit && "give credit for next time",
  ].filter((way) => way !== false);
  if (allowed.length === 0) return "Nothing is taken back; a whole bill can still be cancelled.";
  const last = allowed.pop()!;
  const list = allowed.length === 0 ? `only to ${last}` : `to ${allowed.join(", ")} or ${last}`;
  const limit =
    days === undefined
      ? ""
      : days === null
        ? ", with no time limit"
        : `, up to ${days} ${days === 1 ? "day" : "days"} after the day of the bill (later only with “Return outside the rules”)`;
  return `The shop can take goods back ${list}${limit}.`;
}

// Empty: no limit. Anything but digits becomes 0, which the schema refuses with its own message.
const daysOf = (text: string) => (text.trim() === "" ? null : /^\d{1,3}$/.test(text.trim()) ? Number(text) : 0);

export function ReturnsCard() {
  const [stored, setStored] = useState<Settings | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const load = useCallback(
    () =>
      api<Settings>("GET", "/shop/settings").then(
        (next) => {
          setStored(next);
          setLoadError(null);
        },
        (error: unknown) => setLoadError(messageOf(error)),
      ),
    [],
  );
  useEffect(() => {
    void load();
  }, [load]);

  return (
    <section aria-labelledby="return-rules" className={openSection}>
      <h2 id="return-rules" className="text-lg font-semibold text-ink">
        Returns
      </h2>

      {loadError && (
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <p role="alert" className="text-[14px] font-medium text-ink">
            {loadError}
          </p>
          <button type="button" onClick={() => void load()} className={secondaryButton}>
            Try again
          </button>
        </div>
      )}
      {!loadError && stored === null && (
        <p className="mt-4 flex items-center gap-2 text-[14px] text-ink-muted">
          <Loader2 size={16} className="animate-spin" /> Loading return rules…
        </p>
      )}
      {stored && <RulesForm stored={stored} onSaved={setStored} />}
    </section>
  );
}

function RulesForm({ stored, onSaved }: { stored: Settings; onSaved: (next: Settings) => void }) {
  const saved: Values = {
    returnMoney: stored.returnMoney,
    returnExchange: stored.returnExchange,
    returnCredit: stored.returnCredit,
    days: stored.returnDays === null ? "" : String(stored.returnDays),
  };
  const form = useSavedForm<Values>(saved);
  const values = form.values;
  const [daysError, setDaysError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const dirty = Object.keys(changedFields(saved, values)).length > 0;
  const days = daysOf(values.days);
  const off = saving || !dirty;

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (off) return;
    const rules = {
      returnMoney: values.returnMoney,
      returnExchange: values.returnExchange,
      returnCredit: values.returnCredit,
      returnDays: days,
    };
    const checked = settingsBody.shape.returnDays.safeParse(days);
    if (!checked.success) {
      setDaysError(fieldErrors(checked.error).form!);
      return;
    }
    setSaving(true);
    setDaysError(null);
    setFormError(null);
    form.begin();
    try {
      const next = await api<Settings>("PATCH", "/shop/settings", rules);
      form.succeed();
      onSaved(next);
      toast("Return rules saved", "success");
    } catch (error) {
      form.fail();
      setFormError(messageOf(error));
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={onSubmit} noValidate className="mt-4 space-y-5">
      <fieldset className="min-w-0">
        <legend className={`mb-2 ${partTitle}`}>What a customer can get for goods brought back</legend>
        {WAYS.map(([key, label]) => (
          <label key={key} htmlFor={key} className="flex min-h-11 items-center justify-between gap-4 text-[15px] font-semibold text-ink">
            {label}
            <input
              id={key}
              type="checkbox"
              role="switch"
              checked={values[key]}
              onChange={(event) => form.set({ [key]: event.target.checked })}
              className="h-6 w-11 shrink-0 accent-primary-ink"
            />
          </label>
        ))}
      </fieldset>

      <div>
        <label htmlFor="return-days" className={labelClass}>
          Time limit in days
        </label>
        <input
          id="return-days"
          inputMode="numeric"
          value={values.days}
          onChange={(event) => {
            form.set({ days: event.target.value });
            setDaysError(null);
          }}
          className={inputClass}
          {...fieldAria("return-days", { hint: DAYS_HINT, error: daysError })}
        />
        <FieldNotes id="return-days" hint={DAYS_HINT} error={daysError} />
      </div>

      <p data-rule="" className="rounded-xl bg-surface px-3.5 py-2.5 text-[14px] font-medium text-ink">
        {returnRule(values, settingsBody.shape.returnDays.safeParse(days).success ? days : undefined)}
      </p>

      {formError && (
        <p role="alert" className="rounded-xl border border-danger bg-danger-bg px-3.5 py-2.5 text-[14px] font-medium text-ink">
          {formError}
        </p>
      )}
      {/* aria-disabled, so the button keeps the focus while it saves. */}
      <button type="submit" aria-disabled={off} className={`${primaryButton} w-full aria-disabled:cursor-not-allowed aria-disabled:opacity-50 sm:w-auto`}>
        {saving && <Loader2 size={18} className="animate-spin" />}
        {saving ? "Saving…" : "Save return rules"}
      </button>
    </form>
  );
}
