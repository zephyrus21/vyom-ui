"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import type { z } from "zod";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { primaryButton, secondaryButton } from "@/components/feature/settings/Field.tsx";
import { Modal } from "@/components/ui/Modal.tsx";
import { ApiError, api, messageOf, sessionHasEnded } from "@/lib/api.ts";
import { useBranch } from "@/lib/branch-store.ts";
import { hasPermission } from "@/shared/permissions.ts";
import { importPreview } from "@/shared/product-schemas.ts";

type Preview = z.infer<typeof importPreview>;
type Result = { products: number; variants: number };
type Chosen = { name: string; bytes: ArrayBuffer };
type Notice = { message: string; retry: boolean };

// The API's limit for a file. Refused here, before anything is sent.
const MAX_BYTES = 1_000_000;
const TEMPLATE_NAME = "product-import-template.csv";
const LOST = "The connection dropped, so the import may or may not have finished. Press Try again. Nothing will be added twice.";
const UNREADABLE = "We couldn't read that file. Choose it again.";
const NO_TEMPLATE = "The template could not be downloaded. Please try again.";
const CLOSED = "This branch is closed. Choose another branch, or ask the owner to open it.";
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const tooBig = (bytes: number) =>
  `This file is ${(Math.ceil(bytes / 100_000) / 10).toFixed(1)} MB. The limit is 1 MB, so split it into smaller files and import each one.`;
// The answer was lost on the way back: a dropped connection, or a gateway that gave up.
const lost = (error: unknown) => error instanceof ApiError && (error.status === 0 || error.status === 502 || error.status === 504);
const csvOf = (file: Chosen) => new Blob([file.bytes], { type: "text/csv" });
// Only an answer that may change on a second try gets Try again. A file that is not UTF-8, has too many rows or wrong headings
// gets Choose another file alone.
const repeatable = (error: unknown) => lost(error) || (error instanceof ApiError && (error.code === "BUSY" || error.status >= 500));

// Imports products from a CSV file in three steps: choose, preview, result. The file is read once, when it is chosen; the preview
// and the import both send those bytes. The API reads the CSV; this screen only shows what it says.
export function ImportModal({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const { me } = useSession();
  const activeBranchId = useBranch((state) => state.activeBranchId);
  const branch = me.branches.find((b) => b.id === activeBranchId);
  const closed = branch !== undefined && !branch.isOpen && me.user.role !== "Owner";
  const canStockIn = hasPermission(me.user, "stock.in") || hasPermission(me.user, "consumables.issue");

  const inputRef = useRef<HTMLInputElement>(null);
  const doneRef = useRef<HTMLButtonElement>(null);
  // Where focus goes when the button under it goes away: the alert that replaces it, or the status line.
  const statusRef = useRef<HTMLParagraphElement>(null);
  const failureRef = useRef<HTMLParagraphElement>(null);
  const previewFailureRef = useRef<HTMLParagraphElement>(null);
  const [chosen, setChosenState] = useState<Chosen | null>(null);
  // The same file, for the branch subscription below, which cannot read state.
  const chosenNow = useRef<Chosen | null>(null);
  const setChosen = (next: Chosen | null) => {
    chosenNow.current = next;
    setChosenState(next);
  };
  const [pickError, setPickError] = useState<string | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [checking, setChecking] = useState(false);
  const [previewFailure, setPreviewFailure] = useState<Notice | null>(null);
  const [importing, setImporting] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  // Try again is on the page from the first lost answer or BUSY until the import ends, sending or not.
  const [retryable, setRetryable] = useState(false);
  // The import may have been saved although its answer was lost: the list is reloaded when the dialog closes.
  const [lostAnswer, setLostAnswer] = useState(false);
  const [done, setDone] = useState<Result | null>(null);
  const [templateError, setTemplateError] = useState<string | null>(null);
  // Each preview and each file gets a number; only the newest one's answer is kept.
  const newest = useRef(0);
  const generation = useRef(0);
  const inFlight = useRef(false);
  // The key of the file and branch in use. A new file or a new branch gets a new key; a retry keeps it.
  const keyRef = useRef<{ file: Chosen; branchId: string | null; key: string } | null>(null);

  const check = useCallback((file: Chosen) => {
    const run = ++newest.current;
    setChecking(true);
    setPreview(null);
    setPreviewFailure(null);
    setFailure(null);
    api<Preview>("POST", "/products/import/preview", csvOf(file)).then(
      (data) => {
        if (run === newest.current) setPreview(data);
      },
      (error: unknown) => {
        if (run === newest.current) setPreviewFailure({ message: messageOf(error), retry: repeatable(error) });
      },
    ).finally(() => {
      if (run === newest.current) setChecking(false);
    });
  }, []);

  // A preview answers for the branch it was run in, so a change of branch runs it again.
  useEffect(
    () =>
      useBranch.subscribe((state, before) => {
        if (state.activeBranchId !== before.activeBranchId && chosenNow.current !== null) check(chosenNow.current);
      }),
    [check],
  );

  // While the import runs the page cannot be left by accident, unless the session has ended and the page is reloading anyway.
  useEffect(() => {
    if (!importing) return;
    const warn = (event: BeforeUnloadEvent) => {
      if (sessionHasEnded()) return;
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [importing]);

  // Done gets the focus when the result appears.
  useEffect(() => {
    if (done !== null) doneRef.current?.focus();
  }, [done]);
  // A new alert takes the focus, so it is read and the keyboard is not left on a button that went away.
  useEffect(() => {
    if (failure !== null) failureRef.current?.focus();
  }, [failure]);
  useEffect(() => {
    if (previewFailure !== null) previewFailureRef.current?.focus();
  }, [previewFailure]);
  // A new preview arrives after a refusal; the sentence is kept in view while it does.
  useEffect(() => {
    if (preview !== null && failure !== null) failureRef.current?.scrollIntoView({ block: "nearest" });
  }, [preview, failure]);
  // The button is below a long preview, so the status line is brought into view when sending starts.
  useEffect(() => {
    if (importing) statusRef.current?.scrollIntoView({ block: "nearest" });
  }, [importing]);

  const reset = () => {
    newest.current++;
    generation.current++;
    setChosen(null);
    setPreview(null);
    setChecking(false);
    setPreviewFailure(null);
    setFailure(null);
    setRetryable(false);
    setDone(null);
    setPickError(null);
  };

  const pick = async (file: File | undefined) => {
    if (!file) return;
    reset();
    if (file.size > MAX_BYTES) {
      setPickError(tooBig(file.size));
      return;
    }
    const gen = generation.current;
    try {
      const next = { name: file.name, bytes: await file.arrayBuffer() };
      if (gen !== generation.current) return;
      setChosen(next);
      check(next);
    } catch {
      if (gen === generation.current) setPickError(UNREADABLE);
    }
  };

  const keyFor = (file: Chosen) => {
    const held = keyRef.current;
    if (held === null || held.file !== file || held.branchId !== activeBranchId) {
      keyRef.current = { file, branchId: activeBranchId, key: crypto.randomUUID() };
    }
    return keyRef.current!.key;
  };

  const problems = preview?.errors ?? [];
  const totalProblems = problems.length + (preview?.moreErrors ?? 0);
  const showPreview = !closed && chosen !== null && preview !== null && !checking;
  const canImport = showPreview && problems.length === 0 && preview.products > 0 && !importing && done === null;

  const send = async () => {
    if (!canImport || chosen === null || inFlight.current) return;
    inFlight.current = true;
    const key = keyFor(chosen);
    setImporting(true);
    setFailure(null);
    try {
      const result = await api<Result>("POST", `/products/import?key=${key}`, csvOf(chosen));
      setDone(result);
      setLostAnswer(false);
      setRetryable(false);
      onDone();
    } catch (error) {
      if (error instanceof ApiError && error.code === "IMPORT_INVALID") {
        check(chosen);
        setFailure(messageOf(error));
        setRetryable(false);
      } else if (lost(error)) {
        setFailure(LOST);
        setRetryable(true);
        setLostAnswer(true);
      } else if (error instanceof ApiError && error.code === "BUSY") {
        setFailure(messageOf(error));
        setRetryable(true);
      } else {
        setFailure(messageOf(error));
        setRetryable(false);
      }
    } finally {
      inFlight.current = false;
      setImporting(false);
    }
  };

  const downloadTemplate = async () => {
    setTemplateError(null);
    try {
      const res = await fetch("/api/products/import/template");
      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as { error?: { message?: unknown } } | null;
        setTemplateError(typeof data?.error?.message === "string" ? data.error.message : NO_TEMPLATE);
        return;
      }
      const url = URL.createObjectURL(await res.blob());
      const link = document.createElement("a");
      link.href = url;
      link.download = TEMPLATE_NAME;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      setTemplateError(NO_TEMPLATE);
    }
  };

  // Closing after a lost answer reloads the list, since the import may have been saved.
  const close = () => {
    if (lostAnswer) onDone();
    onClose();
  };

  const status = checking
    ? "Checking the file…"
    : importing
      ? "Importing… This can take up to a minute for a big file. Keep this page open."
      : done !== null
        ? `Added ${plural(done.products, "product", "products")} from ${plural(done.variants, "row", "rows")}.`
        : "";
  const problemsLine = showPreview && totalProblems > 0
    ? `${plural(totalProblems, "problem", "problems")} to fix. ${problems.length < totalProblems ? `The first ${problems.length} are listed. ` : ""}Import is off until ${totalProblems === 1 ? "it is" : "they are"} fixed.`
    : "";
  const branchLine = canStockIn && branch !== undefined && showPreview && preview.products > 0 && preview.openingRows > 0;

  return (
    <Modal title="Import products" onClose={close} busy={importing}>
      <div className="min-w-0 space-y-4">
        {/* First in the dialog, so a long preview cannot push it out of view. */}
        {failure !== null && (
          <p ref={failureRef} tabIndex={-1} role="alert" className="text-[14px] font-semibold text-ink outline-none [overflow-wrap:anywhere]">
            {failure}
          </p>
        )}
        {done === null && (
          <>
            <p className="text-[14px] text-ink-muted [overflow-wrap:anywhere]">
              Upload a CSV file with one row for each product or option. Rows with the same name are one product. Up to 2,000 rows. Name, Unit and Sell price are required. Write Yes under “For own use” for what the shop uses up and never sells: those rows need no sell price. A product without a GST rate gets 0%. “Can be returned” takes Yes or No. Left empty it means Yes. Any other column becomes an extra detail of the product.
            </p>
            <div className="flex flex-wrap items-center gap-3">
              <button type="button" onClick={() => void downloadTemplate()} className={secondaryButton}>
                Download the template
              </button>
              <p className="text-[13px] text-ink-muted [overflow-wrap:anywhere]">Delete the two sample rows before you upload it.</p>
            </div>
            {templateError !== null && (
              <p role="alert" className="text-[14px] font-semibold text-ink [overflow-wrap:anywhere]">
                {templateError}
              </p>
            )}

            {closed ? (
              <p className="rounded-xl border border-line bg-panel px-4 py-3 text-[14px] font-semibold text-ink [overflow-wrap:anywhere]">{CLOSED}</p>
            ) : (
              <div className="min-w-0">
                <label htmlFor="import-file" className="mb-2 block text-[13px] font-bold text-ink-muted">
                  CSV file
                </label>
                <input
                  ref={inputRef}
                  id="import-file"
                  type="file"
                  accept=".csv,text/csv"
                  disabled={importing || retryable}
                  onClick={(event) => {
                    // Cleared on every click, so choosing the same file again, after it was corrected, is read again. Cancelling
                    // the picker then leaves no file, so the old preview goes too and nothing reads as chosen.
                    event.currentTarget.value = "";
                    reset();
                  }}
                  onChange={(event) => void pick(event.target.files?.[0])}
                  className="min-h-11 w-full min-w-0 text-[15px] text-ink file:mr-3 file:min-h-11 file:rounded-full file:border-0 file:bg-ink/5 file:px-5 file:font-medium file:text-ink disabled:opacity-50"
                />
              </div>
            )}

            {pickError !== null && (
              <p role="alert" className="text-[14px] font-semibold text-ink [overflow-wrap:anywhere]">
                {pickError}
              </p>
            )}

            {previewFailure !== null && (
              <div className="space-y-3">
                <p ref={previewFailureRef} tabIndex={-1} role="alert" className="text-[14px] font-semibold text-ink outline-none [overflow-wrap:anywhere]">
                  {previewFailure.message}
                </p>
                {previewFailure.retry && chosen !== null && (
                  <button
                    key="retry-preview"
                    type="button"
                    onClick={() => {
                      statusRef.current?.focus();
                      check(chosen);
                    }}
                    className={secondaryButton}
                  >
                    Try again
                  </button>
                )}
              </div>
            )}

            {showPreview && (preview.products > 0 || preview.newCategories.length > 0 || preview.detailLabels.length > 0) && (
              <div className="min-w-0 space-y-4 rounded-2xl border border-line bg-panel px-4 py-3">
                {preview.products > 0 && (
                  <p className="text-[15px] font-bold text-ink [overflow-wrap:anywhere]">
                    {`${plural(preview.products, "product", "products")}, ${plural(preview.variants, "row", "rows")}`}
                  </p>
                )}
                {preview.newCategories.length > 0 && (
                  <div>
                    <p className="text-[13px] font-bold text-ink-muted">New categories</p>
                    <ul className="mt-1 space-y-1 text-[14px] text-ink [overflow-wrap:anywhere]">
                      {preview.newCategories.map((name) => (
                        <li key={name}>{name}</li>
                      ))}
                    </ul>
                  </div>
                )}
                {preview.detailLabels.length > 0 && (
                  <div>
                    <p className="text-[13px] font-bold text-ink-muted">Extra details</p>
                    <ul className="mt-1 space-y-1 text-[14px] text-ink [overflow-wrap:anywhere]">
                      {preview.detailLabels.map((label) => (
                        <li key={label}>{label}</li>
                      ))}
                    </ul>
                    <p className="mt-1.5 text-[13px] text-ink-muted [overflow-wrap:anywhere]">
                      A column with a heading that is not a known one becomes an extra detail. If one of these is a mistyped heading, fix it and choose the file again.
                    </p>
                  </div>
                )}
                {branchLine && <p className="text-[14px] text-ink [overflow-wrap:anywhere]">{`Opening stock goes to ${branch.name}.`}</p>}
              </div>
            )}
          </>
        )}

        {done === null && (
          <>
            <p role="status" className="text-[14px] font-bold text-ink [overflow-wrap:anywhere]">
              {problemsLine}
            </p>
            {showPreview && problems.length > 0 && (
              <div role="region" aria-label="Problems in the file" tabIndex={0} className="max-h-60 min-w-0 overflow-y-auto rounded-xl border border-line bg-panel px-3 py-2">
                <ul className="space-y-1.5 text-[14px] text-ink [overflow-wrap:anywhere]">
                  {problems.map((problem, i) => (
                    <li key={i}>{`Row ${problem.row}: ${problem.message}`}</li>
                  ))}
                </ul>
              </div>
            )}
          </>
        )}

        {/* The status line sits directly above the buttons, where the person is looking when they press one. */}
        <p
          ref={statusRef}
          tabIndex={-1}
          role="status"
          className="flex min-h-6 items-center gap-2 text-[15px] font-bold text-ink outline-none [overflow-wrap:anywhere]"
        >
          {(checking || importing) && <Loader2 size={16} className="animate-spin" aria-hidden />}
          {status}
        </p>

        {done !== null ? (
          <button ref={doneRef} type="button" onClick={close} className={primaryButton}>
            Done
          </button>
        ) : (
          chosen !== null && (
            <div className="flex flex-wrap gap-2.5">
              {retryable ? (
                <button
                  key="retry"
                  type="button"
                  aria-disabled={importing}
                  onClick={() => void send()}
                  className={`${secondaryButton} aria-disabled:cursor-not-allowed aria-disabled:opacity-50`}
                >
                  Try again
                </button>
              ) : (
                showPreview && (
                  <button
                    key="import"
                    type="button"
                    aria-disabled={!canImport}
                    onClick={() => void send()}
                    className={`${primaryButton} aria-disabled:cursor-not-allowed aria-disabled:opacity-50`}
                  >
                    Import
                  </button>
                )
              )}
              <button
                key="choose"
                type="button"
                aria-disabled={importing}
                onClick={() => {
                  if (importing) return;
                  reset();
                  if (inputRef.current) {
                    inputRef.current.value = "";
                    // React turns the input back on with the next render, which has not happened yet; the picker opens now.
                    inputRef.current.disabled = false;
                    inputRef.current.focus();
                    inputRef.current.click();
                  }
                }}
                className={`${secondaryButton} aria-disabled:cursor-not-allowed aria-disabled:opacity-50`}
              >
                Choose another file
              </button>
            </div>
          )
        )}
      </div>
    </Modal>
  );
}
