"use client";

import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import type { z } from "zod";
import { inputClass, labelClass, primaryButton, secondaryButton } from "@/components/feature/settings/Field.tsx";
import { onRefused } from "@/components/feature/settings/form.ts";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { Modal } from "@/components/ui/Modal.tsx";
import { ApiError, api, messageOf } from "@/lib/api.ts";
import { lostAnswer, shortText, variantLabel } from "@/lib/stock-form.ts";
import { toast } from "@/lib/ui-store.ts";
import type { productDetail, ShortageClearBody } from "@/shared/product-schemas.ts";

type Detail = z.infer<typeof productDetail>;
const LOST = "The connection dropped, so this may or may not have been saved. Press Try again.";

// "Correct the count" for one variant: what is sold without stock is set to nothing, because the count was wrong. The
// figures shown are sent along; when they have changed, the new ones are read and shown before anything is done.
export function CorrectCountPanel({
  product,
  variantId,
  onSaved,
  onStale,
  onClose,
  onBusy,
}: {
  product: Detail;
  variantId: string;
  onSaved: () => void;
  onStale: () => void;
  onClose: () => void;
  onBusy?: (busy: boolean) => void;
}) {
  const { refresh } = useSession();
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The request whose answer was lost: "Try again" sends exactly it.
  const [lost, setLost] = useState<ShortageClearBody | null>(null);
  const variant = product.variants.find((v) => v.id === variantId);
  const short = variant && shortText(variant.short, product.unitName, product.pieceUnitName);
  if (!variant || !short) return null;
  const label = variantLabel(variant.optionValues);

  const send = async () => {
    if (busy) return;
    const body = lost ?? { requestKey: crypto.randomUUID(), variantId, notes: notes.trim(), seen: variant.short };
    setBusy(true);
    onBusy?.(true);
    setError(null);
    try {
      await api("POST", "/stock/shortage/clear", body);
      setLost(null);
      onBusy?.(false);
      toast("Count corrected", "success");
      onSaved();
    } catch (failure) {
      onBusy?.(false);
      const unknown = lostAnswer(failure) || (failure instanceof ApiError && failure.code === "BUSY");
      setLost(unknown ? body : null);
      setError(unknown ? LOST : messageOf(failure));
      if (failure instanceof ApiError && failure.code === "STOCK_CHANGED") onStale();
      else onRefused(failure, refresh);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3 rounded-xl border border-line bg-surface p-3.5">
      <p className="text-[14px] font-semibold text-ink [overflow-wrap:anywhere]">{`${label ? `${label}: ` : ""}${short} sold without stock`}</p>
      <p className="text-[13px] text-ink-muted">If the count in Vyom was simply wrong, clear the shortage. What is in stock stays as it is.</p>
      <div>
        <label htmlFor={`short-notes-${variantId}`} className={labelClass}>
          Notes (optional)
        </label>
        <input id={`short-notes-${variantId}`} value={notes} maxLength={200} readOnly={busy || lost !== null} onChange={(e) => setNotes(e.target.value)} className={inputClass} />
      </div>
      {error !== null && (
        <p role="alert" className="rounded-xl border border-danger bg-danger-bg px-3.5 py-2.5 text-[14px] font-semibold text-ink">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2.5">
        <button type="button" aria-disabled={busy} onClick={() => void send()} className={`${primaryButton} flex-1 aria-disabled:opacity-60`}>
          {busy && <Loader2 size={16} className="animate-spin" aria-hidden />}
          {lost !== null ? "Try again" : "Clear the shortage"}
        </button>
        <button type="button" data-modal-initial onClick={onClose} disabled={busy} className={`${secondaryButton} flex-1`}>
          Cancel
        </button>
      </div>
    </div>
  );
}

// The same from the stock list, for each variant of the product that is short.
export function CorrectCountModal({ productId, onClose, onDone }: { productId: string; onClose: () => void; onDone: () => void }) {
  const [product, setProduct] = useState<Detail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api<Detail>("GET", `/products/${productId}`).then(
      (next) => {
        setProduct(next);
        setError(null);
      },
      (failed: unknown) => setError(messageOf(failed)),
    );
  }, [productId, attempt]);

  // Whatever happened, a lost answer included, the list is read again.
  const close = () => {
    onDone();
    onClose();
  };
  const short = product?.variants.filter((v) => shortText(v.short, product.unitName, product.pieceUnitName)) ?? [];

  return (
    <Modal title={product ? `Correct the count: ${product.name}` : "Correct the count"} onClose={close} busy={busy}>
      {error !== null && (
        <div className="mb-3 flex flex-wrap items-center gap-3">
          <p role="alert" className="text-[14px] font-semibold text-ink">
            {error}
          </p>
          <button type="button" onClick={() => setAttempt((n) => n + 1)} className={secondaryButton}>
            Try again
          </button>
        </div>
      )}
      {product === null && error === null && (
        <p className="flex items-center gap-2 text-[14px] text-ink-muted">
          <Loader2 size={16} className="animate-spin" aria-hidden /> Loading…
        </p>
      )}
      {product !== null && short.length === 0 && <p className="text-[14px] text-ink">Nothing is sold without stock now.</p>}
      <div className="space-y-3">
        {product !== null &&
          short.map((v) => (
            <CorrectCountPanel
              key={v.id}
              product={product}
              variantId={v.id}
              onSaved={short.length === 1 ? close : () => setAttempt((n) => n + 1)}
              onStale={() => setAttempt((n) => n + 1)}
              onClose={close}
              onBusy={setBusy}
            />
          ))}
      </div>
    </Modal>
  );
}
