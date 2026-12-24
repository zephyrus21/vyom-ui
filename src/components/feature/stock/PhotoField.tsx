"use client";

import { ImageIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { FieldNotes, labelClass, secondaryButton } from "@/components/feature/settings/Field.tsx";
import { ProductThumb } from "@/components/ui/ProductThumb.tsx";
import { ImageError, PHOTO_MAX_BYTES, shrinkToLimit } from "@/lib/image.ts";

// What the form will do with the photo on save: keep what is there, remove it, or send a new one.
export type PhotoChange = { kind: "keep" } | { kind: "remove" } | { kind: "set"; blob: Blob; url: string };
export type StoredPhoto = { productId: string; photoVersion: string | null };

const HINT = "PNG, JPEG or WebP. Large photos are made smaller for you.";
const FAILED = "We couldn't prepare that picture. Please try another.";

// One picture per product. The file is shrunk in the browser before the form keeps it.
export function PhotoField({
  name,
  stored,
  value,
  onChange,
  frozen,
}: {
  name: string;
  stored: StoredPhoto | null;
  value: PhotoChange;
  onChange: (next: PhotoChange) => void;
  frozen: boolean;
}) {
  const [error, setError] = useState<string | null>(null);
  const setUrl = value.kind === "set" ? value.url : null;
  useEffect(() => () => {
    if (setUrl !== null) URL.revokeObjectURL(setUrl);
  }, [setUrl]);

  const hasStored = stored !== null && stored.photoVersion !== null;
  const hasPhoto = value.kind === "set" || (value.kind === "keep" && hasStored);

  const pick = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    try {
      const blob = await shrinkToLimit(file, PHOTO_MAX_BYTES);
      onChange({ kind: "set", blob, url: URL.createObjectURL(blob) });
    } catch (failure) {
      setError(failure instanceof ImageError ? failure.message : FAILED);
    }
  };

  // Dropping a picture just chosen goes back to what was stored; removing a stored one is sent on save.
  const remove = () => {
    setError(null);
    onChange(value.kind === "set" || !hasStored ? { kind: "keep" } : { kind: "remove" });
  };

  return (
    <div className="min-w-0 space-y-3">
      <div className="flex items-center gap-3">
        {value.kind === "set" ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={value.url} alt="" width={80} height={80} className="h-20 w-20 shrink-0 rounded-xl object-cover" />
        ) : (
          !hasPhoto && name.trim() === "" ? (
            <div aria-hidden className="flex h-20 w-20 shrink-0 items-center justify-center rounded-xl border border-line bg-surface text-ink-muted">
              <ImageIcon size={28} aria-hidden />
            </div>
          ) : (
            <ProductThumb productId={stored?.productId ?? "new"} name={name} photoVersion={value.kind === "keep" ? (stored?.photoVersion ?? null) : null} size={80} />
          )
        )}
        <div className="min-w-0 flex-1 space-y-2">
          <label htmlFor="product-photo" className={labelClass}>
            Photo
          </label>
          <input
            id="product-photo"
            type="file"
            accept="image/png,image/jpeg,image/webp"
            aria-disabled={frozen || undefined}
            onClick={(event) => frozen && event.preventDefault()}
            aria-describedby="product-photo-hint"
            onChange={(event) => {
              void pick(event.target.files?.[0]);
              event.target.value = "";
            }}
            className="min-h-11 w-full min-w-0 text-[15px] text-ink file:mr-3 file:min-h-11 file:rounded-xl file:border file:border-primary file:bg-panel file:px-4 file:font-bold file:text-ink"
          />
          {hasPhoto && (
            <button type="button" onClick={() => !frozen && remove()} aria-disabled={frozen || undefined} className={secondaryButton}>
              Remove photo
            </button>
          )}
        </div>
      </div>
      <FieldNotes id="product-photo" hint={HINT} error={error} />
    </div>
  );
}
