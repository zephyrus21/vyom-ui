"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import type { z } from "zod";
import { TextField, primaryButton, secondaryButton } from "@/components/feature/settings/Field.tsx";
import { api, ApiError, messageOf } from "@/lib/api.ts";
import { toast } from "@/lib/ui-store.ts";
import { lostAnswer, variantLabel } from "@/lib/stock-form.ts";
import { expiryStatus, stockText } from "@/shared/stock-rules.ts";
import type { batchesResponse, batchRow } from "@/shared/product-schemas.ts";
import type { Detail } from "./StockMovementFields.tsx";

type Batch = z.infer<typeof batchRow>;
type Panel = { kind: "date" | "off"; batch: Batch } | null;

const MOVED = "The stock changed meanwhile. The batches have been reloaded.";
const MAYBE = "The connection dropped, so this may have been saved. The batches have been reloaded.";
const dayText = (date: string) => new Date(`${date}T00:00:00Z`).toLocaleDateString("en-IN", { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" });

// The batches of the product in the active branch. A date can be changed, and a batch written off, when the person may.
// A batch that moved or vanished meanwhile tells the person, and the list is read again.
export function BatchList({
  product,
  today,
  canExpiry,
  onChanged,
  onBusy,
  reloadKey,
}: {
  product: Detail;
  today: string;
  canExpiry: boolean;
  onChanged: () => void;
  onBusy?: (busy: boolean) => void;
  /** Changes when the stock was changed elsewhere, so the list is read again. */
  reloadKey?: number;
}) {
  const [batches, setBatches] = useState<Batch[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reads, setReads] = useState(0);
  const [panel, setPanel] = useState<Panel>(null);
  // The button that opened the row's form or question, for the focus to return to.
  const opener = useRef<HTMLButtonElement>(null);
  const inFlight = useRef(false);
  const [date, setDate] = useState("");
  const [noDate, setNoDate] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [dateProblem, setDateProblem] = useState<string | null>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    api<z.infer<typeof batchesResponse>>("GET", `/products/${product.id}/batches`).then(
      (page) => {
        setBatches(page.items);
        setError(null);
      },
      (failed: unknown) => setError(messageOf(failed)),
    );
  }, [product.id, reads, reloadKey]);

  const label = (variantId: string) => {
    const v = product.variants.find((x) => x.id === variantId);
    return v && v.optionValues.length > 0 ? variantLabel(v.optionValues) : product.name;
  };
  const dateOf = (b: Batch) => (b.expiryDate === null ? "with no date" : dayText(b.expiryDate));

  // Two piles of one variant with the same date look alike: each also says when it came.
  const cameText = (b: Batch) => (batches!.some((x) => x.id !== b.id && x.variantId === b.variantId && x.expiryDate === b.expiryDate) ? ` that came ${dayText(b.cameOn)}` : "");

  const open = (kind: "date" | "off", batch: Batch, from: HTMLButtonElement) => {
    opener.current = from;
    setDateProblem(null);
    setPanel({ kind, batch });
    setDate(batch.expiryDate ?? "");
    setNoDate(batch.expiryDate === null);
    setProblem(null);
  };
  const close = () => {
    setPanel(null);
    opener.current?.focus();
  };

  // The stock behind the dialog and the batches are read again; focus stays in this section.
  const settled = () => {
    setPanel(null);
    onChanged();
    setReads((n) => n + 1);
    headingRef.current?.focus();
  };

  // One change. A lost answer may have been saved, and a batch that moved or vanished is said so; a date's refusal stands
  // beside the date, and anything else at the top of the list.
  const run = async (call: () => Promise<unknown>, done: string) => {
    // A ref, because two presses can come before the screen is drawn again.
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    onBusy?.(true);
    setProblem(null);
    setDateProblem(null);
    const onDate = panel?.kind === "date";
    try {
      await call();
      toast(done, "success");
      settled();
    } catch (failed) {
      if (lostAnswer(failed)) {
        setProblem(MAYBE);
        settled();
      } else if (failed instanceof ApiError && (failed.code === "STOCK_CHANGED" || failed.code === "NOT_FOUND")) {
        setProblem(MOVED);
        settled();
      } else if (onDate) {
        setDateProblem(messageOf(failed));
      } else {
        setProblem(messageOf(failed));
      }
    } finally {
      inFlight.current = false;
      setBusy(false);
      onBusy?.(false);
    }
  };

  // A date that is the same as the batch's own sends nothing.
  const changeDate = (batch: Batch) => {
    if (noDate ? batch.expiryDate === null : date === (batch.expiryDate ?? "")) return close();
    void run(() => api<null>("PATCH", `/stock/batches/${batch.id}`, { version: batch.version, expiryDate: noDate ? null : date }), "Expiry date changed");
  };

  const writeOff = (batch: Batch) => void run(() => api<null>("POST", `/stock/batches/${batch.id}/write-off`, { version: batch.version }), "Written off");

  return (
    <section aria-labelledby="batches-title" className="space-y-3">
      <h3 id="batches-title" ref={headingRef} tabIndex={-1} className="text-[15px] font-semibold text-ink focus:outline-none">
        Batches
      </h3>
      {problem !== null && (
        <p role="alert" className="rounded-xl border border-danger bg-danger-bg px-3.5 py-2.5 text-[14px] font-semibold text-ink">
          {problem}
        </p>
      )}
      {error !== null && (
        <div className="flex flex-wrap items-center gap-3">
          <p role="alert" className="text-[14px] font-semibold text-ink">
            {error}
          </p>
          <button type="button" onClick={() => setReads((n) => n + 1)} className={secondaryButton}>
            Try again
          </button>
        </div>
      )}
      {batches === null && error === null && (
        <p className="flex items-center gap-2 text-[14px] text-ink-muted">
          <Loader2 size={16} className="animate-spin" aria-hidden /> Loading…
        </p>
      )}
      {batches !== null && batches.length === 0 && <p className="text-[14px] text-ink-muted">Nothing in stock in this branch.</p>}
      {batches !== null && batches.length > 0 && (
        <ul className="divide-y divide-line-soft">
          {batches.map((b) => {
            const expired = expiryStatus(b.expiryDate, product.tracksExpiry, today, 0) === "expired";
            return (
              <li key={b.id} className="space-y-3 py-2.5">
                <div className="space-y-1">
                  <p className="text-[14px] font-semibold text-ink [overflow-wrap:anywhere]">{label(b.variantId)}</p>
                  <p className="num text-[14px] text-ink">{stockText({ packs: b.packs, loose: b.loose }, product.unitName, product.pieceUnitName)}</p>
                  <p className="text-[13px] text-ink-muted">
                    {b.expiryDate === null ? "No expiry date" : `Expires ${dateOf(b)}`}
                    {cameText(b) !== "" && ` · came ${dayText(b.cameOn)}`}
                    {expired && <span className="ml-2 rounded-full bg-danger-bg px-2 py-0.5 font-bold text-danger">Expired</span>}
                  </p>
                </div>
                {canExpiry && (
                  <div className="flex flex-wrap gap-2">
                    <button type="button" onClick={(e) => open("date", b, e.currentTarget)} className={secondaryButton}>
                      Change date
                    </button>
                    <button type="button" onClick={(e) => open("off", b, e.currentTarget)} className={secondaryButton}>
                      Write off
                    </button>
                  </div>
                )}
                {canExpiry && panel?.batch.id === b.id && panel.kind === "date" && (
                  <div className="space-y-3 rounded-xl border border-line bg-surface p-3.5">
                    {!noDate && <TextField id={`date-${b.id}`} type="date" label="New expiry date" value={date} onChange={setDate} error={dateProblem ?? undefined} />}
                    <label className="flex min-h-11 items-center gap-3 text-[15px] font-semibold text-ink">
                      <input type="checkbox" checked={noDate} onChange={(e) => setNoDate(e.target.checked)} className="h-5 w-5" />
                      No expiry date
                    </label>
                    <div className="flex gap-2.5">
                      <button type="button" onClick={close} className={`${secondaryButton} flex-1`}>
                        Cancel
                      </button>
                      <button type="button" onClick={() => changeDate(b)} aria-disabled={busy} className={`${primaryButton} flex-1 aria-disabled:opacity-60`}>
                        Save date
                      </button>
                    </div>
                  </div>
                )}
                {canExpiry && panel?.batch.id === b.id && panel.kind === "off" && (
                  <div className="space-y-3 rounded-xl border border-line bg-surface p-3.5">
                    <p className="text-[14px] font-semibold text-ink [overflow-wrap:anywhere]">
                      {b.expiryDate === null
                        ? `Write off ${stockText({ packs: b.packs, loose: b.loose }, product.unitName, product.pieceUnitName)} from the batch with no expiry date${cameText(b)}? It counts as a loss.`
                        : `Write off ${stockText({ packs: b.packs, loose: b.loose }, product.unitName, product.pieceUnitName)} from the batch that expires ${dayText(b.expiryDate)}${cameText(b)}? It counts as a loss.`}
                    </p>
                    <div className="flex gap-2.5">
                      {/* The safe choice gets focus, so a keyboard user confirms or keeps the batch on purpose. */}
                      <button autoFocus type="button" onClick={close} className={`${secondaryButton} flex-1`}>
                        Keep it
                      </button>
                      <button type="button" onClick={() => writeOff(b)} aria-disabled={busy} className={`${primaryButton} flex-1 aria-disabled:opacity-60`}>
                        Yes, write off
                      </button>
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
