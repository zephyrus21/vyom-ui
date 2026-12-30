"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { Loader2 } from "lucide-react";
import type { z } from "zod";
import { inputClass, labelClass, secondaryButton } from "@/components/feature/settings/Field.tsx";
import { api, messageOf } from "@/lib/api.ts";
import { looksLikeBarcode, variantLabel } from "@/lib/stock-form.ts";
import { hasPermission, type Access } from "@/shared/permissions.ts";
import type { productListResponse, productRow } from "@/shared/product-schemas.ts";
import { stockText } from "@/shared/stock-rules.ts";
import { CameraButton } from "./CameraButton.tsx";

type Row = z.infer<typeof productRow>;
type Query = { text: string; nonce: number };
const SEARCH_WAIT_MS = 250;

// Which products are asked for: goods for sale, what is for own use, or both, as a purchase holds both.
export type Use = "sale" | "own" | "both";

// Who may see what is for own use searches it too, on a purchase.
export function purchaseUse(who: Access): Use {
  if (!hasPermission(who, "consumables.view")) return "sale";
  return hasPermission(who, "stock.view") ? "both" : "own";
}

// The API answers one use at a time.
export async function findProducts(params: Record<string, string>, use: Use): Promise<Row[]> {
  const uses = use === "both" ? ["sale", "own"] : [use];
  const pages = await Promise.all(
    uses.map((u) => api<z.infer<typeof productListResponse>>("GET", `/products?${new URLSearchParams({ ...params, ...(u === "own" && { use: u }) })}`)),
  );
  if (pages.length === 1) return pages[0]!.items;
  // A product marked between the two requests is in both: once is enough.
  return [...new Map(pages.flatMap((p) => p.items).map((row) => [row.id, row])).values()];
}

// The variant that was scanned, else the first three.
const variantsShown = (row: Row, text: string) => {
  const scanned = row.variants.filter((v) => v.barcode !== "" && v.barcode === text);
  return scanned.length > 0 ? scanned : row.variants.slice(0, 3);
};

// "6: 1 pcs in stock · Barcode SIX-1": one line per variant, with the barcode that was scanned.
const stockLine = (row: Row, v: Row["variants"][number], scanned: string) => {
  const label = v.optionValues.length > 0 ? `${variantLabel(v.optionValues)}: ` : "";
  const code = v.barcode !== "" && v.barcode === scanned ? ` · Barcode ${v.barcode}` : "";
  return `${label}${stockText(v.stock, row.unitName, row.pieceUnitName)} in stock${code}`;
};

// Where the picker starts: the last pick (selected, so the next scan replaces it), a scan to search at once, or the
// first half of a scan whose rest is still coming.
export type PickerStart = { text: string; mode: "keep" | "search" | "typing" };

// Finds a product by name or barcode for a stock form. It searches like the stock screen: a pause in typing, Enter searches
// at once, and only the newest search is shown. Enter with exactly one barcode match chooses that product and its variant.
// The box takes focus when it opens. `onNewInput` says that the person has moved on from what was chosen before.
export function ProductPicker({
  onChoose,
  onNewInput,
  start,
  use = "sale",
  onNew,
}: {
  onChoose: (row: Row, variantId: string | null, text: string) => void;
  onNewInput?: () => void;
  start?: PickerStart;
  use?: Use;
  /** Makes a new product with a barcode that no product has. */
  onNew?: (barcode: string) => void;
}) {
  const inputId = useId();
  const hintId = `${inputId}-hint`;
  const inputRef = useRef<HTMLInputElement>(null);
  const [typed, setTyped] = useState(start?.text ?? "");
  const [first] = useState<Query>(() => ({ text: start?.mode === "search" ? start.text : "", nonce: 0 }));
  const [query, setQuery] = useState<Query>(first);
  const [answer, setAnswer] = useState<{ query: Query; items: Row[] } | null>(null);
  const [failure, setFailure] = useState<{ query: Query; message: string } | null>(null);
  // The search whose answer may choose: the last Enter's, until something else is typed or chosen.
  const chooser = useRef<Query | null>(start?.mode === "search" ? first : null);

  useEffect(() => {
    const box = inputRef.current!;
    box.focus();
    // Half a scan: the caret goes to its end, so the rest is added to it. Otherwise the next scan replaces the text.
    if (start?.mode === "typing") box.setSelectionRange(box.value.length, box.value.length);
    else box.select();
    // Only where it starts.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => setQuery((q) => (q.text === typed.trim() ? q : { ...q, text: typed.trim() })), SEARCH_WAIT_MS);
    return () => clearTimeout(timer);
  }, [typed]);

  useEffect(() => {
    if (query.text === "") return;
    let newest = true;
    findProducts({ search: query.text, sort: "name", offset: "0" }, use).then(
      (items) => {
        if (!newest) return;
        setAnswer({ query, items });
        setFailure(null);
        if (chooser.current !== query) return;
        // A barcode that matches one product exactly chooses it, with the variant that has it.
        const matches = items.filter((row) => row.matchedBarcode && row.countsStock);
        if (matches.length !== 1) return;
        const variant = matches[0].variants.find((v) => v.barcode === query.text);
        onChoose(matches[0], variant?.id ?? null, query.text);
      },
      (failed: unknown) => {
        if (newest) setFailure({ query, message: messageOf(failed) });
      },
    );
    return () => {
      newest = false;
    };
    // onChoose is read from the render that started the search.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query]);

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== "Enter") return;
    event.preventDefault();
    event.currentTarget.select();
    searchNow(typed.trim());
  };
  const searchNow = (text: string) => {
    if (text === "") return;
    const next = { text, nonce: query.nonce + 1 };
    chooser.current = next;
    setQuery(next);
  };

  // Only the answer to the newest text is shown: an older one, or a failure, leaves the list empty.
  const current = answer !== null && answer.query === query ? answer : null;
  const failed = failure !== null && failure.query === query ? failure.message : null;
  const shown = failed === null ? current : null;
  const loading = query.text !== "" && shown === null && failed === null;

  return (
    <div className="min-w-0">
      <label htmlFor={inputId} className={labelClass}>
        Product or barcode
      </label>
      <div className="relative">
        <input
          ref={inputRef}
          id={inputId}
          type="search"
          value={typed}
          onChange={(event) => {
            chooser.current = null;
            onNewInput?.();
            setTyped(event.target.value);
          }}
          onKeyDown={onKeyDown}
          maxLength={120}
          autoComplete="off"
          aria-describedby={hintId}
          className={`${inputClass} w-full pr-14!`}
        />
        <CameraButton
          onCode={(code) => {
            onNewInput?.();
            setTyped(code);
            searchNow(code);
          }}
        />
      </div>
      <p id={hintId} className="mt-1.5 text-[13px] text-ink-muted">
        Type a name, or scan a barcode.
      </p>
      {loading && (
        <p className="mt-2 flex items-center gap-2 text-[14px] text-ink-muted">
          <Loader2 size={16} className="animate-spin" aria-hidden /> Searching…
        </p>
      )}
      {failed !== null && (
        <p role="alert" className="mt-2 text-[14px] font-semibold text-ink">
          {failed}
        </p>
      )}
      {shown !== null && shown.items.length === 0 && <p className="mt-2 text-[14px] text-ink-muted">No products match.</p>}
      {shown !== null && shown.items.length === 0 && onNew && looksLikeBarcode(query.text) && (
        <button type="button" onClick={(e) => (e.currentTarget.focus(), onNew(query.text))} className={`${secondaryButton} mt-2`}>
          New product with this barcode
        </button>
      )}
      {shown !== null && shown.items.length > 0 && (
        <ul className="mt-2 divide-y divide-line-soft rounded-xl border border-line bg-panel">
          {shown.items.map((row) => !row.countsStock ? (
            <li key={row.id} className="px-3.5 py-2">
              <span className="block text-[15px] font-bold text-ink [overflow-wrap:anywhere]">{row.name}</span>
              <span className="block text-[13px] text-ink-muted">{"Stock isn't counted"}</span>
            </li>
          ) : (
            <li key={row.id}>
              <button
                type="button"
                onClick={() => {
                  chooser.current = null;
                  // The box keeps the focus while the product loads, so a scan made now is not lost.
                  inputRef.current?.focus();
                  inputRef.current?.select();
                  onChoose(row, null, query.text);
                }}
                className="flex min-h-11 w-full flex-col justify-center px-3.5 py-2 text-left"
              >
                <span className="text-[15px] font-bold text-ink [overflow-wrap:anywhere]">{row.name}</span>
                <span className="text-[13px] text-ink-muted [overflow-wrap:anywhere]">{[use === "both" && row.ownUse ? "For own use" : null, row.categoryName ?? "No category"].filter(Boolean).join(" · ")}</span>
                {variantsShown(row, query.text).map((v) => (
                  <span key={v.id} className="text-[13px] font-semibold text-ink [overflow-wrap:anywhere]">
                    {stockLine(row, v, query.text)}
                  </span>
                ))}
                {row.variants.length > 3 && variantsShown(row, query.text).every((v) => v.barcode !== query.text) && (
                  <span className="text-[13px] text-ink-muted">{`and ${row.variants.length - 3} more`}</span>
                )}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
