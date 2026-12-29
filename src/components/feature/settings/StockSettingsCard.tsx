"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Loader2 } from "lucide-react";
import { api, messageOf } from "@/lib/api.ts";
import { toast } from "@/lib/ui-store.ts";
import { settingsBody, settingsResponse } from "@/shared/product-schemas.ts";
import type { z } from "zod";
import { changedFields, fieldErrors, useSavedForm, withoutKeys, type Errors } from "./form.ts";
import { FieldNotes, fieldAria, inputClass, labelClass, primaryButton, secondaryButton } from "./Field.tsx";
import { openSection } from "@/components/ui/Strip.tsx";

type Settings = z.infer<typeof settingsResponse>;
type SwitchKey = "usesOptions" | "usesExpiry" | "usesPacks" | "pricesIncludeGst" | "sellWithoutStock" | "showTiles" | "roundBills";
// The form holds text for the numbers, so each field can be empty or half typed until it is saved.
type Values = Omit<Settings, "lowStockLevel" | "expiringSoonDays"> & { lowStockLevel: string; expiringSoonDays: string };

const OWN_KEYS = ["usesOptions", "usesExpiry", "usesPacks", "pricesIncludeGst", "lowStockLevel", "expiringSoonDays", "sellWithoutStock", "showTiles", "roundBills", "receiptFooter"] as const;
const LEVEL_HINT = "For products without their own level. For example, 5 or 2.5.";
const DAYS_HINT = "How early to warn about stock that is about to expire, from 0 to 365 days.";
const FEATURE_HINT = "Turn off to hide this on the product form. Products that already use it keep it.";
const FOOTER_HINT = "Such as “Thank you”, or your exchange rule. Optional.";
const GST_HINT = "On: the price you enter already includes GST. Off: GST is added on top.";

export function StockSettingsCard() {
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
    <section aria-labelledby="stock-settings" className={openSection}>
      <h2 id="stock-settings" className="text-lg font-semibold text-ink">
        Stock settings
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
          <Loader2 size={16} className="animate-spin" /> Loading stock settings…
        </p>
      )}
      {stored && <SettingsForm stored={stored} onSaved={setStored} />}
    </section>
  );
}

function SettingsForm({ stored, onSaved }: { stored: Settings; onSaved: (next: Settings) => void }) {
  const saved: Values = { ...stored, expiringSoonDays: String(stored.expiringSoonDays) };
  const form = useSavedForm<Values>(saved);
  const values = form.values;
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const dirty = Object.keys(changedFields(saved, values)).length > 0;

  const change = (patch: Partial<Values>) => {
    form.set(patch);
    setErrors((current) => withoutKeys(current, Object.keys(patch)));
  };

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving) return;
    // Not a whole number: -1 fails the schema's 0-to-365 rule with its own message.
    const days = /^\d{1,3}$/.test(values.expiringSoonDays.trim()) ? Number(values.expiringSoonDays) : -1;
    // Only this card's own keys: another card's could undo a newer save there, and a loyalty one needs its own right.
    const own = Object.fromEntries(OWN_KEYS.map((key) => [key, values[key]]));
    const parsed = settingsBody.safeParse({ ...own, lowStockLevel: values.lowStockLevel.trim(), expiringSoonDays: days });
    if (!parsed.success) {
      setErrors(fieldErrors(parsed.error));
      return;
    }
    setSaving(true);
    setErrors({});
    setFormError(null);
    form.begin();
    try {
      const next = await api<Settings>("PATCH", "/shop/settings", parsed.data);
      form.succeed();
      onSaved(next);
      toast("Stock settings saved", "success");
    } catch (error) {
      form.fail();
      setFormError(messageOf(error));
    } finally {
      setSaving(false);
    }
  };

  const toggle = (key: SwitchKey, label: string, hint: string) => (
    <div>
      <label htmlFor={key} className="flex min-h-11 items-center justify-between gap-4 text-[15px] font-semibold text-ink">
        {label}
        <input
          id={key}
          type="checkbox"
          role="switch"
          checked={values[key] === true}
          onChange={(event) => change({ [key]: event.target.checked } as Partial<Values>)}
          {...fieldAria(key, { hint })}
          className="h-6 w-11 shrink-0 accent-primary-ink"
        />
      </label>
      <FieldNotes id={key} hint={hint} />
    </div>
  );

  return (
    <form onSubmit={onSubmit} noValidate className="mt-4 space-y-5">
      {toggle("usesOptions", "Sizes, colours and other options", FEATURE_HINT)}
      {toggle("usesExpiry", "Expiry dates", FEATURE_HINT)}
      {toggle("usesPacks", "Packs sold by the piece", FEATURE_HINT)}
      {toggle("pricesIncludeGst", "Selling prices include GST", GST_HINT)}

      <div>
        <label htmlFor="low-stock-level" className={labelClass}>
          Low stock level
        </label>
        <input
          id="low-stock-level"
          inputMode="decimal"
          value={values.lowStockLevel}
          onChange={(event) => change({ lowStockLevel: event.target.value })}
          className={inputClass}
          {...fieldAria("low-stock-level", { hint: LEVEL_HINT, error: errors.lowStockLevel })}
        />
        <FieldNotes id="low-stock-level" hint={LEVEL_HINT} error={errors.lowStockLevel} />
      </div>

      <div>
        <label htmlFor="expiring-soon-days" className={labelClass}>
          Days to warn before expiry
        </label>
        <input
          id="expiring-soon-days"
          inputMode="numeric"
          value={values.expiringSoonDays}
          onChange={(event) => change({ expiringSoonDays: event.target.value })}
          className={inputClass}
          {...fieldAria("expiring-soon-days", { hint: DAYS_HINT, error: errors.expiringSoonDays })}
        />
        <FieldNotes id="expiring-soon-days" hint={DAYS_HINT} error={errors.expiringSoonDays} />
      </div>

      <h3 className="border-t border-line-soft pt-4 text-[16px] font-semibold text-ink">Billing</h3>
      {toggle("sellWithoutStock", "Sell even when stock shows too little", "On: the bill warns and the sale is recorded. Off: the bill is refused.")}
      {toggle("showTiles", "Show product tiles when billing", "Off: scan or type to find products.")}
      {toggle("roundBills", "Round the bill to the nearest rupee", "The difference is shown on the bill as “Round off”.")}
      <div>
        <label htmlFor="receipt-footer" className={labelClass}>
          Line at the bottom of receipts
        </label>
        <input
          id="receipt-footer"
          value={values.receiptFooter ?? ""}
          maxLength={200}
          onChange={(event) => change({ receiptFooter: event.target.value })}
          className={inputClass}
          {...fieldAria("receipt-footer", { hint: FOOTER_HINT, error: errors.receiptFooter })}
        />
        <FieldNotes id="receipt-footer" hint={FOOTER_HINT} error={errors.receiptFooter} />
      </div>

      {formError && (
        <p role="alert" className="rounded-xl border border-danger bg-danger-bg px-3.5 py-2.5 text-[14px] font-medium text-ink">
          {formError}
        </p>
      )}
      <button type="submit" disabled={saving || !dirty} className={`${primaryButton} w-full sm:w-auto`}>
        {saving && <Loader2 size={18} className="animate-spin" />}
        {saving ? "Saving…" : "Save stock settings"}
      </button>
    </form>
  );
}
