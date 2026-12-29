"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import type { z } from "zod";
import { PutBack, type Used } from "./PutBack.tsx";
import { secondaryButton } from "@/components/feature/settings/Field.tsx";
import { api, messageOf } from "@/lib/api.ts";
import { moneyText } from "@/lib/money.ts";
import type { historyResponse, movementRow } from "@/shared/product-schemas.ts";
import { formatQty, parseQty } from "@/shared/decimal.ts";

type Page = z.infer<typeof historyResponse>;
type Movement = z.infer<typeof movementRow>;

const TYPE: Record<Movement["type"], string> = {
  opening: "Opening stock",
  in: "Stock in",
  out: "Stock out",
  write_off: "Written off",
  expiry_change: "Expiry date changed",
  sale: "Sold",
  sale_cancel: "Bill cancelled",
  sale_return: "Returned",
  count: "Count corrected",
  used: "Used",
  used_back: "Put back",
};

const dayText = (date: string) => new Date(`${date}T00:00:00Z`).toLocaleDateString("en-IN", { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" });
const DATE_PAIR = /^(\d{4}-\d{2}-\d{2}|no date) to (\d{4}-\d{2}-\d{2}|no date)$/;
// "2026-12-27 to no date" as "27 Dec 2026 → no date". Other text is shown as sent.
const changeText = (notes: string) => {
  const m = DATE_PAIR.exec(notes);
  if (!m) return notes;
  const from = m[1] === "no date" ? "No date" : dayText(m[1]!);
  return `${from} → ${m[2] === "no date" ? m[2] : dayText(m[2]!)}`;
};
// The variant alone: "Running shoe (6, Black)" is "6 / Black". A product without options has no variant text.
const variantOnly = (label: string, product: string) => {
  if (label === product) return "";
  return label.startsWith(`${product} (`) && label.endsWith(")") ? label.slice(product.length + 2, -1).split(", ").join(" / ") : label;
};

// Every movement of the product in the active branch, newest first. Load more asks for the page after the last row.
// `reloadKey` changes when a batch changed, so the list fetches again.
export function HistoryList({
  productId,
  productName,
  unit,
  pieceUnit,
  currency,
  timezone,
  reloadKey,
  putBack = false,
  onChanged,
}: {
  productId: string;
  productName: string;
  unit: string;
  pieceUnit: string | null;
  currency: string;
  timezone: string;
  reloadKey: number;
  /** A use can be put back from here. */
  putBack?: boolean;
  onChanged?: () => void;
}) {
  const [items, setItems] = useState<Movement[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [attempt, setAttempt] = useState(0);
  const [putting, setPutting] = useState<Used | null>(null);
  const afterPutBack = useRef(false);
  // The button that opened Put back goes with what was put back, once the new rows are here.
  useEffect(() => {
    if (afterPutBack.current && document.activeElement === document.body) headingRef.current?.focus();
    afterPutBack.current = false;
  }, [items]);
  const when = new Intl.DateTimeFormat("en-IN", { timeZone: timezone, dateStyle: "medium", timeStyle: "short" });

  useEffect(() => {
    api<Page>("GET", `/products/${productId}/history`).then(
      (page) => {
        setItems(page.items);
        setNext(page.next);
      },
      (failed: unknown) => setError(messageOf(failed)),
    );
  }, [productId, reloadKey, attempt]);

  const loadMore = () => {
    if (busy || next === null) return;
    setBusy(true);
    setError(null);
    api<Page>("GET", `/products/${productId}/history?${new URLSearchParams({ before: next })}`).then(
      (page) => {
        setItems((rows) => [...(rows ?? []), ...page.items]);
        setNext(page.next);
        setBusy(false);
        // The button is gone after the last page, so focus moves to the list's heading rather than to the page.
        if (page.next === null) headingRef.current?.focus();
      },
      (failed: unknown) => {
        setError(messageOf(failed));
        setBusy(false);
      },
    );
  };

  const sign = (m: Movement) => {
    if (m.type === "expiry_change") return "";
    return m.type === "out" || m.type === "write_off" || m.type === "sale" || m.type === "used" ? "−" : "+";
  };

  return (
    <section aria-labelledby="history-title" className="space-y-3">
      <h3 id="history-title" ref={headingRef} tabIndex={-1} className="text-[15px] font-semibold text-ink focus:outline-none">
        History
      </h3>
      {error !== null && (
        <div className="flex flex-wrap items-center gap-3">
          <p role="alert" className="text-[14px] font-semibold text-ink">
            {error}
          </p>
          <button
            type="button"
            onClick={() => {
              setError(null);
              setAttempt((n) => n + 1);
            }}
            className={secondaryButton}
          >
            Try again
          </button>
        </div>
      )}
      {items === null && error === null && (
        <p className="flex items-center gap-2 text-[14px] text-ink-muted">
          <Loader2 size={16} className="animate-spin" aria-hidden /> Loading…
        </p>
      )}
      {items !== null && items.length === 0 && <p className="text-[14px] text-ink-muted">No stock movements yet.</p>}
      {items !== null && items.length > 0 && (
        <ul className="divide-y divide-line-soft">
          {items.map((m) => (
            <li key={m.id} className="space-y-1 py-2.5">
              <p className="flex flex-wrap items-baseline gap-x-2 text-[14px] font-semibold text-ink">
                <span>{TYPE[m.type]}</span>
                {m.type !== "expiry_change" && (
                  <span className="num">
                    {sign(m)}
                    {formatQty(parseQty(m.qty))} {m.unitName ?? (m.inPieces && pieceUnit !== null ? pieceUnit : unit)}
                  </span>
                )}
                {m.isLoss && <span className="rounded-full bg-warn-bg px-2 py-0.5 text-[12px] text-warn">Loss</span>}
              </p>
              {variantOnly(m.variantLabel, productName) !== "" && <p className="text-[13px] text-ink-muted [overflow-wrap:anywhere]">{variantOnly(m.variantLabel, productName)}</p>}
              <p className="text-[13px] text-ink-muted [overflow-wrap:anywhere]">
                <time dateTime={m.createdAt}>{when.format(new Date(m.createdAt))}</time> · by {m.actorName}
              </p>
              {/* A returned movement carries the return's number, not the bill's. */}
              {m.billNumber !== null && <p className="text-[13px] text-ink-muted [overflow-wrap:anywhere]">{`${m.type === "sale_return" ? "Return" : "Bill"} ${m.billNumber}`}</p>}
              {m.reason !== null && <p className="text-[13px] text-ink-muted [overflow-wrap:anywhere]">Reason: {m.reason}</p>}
              {m.lossValue !== undefined && <p className="num text-[13px] text-ink-muted">Loss value {moneyText(m.lossValue, currency)}</p>}
              {m.source !== "" && <p className="text-[13px] text-ink-muted [overflow-wrap:anywhere]">From: {m.source}</p>}
              {m.type === "expiry_change" ? (
                <p className="text-[13px] text-ink-muted [overflow-wrap:anywhere]">{changeText(m.notes)}</p>
              ) : (
                m.notes !== "" && <p className="text-[13px] text-ink-muted [overflow-wrap:anywhere]">{m.notes}</p>
              )}
              {putBack && m.type === "used" && m.left !== null && parseQty(m.left) > 0n && (
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <p className="num text-[13px] text-ink">{`${m.left} ${m.unitName} can still be put back`}</p>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.currentTarget.focus();
                      setPutting({ id: m.id, name: m.variantLabel, left: m.left!, unit: m.unitName! });
                    }}
                    className={secondaryButton}
                  >
                    Put back
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {next !== null && (
        <button type="button" onClick={loadMore} aria-disabled={busy} className={`${secondaryButton} aria-disabled:opacity-60`}>
          {busy && <Loader2 size={16} className="animate-spin" aria-hidden />}
          Load more
        </button>
      )}
      {putting !== null && (
        <PutBack
          used={putting}
          onClose={(sent) => {
            setPutting(null);
            if (!sent) return;
            afterPutBack.current = true;
            onChanged?.();
          }}
        />
      )}
    </section>
  );
}
