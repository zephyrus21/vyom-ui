"use client";

import { Plus } from "lucide-react";
import { partTitle, FieldNotes, inputClass, secondaryButton } from "@/components/feature/settings/Field.tsx";
import type { DetailLine } from "@/lib/product-form.ts";

export const MAX_DETAILS = 10;
const HINT = "For example, Brand or Material. Shown and searchable. Never changes price, stock or tax.";

// Up to 10 label and value lines the shop chooses. Labels used before are suggested by the datalist.
export function DetailLines({
  details,
  labels,
  error,
  frozen,
  onChange,
}: {
  details: DetailLine[];
  labels: string[];
  error?: string;
  frozen: boolean;
  onChange: (next: DetailLine[]) => void;
}) {
  const full = details.length >= MAX_DETAILS;
  const patch = (i: number, p: Partial<DetailLine>) => onChange(details.map((d, j) => (j === i ? { ...d, ...p } : d)));
  return (
    <fieldset className="min-w-0 space-y-3">
      <legend className={`mb-2 ${partTitle}`}>Extra details</legend>
      <datalist id="detail-labels">
        {labels.map((label) => (
          <option key={label} value={label} />
        ))}
      </datalist>
      {details.map((line, i) => (
        <div key={i} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] items-end gap-2">
          <div className="min-w-0">
            <label htmlFor={`detail-label-${i}`} className="sr-only">
              {`Detail label ${i + 1}`}
            </label>
            <input id={`detail-label-${i}`} list="detail-labels" value={line.label} maxLength={30} readOnly={frozen} placeholder="Label" onChange={(e) => patch(i, { label: e.target.value })} className={inputClass} />
          </div>
          <div className="min-w-0">
            <label htmlFor={`detail-value-${i}`} className="sr-only">
              {`Detail value ${i + 1}`}
            </label>
            <input id={`detail-value-${i}`} value={line.value} maxLength={200} readOnly={frozen} placeholder="Value" onChange={(e) => patch(i, { value: e.target.value })} className={inputClass} />
          </div>
          <button type="button" aria-label={`Remove detail ${i + 1}`} aria-disabled={frozen || undefined} onClick={() => onChange(details.filter((_, j) => j !== i))} className={secondaryButton}>
            Remove
          </button>
        </div>
      ))}
      <button type="button" aria-disabled={full || frozen} onClick={() => !full && onChange([...details, { label: "", value: "" }])} className={`${secondaryButton} aria-disabled:opacity-60`}>
        <Plus size={18} aria-hidden />
        Add detail
      </button>
      <FieldNotes id="detail-lines" hint={HINT} error={error} />
    </fieldset>
  );
}
