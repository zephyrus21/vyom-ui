import type { InputHTMLAttributes, KeyboardEvent } from "react";
import { FieldNotes, fieldAria, inputClass, labelClass } from "@/components/feature/settings/Field.tsx";

// A grid of TextBoxes whose inputs stay level when one label or note takes more lines than its neighbour.
export const levelGrid = "grid grid-cols-2 gap-3 [&>div]:row-span-3 [&>div]:grid [&>div]:grid-rows-subgrid [&>div]:gap-y-0 [&_label]:self-end";

// A labelled input with its hint and error. Frozen, it stays readable and takes no typing.
export function TextBox({
  id,
  label,
  error,
  hint,
  value,
  onChange,
  frozen,
  onEnter,
  ...input
}: {
  id: string;
  label: string;
  error?: string;
  hint?: string;
  value: string;
  onChange: (value: string) => void;
  frozen: boolean;
  onEnter?: (event: KeyboardEvent<HTMLInputElement>) => void;
} & Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "id">) {
  return (
    <div className="min-w-0">
      <label htmlFor={id} className={labelClass}>
        {label}
      </label>
      <input id={id} value={value} readOnly={frozen} onChange={(e) => onChange(e.target.value)} onKeyDown={onEnter} className={inputClass} {...fieldAria(id, { hint, error })} {...input} />
      <div className="[overflow-wrap:anywhere]">
        <FieldNotes id={id} hint={hint} error={error} />
      </div>
    </div>
  );
}
