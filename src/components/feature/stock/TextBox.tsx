import type { InputHTMLAttributes, KeyboardEvent, ReactNode } from "react";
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
  end,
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
  /** A button inside the box, at its right. */
  end?: ReactNode;
} & Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "id">) {
  return (
    // With a button inside, a whole barcode fits a phone only over both columns of the grid.
    <div className={`min-w-0 ${end ? "max-sm:col-span-2" : ""}`}>
      <label htmlFor={id} className={labelClass}>
        {label}
      </label>
      <div className="relative">
        <input id={id} value={value} readOnly={frozen} onChange={(e) => onChange(e.target.value)} onKeyDown={onEnter} className={`${inputClass} ${end ? "pr-14!" : ""}`} {...fieldAria(id, { hint, error })} {...input} />
        {end}
      </div>
      <div className="[overflow-wrap:anywhere]">
        <FieldNotes id={id} hint={hint} error={error} />
      </div>
    </div>
  );
}
