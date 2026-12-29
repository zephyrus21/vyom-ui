"use client";

import { useEffect, useRef, useState } from "react";
import { FileDown } from "lucide-react";
import { FieldNotes, labelClass, secondaryButton } from "@/components/feature/settings/Field.tsx";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { api, messageOf } from "@/lib/api.ts";
import { ImageError, PHOTO_MAX_BYTES, shrinkToLimit } from "@/lib/image.ts";
import { MAX_ASSET_FILES, PDF_MAX_BYTES } from "@/shared/asset-rules.ts";
import { hasPermission } from "@/shared/permissions.ts";
import { wrap, type AssetDetail } from "./words.ts";

type Unsent = { no: number; blob: Blob; name: string };

// The photos and papers of one asset. A scanned bill shows the price, so looking at them needs items.cost.
export function AssetFiles({ asset, onChanged }: { asset: AssetDetail; onChanged: () => void }) {
  const { me } = useSession();
  const sees = hasPermission(me.user, "items.cost");
  const mayAdd = hasPermission(me.user, "assets.create") || hasPermission(me.user, "assets.edit");
  const mayRemove = sees && hasPermission(me.user, "assets.edit");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [unsent, setUnsent] = useState<Unsent | null>(null);
  const [removing, setRemoving] = useState<number | null>(null);
  // The asset as it was when something was last sent. Until it is read again, which numbers are free is not known.
  const [sentOn, setSentOn] = useState<AssetDetail | null>(null);
  const unread = sentOn === asset;
  // A file picked too early. What that says goes away once the asset has been read; an earlier failure is then back.
  const [early, setEarly] = useState(false);
  const shown = early && unread ? "The asset hasn't been read again yet. Pick the file again in a moment." : error;
  const failure = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (shown !== null && !busy) failure.current?.scrollIntoView?.({ block: "nearest" });
  }, [shown, busy]);
  const free = Array.from({ length: MAX_ASSET_FILES }, (_, i) => i + 1).find((no) => !asset.files.some((f) => f.no === no));

  const run = async (work: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    setEarly(false);
    setSentOn(asset);
    try {
      await work();
      setUnsent(null);
    } catch (failed) {
      setError(failed instanceof ImageError ? failed.message : messageOf(failed));
    }
    onChanged();
    setBusy(false);
  };
  // The same bytes again change nothing, so trying again is safe.
  const send = (file: Unsent) =>
    run(async () => {
      setUnsent(file);
      await api("PUT", `/assets/${asset.id}/files/${file.no}${file.name ? `?name=${encodeURIComponent(file.name)}` : ""}`, file.blob);
    });
  const pick = async (file: File | undefined) => {
    if (!file || free === undefined || busy) return;
    if (unread) {
      setEarly(true);
      return onChanged();
    }
    setError(null);
    const pdf = file.type === "application/pdf";
    if (pdf && file.size > PDF_MAX_BYTES) return setError("A PDF can be up to 1 MB.");
    try {
      void send({ no: free, blob: pdf ? file : await shrinkToLimit(file, PHOTO_MAX_BYTES), name: file.name.slice(0, 120) });
    } catch (failed) {
      setError(failed instanceof ImageError ? failed.message : "We couldn't prepare that picture. Please try another.");
    }
  };

  if (asset.files.length === 0 && !mayAdd) return null;
  return (
    <section aria-label="Photos and papers" className="space-y-2 border-t border-line pt-3">
      <h3 className={labelClass}>Photos and papers</h3>
      <ul className="flex flex-wrap gap-3">
        {asset.files.map((f) => {
          // The size stands for a version: a replaced file is fetched again.
          const url = `/api/assets/${asset.id}/files/${f.no}?v=${f.size}`;
          return (
            <li key={f.no} className={`max-w-full space-y-1 ${f.type === "application/pdf" || !sees ? "basis-full" : ""}`}>
              {!sees ? (
                <p className={`text-[14px] text-ink ${wrap}`}>{f.name}</p>
              ) : f.type === "application/pdf" ? (
                <a href={url} download className={`inline-flex min-h-11 max-w-full items-center gap-2 text-[14px] font-medium text-ink underline ${wrap}`}>
                  <FileDown size={18} aria-hidden className="shrink-0" />
                  <span className={`min-w-0 ${wrap}`}>{f.name}</span>
                </a>
              ) : (
                <a href={url} target="_blank" rel="noreferrer" className="block">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={url} alt={f.name} width={96} height={96} className="h-24 w-24 rounded-xl border border-line object-cover" />
                </a>
              )}
              {mayRemove && removing !== f.no && (
                <button type="button" aria-label={`Remove ${f.name}`} onClick={() => setRemoving(f.no)} className="min-h-11 text-[13px] font-medium text-ink underline">
                  Remove
                </button>
              )}
              {removing === f.no && (
                <div className="space-y-2 rounded-xl border border-line bg-surface p-3">
                  <p role="alert" className={`text-[14px] font-semibold text-ink ${wrap}`}>{`Remove ${f.name} for good?`}</p>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" className={secondaryButton} onClick={() => (setRemoving(null), void run(() => api("DELETE", `/assets/${asset.id}/files/${f.no}`)))}>
                      Remove
                    </button>
                    <button autoFocus type="button" className={secondaryButton} onClick={() => setRemoving(null)}>
                      Keep it
                    </button>
                  </div>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {mayAdd && free !== undefined && (
        <div className="min-w-0">
          <label htmlFor="asset-file" className={labelClass}>
            Add a photo or a PDF
          </label>
          <input
            id="asset-file"
            type="file"
            accept="image/png,image/jpeg,image/webp,application/pdf"
            aria-disabled={busy || unread}
            onChange={(e) => {
              void pick(e.target.files?.[0]);
              e.target.value = "";
            }}
            className="min-h-11 w-full min-w-0 text-[15px] text-ink file:mr-3 file:min-h-11 file:rounded-xl file:border file:border-primary-ink file:bg-panel file:px-4 file:font-bold file:text-ink"
          />
        </div>
      )}
      {busy && (
        <p role="status" className="text-[14px] text-ink-muted">
          Saving…
        </p>
      )}
      <div ref={failure} className="space-y-2">
        <FieldNotes id="asset-file" error={shown} />
        {shown !== null && unsent !== null && !busy && (
          <button type="button" className={secondaryButton} onClick={() => void send(unsent)}>
            Try again
          </button>
        )}
      </div>
    </section>
  );
}
