"use client";

import { useState, type FormEvent } from "react";
import { Eye, EyeOff, Loader2 } from "lucide-react";
import { ApiError, api, messageOf } from "@/lib/api.ts";
import { toast } from "@/lib/ui-store.ts";
import { changePasswordBody } from "@/shared/schemas.ts";
import { fieldErrors, type Errors } from "./form.ts";
import { FieldNotes, fieldAria, inputClass, labelClass, primaryButton } from "./Field.tsx";

const EMPTY = { current: "", next: "", confirm: "" };
type Key = keyof typeof EMPTY;
const LABELS: Record<Key, string> = { current: "Current password", next: "New password", confirm: "Confirm new password" };

// Used by the forced change at /change-password (forced) and by My account (voluntary).
// A forced change goes to Settings with a full load, so the layout sees the new state. A voluntary one stays on the page.
export function ChangePasswordForm({ forced }: { forced: boolean }) {
  const [values, setValues] = useState(EMPTY);
  const [shown, setShown] = useState<Record<Key, boolean>>({ current: false, next: false, confirm: false });
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving) return;
    const parsed = changePasswordBody.safeParse({ current: values.current, next: values.next });
    const found: Errors = parsed.success ? {} : fieldErrors(parsed.error);
    if (values.next !== values.confirm) found.confirm = "The new passwords don't match.";
    if (Object.keys(found).length > 0) {
      setErrors(found);
      return;
    }

    setSaving(true);
    setErrors({});
    setFormError(null);
    try {
      await api("POST", "/me/password", { current: values.current, next: values.next });
      if (forced) {
        window.location.assign("/");
        return;
      }
      setValues(EMPTY);
      toast("Password changed", "success");
    } catch (error) {
      if (error instanceof ApiError && error.code === "WRONG_CURRENT_PASSWORD") setErrors({ current: error.message });
      else setFormError(messageOf(error));
    } finally {
      setSaving(false);
    }
  };

  const hint = (key: Key) => (key === "next" ? "At least 8 characters." : undefined);

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-5">
      {(["current", "next", "confirm"] as Key[]).map((key) => {
        const id = `password-${key}`;
        const autoComplete = key === "current" ? "current-password" : "new-password";
        return (
          <div key={key}>
            <label htmlFor={id} className={labelClass}>
              {LABELS[key]}
            </label>
            <div className="relative">
              <input
                id={id}
                type={shown[key] ? "text" : "password"}
                autoComplete={autoComplete}
                value={values[key]}
                onChange={(event) => setValues((current) => ({ ...current, [key]: event.target.value }))}
                className={`${inputClass} pr-12`}
                {...fieldAria(id, { hint: hint(key), error: errors[key] })}
              />
              <button
                type="button"
                onClick={() => setShown((current) => ({ ...current, [key]: !current[key] }))}
                aria-label={`${shown[key] ? "Hide" : "Show"} ${LABELS[key]}`}
                className="absolute inset-y-0 right-0 flex w-11 items-center justify-center text-ink-muted"
              >
                {shown[key] ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </div>
            <FieldNotes id={id} hint={hint(key)} error={errors[key]} />
          </div>
        );
      })}

      {formError && (
        <p role="alert" className="rounded-xl border border-danger bg-danger-bg px-3.5 py-2.5 text-[14px] font-semibold text-ink">
          {formError}
        </p>
      )}
      <button type="submit" disabled={saving} className={`${primaryButton} w-full`}>
        {saving && <Loader2 size={18} className="animate-spin" />}
        {saving ? "Saving…" : "Save new password"}
      </button>
    </form>
  );
}
