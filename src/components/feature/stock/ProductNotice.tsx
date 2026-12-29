"use client";

import { useState, type RefObject } from "react";
import { partTitle, FieldNotes, primaryButton, secondaryButton } from "@/components/feature/settings/Field.tsx";
import { addBack, isTable, removedRows, rowName, sentRows, willDelete, MAX_ROWS, type Model } from "@/lib/product-model.ts";

export type Notice = { tone: "alert" | "status"; text: string } | null;
export type Question = { text: string; stay: string; go: string; run: () => void } | null;

export const FULL = "A product can have up to 100 variants.";

// Every stored combination the save would delete, whatever made it so. Those the person removed can be added back.
export function WillBeDeleted({ model, frozen, onAddBack }: { model: Model; frozen: boolean; onAddBack: (rowKey: string) => void }) {
  const [full, setFull] = useState(false);
  const rows = willDelete(model);
  if (rows.length === 0) return null;
  const restorable = new Set(removedRows(model).map((r) => r.key));
  return (
    <section aria-labelledby="deleted-title" className="space-y-2 rounded-xl border border-line bg-surface p-3.5">
      <h3 id="deleted-title" className={`mb-2 ${partTitle}`}>
        Will be deleted when you save
      </h3>
      <ul className="space-y-2">
        {rows.map((r) => {
          const name = rowName(model, r);
          return (
            <li key={r.key} className="flex min-w-0 flex-wrap items-center justify-between gap-2 text-[14px] text-ink">
              <span className="min-w-0 [overflow-wrap:anywhere]">{r.inStock ? `${name} (has stock)` : name}</span>
              {isTable(model) && restorable.has(r.key) && (
                <button type="button" aria-label={`Add back ${name}`} aria-disabled={frozen || undefined} onClick={() => {
                  setFull(addBack(model, r.key) === model);
                  onAddBack(r.key);
                }} className={secondaryButton}>
                  Add back
                </button>
              )}
            </li>
          );
        })}
      </ul>
      {rows.some((r) => r.inStock) && <p className="text-[14px] font-semibold text-ink">Take out the stock first.</p>}
      {full && sentRows(model).length >= MAX_ROWS && <FieldNotes id="deleted" error={FULL} />}
    </section>
  );
}

// What the last step said or asks, with the buttons that act on it. It sits above the form's buttons and takes focus when shown.
export function ProductNotice({
  notice,
  action,
  question,
  noticeRef,
  questionRef,
  onStay,
}: {
  notice: Notice;
  action: { label: string; run: () => void } | null;
  question: Question;
  noticeRef: RefObject<HTMLParagraphElement | null>;
  questionRef: RefObject<HTMLDivElement | null>;
  onStay: () => void;
}) {
  return (
    <>
      {notice !== null && (
        <p
          ref={noticeRef}
          tabIndex={-1}
          role={notice.tone === "alert" ? "alert" : "status"}
          className={`rounded-xl border px-3.5 py-2.5 text-[14px] font-semibold text-ink [overflow-wrap:anywhere] focus:outline-none ${notice.tone === "alert" ? "border-danger bg-danger-bg" : "border-line bg-surface"}`}
        >
          {notice.text}
        </p>
      )}
      {action !== null && (
        <div>
          <button type="button" onClick={action.run} className={secondaryButton}>
            {action.label}
          </button>
        </div>
      )}
      {question !== null && (
        <div ref={questionRef} tabIndex={-1} role="alert" className="space-y-3 rounded-xl border border-line bg-surface p-3.5 focus:outline-none">
          <p className="text-[14px] font-semibold text-ink [overflow-wrap:anywhere]">{question.text}</p>
          <div className="flex gap-2.5">
            <button type="button" onClick={onStay} className={`${secondaryButton} flex-1`}>
              {question.stay}
            </button>
            <button type="button" onClick={question.run} className={`${primaryButton} flex-1`}>
              {question.go}
            </button>
          </div>
        </div>
      )}
    </>
  );
}
