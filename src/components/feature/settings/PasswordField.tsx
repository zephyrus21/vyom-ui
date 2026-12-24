"use client";

import { useState } from "react";
import { FieldNotes, fieldAria, inputClass, labelClass, secondaryButton } from "./Field.tsx";

// A password input, with a control to show the text. A new password is one the browser may offer to save; a sign-in
// password is filled from the saved one, so the caller says which (autoComplete).
// The control's label changes with its state (Show / Hide), so it does not also carry aria-pressed.
export function PasswordField({
  id,
  label,
  value,
  onChange,
  hint,
  error,
  disabled,
  autoComplete = "new-password",
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  hint?: string;
  error?: string | null;
  disabled?: boolean;
  autoComplete?: "new-password" | "current-password";
}) {
  const [shown, setShown] = useState(false);
  return (
    <div>
      <label htmlFor={id} className={labelClass}>
        {label}
      </label>
      <div className="flex gap-2">
        <input
          id={id}
          type={shown ? "text" : "password"}
          autoComplete={autoComplete}
          autoCapitalize="none"
          spellCheck={false}
          value={value}
          disabled={disabled}
          onChange={(event) => onChange(event.target.value)}
          className={`${inputClass} min-w-0 flex-1`}
          {...fieldAria(id, { hint, error })}
        />
        <button
          type="button"
          onClick={() => setShown((on) => !on)}
          aria-label={shown ? "Hide password" : "Show password"}
          disabled={disabled}
          className={`${secondaryButton} shrink-0 px-3.5`}
        >
          {shown ? "Hide" : "Show"}
        </button>
      </div>
      <FieldNotes id={id} hint={hint} error={error} />
    </div>
  );
}
