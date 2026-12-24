import type { InputHTMLAttributes, ReactNode } from "react";

export const labelClass = "mb-2 block text-[13px] font-bold text-ink-muted";
// Global input styles (globals.css) already give 16px text and a 44px-plus height. The red border marks an invalid field.
export const inputClass = "aria-invalid:border-danger";
export const textareaClass =
  "w-full min-w-0 rounded-xl border-[1.5px] border-line bg-panel px-3.5 py-3 text-base text-ink outline-none focus:border-primary aria-invalid:border-danger";
export const primaryButton =
  "flex min-h-11 items-center justify-center gap-2 rounded-xl bg-primary px-4 py-3 text-[15px] font-bold text-on-primary disabled:cursor-not-allowed";
export const secondaryButton =
  "flex min-h-11 items-center justify-center gap-2 rounded-xl border border-primary px-4 py-3 text-[15px] font-bold text-ink disabled:cursor-not-allowed";

// Attributes for the control: which notes describe it, and whether it is invalid.
export function fieldAria(id: string, { hint, error }: { hint?: string; error?: string | null }) {
  const ids = [hint ? `${id}-hint` : null, error ? `${id}-error` : null].filter(Boolean);
  return {
    "aria-invalid": error ? true : undefined,
    "aria-describedby": ids.length > 0 ? ids.join(" ") : undefined,
  } as const;
}

// A labelled text input with its hint and error. The label is linked to the input by id.
export function TextField({
  id,
  label,
  value,
  onChange,
  hint,
  error,
  ...input
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  hint?: string;
  error?: string | null;
} & Omit<InputHTMLAttributes<HTMLInputElement>, "id" | "value" | "onChange">) {
  return (
    <div className="min-w-0">
      <label htmlFor={id} className={labelClass}>
        {label}
      </label>
      <input id={id} value={value} onChange={(event) => onChange(event.target.value)} className={inputClass} {...fieldAria(id, { hint, error })} {...input} />
      <FieldNotes id={id} hint={hint} error={error} />
    </div>
  );
}

// The hint and the error under a control. The error is announced when it appears.
export function FieldNotes({ id, hint, error }: { id: string; hint?: ReactNode; error?: string | null }) {
  return (
    <>
      {hint && (
        <p id={`${id}-hint`} className="mt-1.5 text-[13px] text-ink-muted">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} role="alert" className="mt-1.5 text-[13px] font-semibold text-ink">
          {error}
        </p>
      )}
    </>
  );
}
