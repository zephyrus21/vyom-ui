"use client";

import { useState } from "react";
import { labelClass, FieldNotes } from "@/components/feature/settings/Field.tsx";
import { ImageError, PHOTO_MAX_BYTES, shrinkToLimit } from "@/lib/image.ts";

// Choosing one photo of a bill; it is made smaller here, as product photos are.
export function PhotoPicker({ label, onPick }: { label: string; onPick: (blob: Blob) => void }) {
  const [error, setError] = useState<string | null>(null);
  const pick = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    try {
      onPick(await shrinkToLimit(file, PHOTO_MAX_BYTES));
    } catch (failure) {
      setError(failure instanceof ImageError ? failure.message : "We couldn't prepare that picture. Please try another.");
    }
  };
  return (
    <div className="min-w-0">
      <label htmlFor="expense-photo" className={labelClass}>
        {label}
      </label>
      <input
        id="expense-photo"
        type="file"
        accept="image/png,image/jpeg,image/webp"
        onChange={(event) => {
          void pick(event.target.files?.[0]);
          event.target.value = "";
        }}
        className="min-h-11 w-full min-w-0 text-[15px] text-ink file:mr-3 file:min-h-11 file:rounded-xl file:border file:border-primary-ink file:bg-panel file:px-4 file:font-bold file:text-ink"
      />
      <FieldNotes id="expense-photo" error={error} />
    </div>
  );
}
