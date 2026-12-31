import type { InputHTMLAttributes, ReactNode } from "react";

export const labelClass = "mb-2 block text-sm font-medium text-ink";
// Global input styles (globals.css) already give 16px text, the fill and a 44px-plus height. The red border marks an invalid field.
export const inputClass = "aria-invalid:border-danger";
export const textareaClass =
  "w-full min-w-0 rounded-control border-[1.5px] border-transparent bg-ink/5 px-3.5 py-3 text-base text-ink placeholder:text-ink-muted focus:border-primary-ink aria-invalid:border-danger";
export const selectClass =
  "min-h-12 w-full min-w-0 rounded-control border-[1.5px] border-transparent bg-ink/5 pl-3.5 pr-10 text-base text-ink focus:border-primary-ink aria-invalid:border-danger";
/** The name of a group of fields, or of a small part of a page. */
export const partTitle = "text-[15px] font-semibold text-ink";
const button = "press flex min-h-12 items-center justify-center gap-2 rounded-control px-5 py-3 text-base font-semibold ring-1 ring-inset disabled:cursor-not-allowed";
export const primaryButton = `${button} bg-primary text-on-primary ring-ink/10`;
// White with an outline: a grey fill is for what is typed or chosen.
export const secondaryButton = `${button} bg-panel text-ink ring-ink/20`;
/** Opens the question before something is deleted or cancelled. */
export const dangerButton = `${button} bg-panel text-danger ring-danger/40`;
/** Deletes or cancels it. */
export const dangerSubmit = `${button} bg-danger text-panel ring-ink/10`;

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
        <p id={`${id}-error`} role="alert" className="mt-1.5 text-[13px] font-medium text-ink">
          {error}
        </p>
      )}
    </>
  );
}
