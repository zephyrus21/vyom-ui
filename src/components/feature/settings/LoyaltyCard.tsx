"use client";

// Rewards for returning customers. While they are off the card says nothing of what they are.
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Loader2 } from "lucide-react";
import type { z } from "zod";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { api, messageOf } from "@/lib/api.ts";
import { loyaltyOf, pointsText, pointsWorth } from "@/lib/loyalty.ts";
import { moneyText } from "@/lib/money.ts";
import { toast } from "@/lib/ui-store.ts";
import { formatMoney } from "@/shared/decimal.ts";
import { pointsEarned } from "@/shared/loyalty.ts";
import { settingsBody, settingsResponse } from "@/shared/product-schemas.ts";
import { changedFields, fieldErrors, useSavedForm, withoutKeys, type Errors } from "./form.ts";
import { FieldNotes, fieldAria, inputClass, labelClass, primaryButton, secondaryButton } from "./Field.tsx";

type Settings = z.infer<typeof settingsResponse>;
const NUMBERS = ["earnPoints", "pointsPerRupee", "minPoints"] as const;
const AMOUNTS = ["earnPer", "offerPercent", "offerCap"] as const;
type Key = (typeof NUMBERS)[number] | (typeof AMOUNTS)[number];
type Values = Record<Key, string> & { loyaltyEnabled: boolean };

// Anything but digits becomes -1, which the schema refuses with its own message.
const bodyOf = (v: Values) => ({
  loyaltyEnabled: v.loyaltyEnabled,
  ...(Object.fromEntries(NUMBERS.map((k) => [k, /^\s*\d{1,9}\s*$/.test(v[k]) ? Number(v[k]) : -1])) as Record<(typeof NUMBERS)[number], number>),
  ...(Object.fromEntries(AMOUNTS.map((k) => [k, v[k].trim()])) as Record<(typeof AMOUNTS)[number], string>),
});

export function LoyaltyCard() {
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
    <section aria-labelledby="loyalty-title" className="min-w-0 rounded-[20px] border border-line bg-panel p-5 shadow-card">
      <h2 id="loyalty-title" className="text-lg font-bold text-ink">
        Loyalty
      </h2>
      {loadError && (
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <p role="alert" className="text-[14px] font-semibold text-ink">
            {loadError}
          </p>
          <button type="button" onClick={() => void load()} className={secondaryButton}>
            Try again
          </button>
        </div>
      )}
      {!loadError && stored === null && (
        <p className="mt-4 flex items-center gap-2 text-[14px] text-ink-muted">
          <Loader2 size={16} className="animate-spin" /> Loading…
        </p>
      )}
      {stored && <RulesForm stored={stored} onSaved={setStored} />}
    </section>
  );
}

function RulesForm({ stored, onSaved }: { stored: Settings; onSaved: (next: Settings) => void }) {
  const currency = useSession().me.shop.currency;
  const saved: Values = {
    loyaltyEnabled: stored.loyaltyEnabled === true,
    ...(Object.fromEntries([...NUMBERS, ...AMOUNTS].map((k) => [k, String(stored[k] ?? "")])) as Record<Key, string>),
  };
  const form = useSavedForm<Values>(saved);
  const values = form.values;
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const off = saving || Object.keys(changedFields(saved, values)).length === 0;

  const rates = settingsBody.safeParse(bodyOf(values)).success ? loyaltyOf({ ...bodyOf(values), loyaltyEnabled: true }) : undefined;
  const earned = rates ? pointsEarned(100_000n, rates) : 0;
  const rupees = (paise: bigint) => moneyText(formatMoney(paise), currency);

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (off) return;
    // Switched off, the numbers are not on screen: they are neither checked nor sent.
    const body = values.loyaltyEnabled ? bodyOf(values) : { loyaltyEnabled: false };
    const checked = settingsBody.safeParse(body);
    if (!checked.success) return setErrors(fieldErrors(checked.error));
    setSaving(true);
    setErrors({});
    setFormError(null);
    form.begin();
    try {
      const next = await api<Settings>("PATCH", "/shop/settings", body);
      form.succeed();
      onSaved(next);
      toast("Loyalty saved", "success");
    } catch (error) {
      form.fail();
      setFormError(messageOf(error));
    } finally {
      setSaving(false);
    }
  };

  const box = (key: Key, label: string, hint?: string) => (
    <div className="min-w-0">
      <label htmlFor={`loyalty-${key}`} className={labelClass}>
        {label}
      </label>
      <input
        id={`loyalty-${key}`}
        inputMode={(AMOUNTS as readonly string[]).includes(key) ? "decimal" : "numeric"}
        autoComplete="off"
        value={values[key]}
        onChange={(event) => {
          form.set({ [key]: event.target.value });
          setErrors((e) => withoutKeys(e, [key]));
        }}
        className={inputClass}
        {...fieldAria(`loyalty-${key}`, { hint, error: errors[key] })}
      />
      <FieldNotes id={`loyalty-${key}`} hint={hint} error={errors[key]} />
    </div>
  );

  return (
    <form onSubmit={onSubmit} noValidate className="mt-4 space-y-4">
      <label htmlFor="loyalty-on" className="flex min-h-11 items-center justify-between gap-4 text-[15px] font-bold text-ink">
        Reward returning customers
        <input
          id="loyalty-on"
          type="checkbox"
          role="switch"
          checked={values.loyaltyEnabled}
          onChange={(event) => form.set({ loyaltyEnabled: event.target.checked })}
          className="h-6 w-11 shrink-0 accent-primary"
        />
      </label>

      {values.loyaltyEnabled && (
        <>
          {box("earnPoints", "Points for each full amount")}
          {box("earnPer", "Full amount")}
          {box("pointsPerRupee", `Points that make ${currency}1`)}
          {box("minPoints", "Fewest points that can be used")}
          {rates && (
            <p data-rule="" className="rounded-xl border border-line-soft bg-surface px-3.5 py-2.5 text-[14px] font-semibold text-ink [overflow-wrap:anywhere]">
              {`A bill of ${rupees(100_000n)} earns ${earned === 0 ? "no points" : `${pointsText(earned)}, worth ${rupees(pointsWorth(earned, rates))}`}.`}
            </p>
          )}
          <h3 className="text-[15px] font-bold text-ink">Birthday and anniversary offer</h3>
          {box("offerPercent", "Offer, percent off", "0 switches the offer off.")}
          {box("offerCap", "Offer, at most")}
        </>
      )}

      {formError && (
        <p role="alert" className="rounded-xl border border-danger bg-danger-bg px-3.5 py-2.5 text-[14px] font-semibold text-ink">
          {formError}
        </p>
      )}
      {/* aria-disabled, so the button keeps the focus while it saves. */}
      <button type="submit" aria-disabled={off} className={`${primaryButton} w-full aria-disabled:cursor-not-allowed aria-disabled:opacity-50 sm:w-auto`}>
        {saving && <Loader2 size={18} className="animate-spin" />}
        {saving ? "Saving…" : "Save"}
      </button>
    </form>
  );
}
