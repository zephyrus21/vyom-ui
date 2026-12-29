"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { ChevronDown, ChevronUp, Loader2, Plus } from "lucide-react";
import { Modal } from "@/components/ui/Modal.tsx";
import { ApiError, api, messageOf } from "@/lib/api.ts";
import { toast } from "@/lib/ui-store.ts";
import { categoryBody, listsResponse, reasonBody, unitBody, type ListKind } from "@/shared/product-schemas.ts";
import type { z } from "zod";
import { fieldErrors, useSavedForm, withoutKeys, type Errors } from "./form.ts";
import { partTitle, dangerButton, dangerSubmit, FieldNotes, fieldAria, inputClass, labelClass, primaryButton, secondaryButton } from "./Field.tsx";
import { openSection } from "@/components/ui/Strip.tsx";

type Lists = z.infer<typeof listsResponse>;
type Entry = { id: string; name: string; productCount?: number; assetCount?: number; allowsDecimals?: boolean; isLoss?: boolean; isUse?: boolean };
type Section = { title: string; word: string; nameLabel: string; deleteNote: string };
type Dir = "up" | "down";
type ReadState = "reading" | "ok" | "failed";
// What a failed request may have done on the server: the body sent, or a removal of `id`.
type Sent = { id?: string; body?: Record<string, unknown>; remove?: boolean };
type Dialog = {
  mode: "add" | "edit" | "delete";
  kind: ListKind;
  id?: string;
  snapshot?: Entry;
  // The button that opened the dialog; focus goes back to it.
  opener: string;
  read: ReadState;
  sent: Sent | null;
};
// `fresh` is the list read after the write, or null when that read failed.
type Outcome = { ok: boolean; failure?: unknown; fresh: Lists | null };

const KINDS: ListKind[] = ["categories", "units", "reasons", "asset-categories"];
const SECTION: Record<ListKind, Section> = {
  categories: { title: "Categories", word: "category", nameLabel: "Category name", deleteNote: "If any product uses it, change that product first." },
  units: { title: "Units", word: "unit", nameLabel: "Unit name", deleteNote: "If any product uses it, change that product first." },
  reasons: { title: "Stock-out reasons", word: "reason", nameLabel: "Reason name", deleteNote: "Past stock records keep this reason." },
  "asset-categories": { title: "Asset categories", word: "asset category", nameLabel: "Category name", deleteNote: "If any asset uses it, change that asset first." },
};
const BODY = { categories: categoryBody, units: unitBody, reasons: reasonBody, "asset-categories": categoryBody } as const;
const entriesOf = (lists: Lists, kind: ListKind): Entry[] => (kind === "asset-categories" ? lists.assetCategories : lists[kind]);
// What holds an entry: products, or for an asset category, assets.
const heldBy = (entry: Entry | undefined) => entry?.assetCount ?? entry?.productCount ?? 0;
const holders = (kind: ListKind, n: number) => `${kind === "asset-categories" ? "asset" : "product"}${n === 1 ? "" : "s"}`;
// What a stock-out reason does: the three kinds.
const REASON_KINDS = [
  { label: "Usually a loss", isLoss: true, isUse: false, hint: "Damaged, expired or lost." },
  { label: "Used in the shop", isLoss: false, isUse: true, hint: "Counts in profit as used in the shop, and can be put back." },
  { label: "Not counted", isLoss: false, isUse: false, hint: "Such as a correction or a gift." },
];
const CHANGED = "Someone else changed this list, so it has been loaded again. Check it and try again.";
const CHANGED_ENTRY = "Someone else changed this list, so it has been loaded again. What you typed is still here; check it and save again.";
const SAVED_NOT_LOADED = "Saved, but the list could not be loaded.";
const READ_FAILED = "The latest list could not be loaded.";
const SLOW_MS = 500;
const ALERT = "rounded-xl border border-danger bg-danger-bg px-3.5 py-2.5 text-[14px] font-medium text-ink [overflow-wrap:anywhere]";
// Buttons fade only if the lock lasts; the delay keeps quick actions from blinking. Presses are ignored from the first moment.
const LOCKED = "transition-opacity delay-200 aria-disabled:opacity-50 aria-disabled:cursor-not-allowed";

const moveId = (kind: ListKind, id: string, dir: Dir) => `move-${kind}-${id}-${dir}`;
const headingId = (kind: ListKind) => `heading-${kind}`;
const isStale = (error: unknown) => error instanceof ApiError && (error.code === "NOT_FOUND" || error.code === "VALIDATION");
// Whether the list shows what a failed request was meant to do.
const landed = (list: Entry[], sent: Sent) => {
  if (sent.remove) return !list.some((entry) => entry.id === sent.id);
  return list.some(
    (entry) =>
      (sent.id === undefined || entry.id === sent.id) &&
      Object.entries(sent.body ?? {}).every(([key, value]) => (entry as Record<string, unknown>)[key] === value),
  );
};

// Categories, units and stock-out reasons. One lock for the whole card: while it is held, no action starts, and it is released
// only once a read of the list has worked. Each dialog has its own busy flag: it covers only its own requests.
export function ListsCard() {
  const [lists, setLists] = useState<Lists | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [savedNotLoaded, setSavedNotLoaded] = useState(false);
  const [locked, setLocked] = useState(true);
  const [slow, setSlow] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [dialogBusy, setDialogBusy] = useState(false);
  const [dialogError, setDialogError] = useState<string | null>(null);
  // The guard. The state only draws the lock, so two presses in one tick cannot both pass.
  const lockRef = useRef(true);
  const slowTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  // Each read gets a number. An answer to an older read is dropped; it reports the newest read's answer instead.
  const readNo = useRef(0);
  const newest = useRef<Promise<Lists | null>>(Promise.resolve(null));
  // Element ids to focus once the card is free again, best first.
  const focusNext = useRef<string[]>([]);
  const retryRef = useRef<HTMLButtonElement>(null);

  const stopSlow = useCallback(() => {
    clearTimeout(slowTimer.current);
    setSlow(false);
  }, []);
  const lockCard = useCallback(() => {
    lockRef.current = true;
    setLocked(true);
    slowTimer.current = setTimeout(() => setSlow(true), SLOW_MS);
  }, []);
  const unlockCard = useCallback(() => {
    stopSlow();
    lockRef.current = false;
    setLocked(false);
  }, [stopSlow]);

  const load = useCallback((): Promise<Lists | null> => {
    const mine = ++readNo.current;
    const request = api<Lists>("GET", "/lists").then(
      (next) => {
        if (mine !== readNo.current) return newest.current;
        setLists(next);
        setLoadError(null);
        setSavedNotLoaded(false);
        return next;
      },
      (failure: unknown) => {
        if (mine !== readNo.current) return newest.current;
        setLoadError(messageOf(failure));
        return null;
      },
    );
    newest.current = request;
    return request;
  }, []);

  // Reads the list. The card is released only if the read worked.
  const refresh = useCallback(async () => {
    const fresh = await load();
    if (fresh) unlockCard();
    else stopSlow();
    return fresh;
  }, [load, unlockCard, stopSlow]);

  useEffect(() => {
    void load().then((fresh) => {
      if (fresh) unlockCard();
      else stopSlow();
    });
  }, [load, unlockCard, stopSlow]);

  useEffect(() => {
    if (loadError && !dialog) retryRef.current?.focus();
  }, [loadError, dialog]);

  useEffect(() => {
    if (locked || dialog || loadError) return;
    const target = focusNext.current
      .map((id) => document.getElementById(id))
      .find((el): el is HTMLElement => el !== null && el.getAttribute("aria-disabled") !== "true");
    focusNext.current = [];
    target?.focus();
  }, [locked, lists, dialog, loadError]);

  // Runs one change, then reads the list. Null when the card is locked.
  const change = async (task: () => Promise<unknown>): Promise<Outcome | null> => {
    if (lockRef.current) return null;
    lockCard();
    setNote(null);
    setError(null);
    let result: { ok: boolean; failure?: unknown };
    try {
      await task();
      result = { ok: true };
    } catch (failure) {
      result = { ok: false, failure };
    }
    const fresh = await refresh();
    if (result.ok && !fresh) setSavedNotLoaded(true);
    return { ...result, fresh };
  };

  const closeLanded = (text: string, focus: string[]) => {
    toast(text, "success");
    focusNext.current = focus;
    setDialog(null);
  };

  // A save from the entry dialog. Failures stay in the dialog; if the list could not be read after one, the dialog offers Try again.
  const saveEntry = async (body: Record<string, unknown>): Promise<Outcome | null> => {
    const d = dialog;
    if (!d || d.mode === "delete" || dialogBusy) return null;
    const sent: Sent = { id: d.id, body };
    const path = d.id ? `/lists/${d.kind}/${d.id}` : `/lists/${d.kind}`;
    setDialogBusy(true);
    const outcome = await change(() => (d.id ? api("PATCH", path, body) : api("POST", path, body)));
    setDialogBusy(false);
    if (!outcome) return null;
    if (outcome.ok) closeLanded(d.id ? "Saved" : "Added", [d.opener, headingId(d.kind)]);
    else if (!outcome.fresh) setDialog((current) => current && { ...current, read: "failed", sent });
    return outcome;
  };

  const removeEntry = async () => {
    const d = dialog;
    if (!d || d.mode !== "delete" || !d.id || dialogBusy) return;
    setDialogError(null);
    setDialogBusy(true);
    const outcome = await change(() => api("DELETE", `/lists/${d.kind}/${d.id}`));
    setDialogBusy(false);
    if (!outcome) return;
    if (outcome.ok) {
      closeLanded(`${d.snapshot?.name ?? "Entry"} removed`, [headingId(d.kind)]);
    } else if (outcome.failure instanceof ApiError && outcome.failure.code === "NOT_FOUND") {
      setError(CHANGED);
      focusNext.current = [headingId(d.kind)];
      setDialog(null);
    } else {
      if (!outcome.fresh) setDialog((current) => current && { ...current, read: "failed", sent: { id: d.id, remove: true } });
      setDialogError(messageOf(outcome.failure));
    }
  };

  // Try again inside a dialog. If a failed request may have landed, the list shows whether it did.
  const retryDialog = async () => {
    const d = dialog;
    if (!d || dialogBusy) return;
    setDialogBusy(true);
    const fresh = await refresh();
    setDialogBusy(false);
    if (!fresh) return;
    if (d.sent && landed(entriesOf(fresh, d.kind), d.sent)) {
      if (d.sent.remove) closeLanded(`${d.snapshot?.name ?? "Entry"} removed`, [headingId(d.kind)]);
      else closeLanded(d.mode === "add" ? "Added" : "Saved", [d.opener, headingId(d.kind)]);
      return;
    }
    setDialog((current) => current && { ...current, read: "ok", sent: null });
  };

  const move = async (kind: ListKind, index: number, step: 1 | -1) => {
    if (lockRef.current || !lists) return;
    const entries = entriesOf(lists, kind);
    const target = index + step;
    if (target < 0 || target >= entries.length) return;
    const moved = entries[index];
    const ids = entries.map((entry) => entry.id);
    [ids[index], ids[target]] = [ids[target], ids[index]];
    const dir: Dir = step === -1 ? "up" : "down";
    focusNext.current = [moveId(kind, moved.id, dir), moveId(kind, moved.id, dir === "up" ? "down" : "up")];
    const outcome = await change(() => api("PUT", `/lists/${kind}/order`, { ids }));
    if (!outcome) return;
    if (outcome.ok) setNote(`Moved ${moved.name} to position ${target + 1} of ${entries.length}.`);
    else setError(isStale(outcome.failure) ? CHANGED : messageOf(outcome.failure));
  };

  const openAdd = (kind: ListKind) => {
    if (lockRef.current) return;
    setDialog({ mode: "add", kind, opener: `add-${kind}`, read: "ok", sent: null });
  };

  const readForEdit = async (id: string) => {
    setDialog((current) => (current?.id === id ? { ...current, read: "reading" } : current));
    const fresh = await refresh();
    // If the dialog was closed meanwhile, the answer is only applied to the card (done in refresh).
    setDialog((current) => (current?.id === id ? { ...current, read: fresh ? "ok" : "failed" } : current));
  };

  const openEdit = (kind: ListKind, entry: Entry) => {
    if (lockRef.current) return;
    lockCard();
    setNote(null);
    setError(null);
    setDialog({ mode: "edit", kind, id: entry.id, snapshot: entry, opener: `edit-${kind}-${entry.id}`, read: "reading", sent: null });
    void readForEdit(entry.id);
  };

  const openDelete = (kind: ListKind, entry: Entry) => {
    if (lockRef.current) return;
    setDialogError(null);
    setDialog({ mode: "delete", kind, id: entry.id, snapshot: entry, opener: `delete-${kind}-${entry.id}`, read: "ok", sent: null });
  };

  const closeDialog = () => {
    const d = dialog;
    if (!d) return;
    // A failed read leaves the card locked; the card's own Try again (from the failed read) is shown.
    if (d.read === "failed") {
      focusNext.current = [];
    } else {
      const gone = d.mode === "edit" && d.read === "ok" && !(lists && entriesOf(lists, d.kind).some((entry) => entry.id === d.id));
      focusNext.current = gone ? [headingId(d.kind)] : [d.opener, headingId(d.kind)];
    }
    setDialog(null);
  };

  const gone = dialog?.mode === "edit" && dialog.read === "ok" && !(lists && entriesOf(lists, dialog.kind).some((entry) => entry.id === dialog.id));
  // How many products or assets hold the entry being deleted, from the list on the screen. The server still refuses if that is out of date.
  const held = dialog?.mode === "delete" ? heldBy(dialog.snapshot) : 0;

  return (
    <section aria-labelledby="lists-card" aria-busy={locked || undefined} className={openSection}>
      <h2 id="lists-card" className="text-lg font-semibold text-ink">
        Lists
      </h2>
      {loadError && (
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <p role="alert" className="text-[14px] font-medium text-ink [overflow-wrap:anywhere]">
            {savedNotLoaded ? SAVED_NOT_LOADED : loadError}
          </p>
          <button ref={retryRef} type="button" onClick={() => void refresh()} className={secondaryButton}>
            Try again
          </button>
        </div>
      )}
      {!loadError && lists === null && (
        <p className="mt-4 flex items-center gap-2 text-[14px] text-ink-muted">
          <Loader2 size={16} className="animate-spin" /> Loading lists…
        </p>
      )}
      {lists &&
        KINDS.map((kind) => (
          <ListSection
            key={kind}
            kind={kind}
            entries={entriesOf(lists, kind)}
            locked={locked}
            onAdd={() => openAdd(kind)}
            onMove={(index, step) => void move(kind, index, step)}
            onEdit={(entry) => openEdit(kind, entry)}
            onDelete={(entry) => openDelete(kind, entry)}
          />
        ))}

      <p role="status" className="mt-2 text-[13px] text-ink-muted [overflow-wrap:anywhere]">
        {slow && locked ? "Working…" : note}
      </p>
      {error && (
        <p role="alert" className={`mt-2 ${ALERT}`}>
          {error}
        </p>
      )}

      {dialog && dialog.mode !== "delete" && (
        <EntryModal
          kind={dialog.kind}
          word={SECTION[dialog.kind].word}
          nameLabel={SECTION[dialog.kind].nameLabel}
          id={dialog.id}
          entry={(lists && entriesOf(lists, dialog.kind).find((entry) => entry.id === dialog.id)) ?? dialog.snapshot}
          read={dialog.read}
          gone={gone}
          busy={dialogBusy}
          onClose={closeDialog}
          onRetry={() => void retryDialog()}
          onSave={saveEntry}
        />
      )}

      {dialog?.mode === "delete" && (
        <Modal title={held > 0 ? `${dialog.snapshot?.name ?? ""} is in use` : `Delete ${dialog.snapshot?.name ?? ""}?`} onClose={closeDialog} busy={dialogBusy}>
          <p className="text-[14px] text-ink-muted [overflow-wrap:anywhere]">
            {held > 0
              ? `${held} ${holders(dialog.kind, held)} ${held === 1 ? "uses" : "use"} this ${SECTION[dialog.kind].word}, so it can't be deleted. Change ${held === 1 ? "that" : "those"} ${holders(dialog.kind, held)} first.`
              : SECTION[dialog.kind].deleteNote}
          </p>
          {dialog.read === "failed" && (
            <div className="mt-3 flex flex-wrap items-center gap-3">
              <p role="alert" className="text-[14px] font-medium text-ink [overflow-wrap:anywhere]">
                {READ_FAILED}
              </p>
              <button type="button" onClick={() => void retryDialog()} disabled={dialogBusy} className={secondaryButton}>
                Try again
              </button>
            </div>
          )}
          {dialogError && (
            <p role="alert" className={`mt-3 ${ALERT}`}>
              {dialogError}
            </p>
          )}
          <div className="mt-5 flex gap-2.5">
            {held === 0 && (
              <button
                type="button"
                onClick={() => void removeEntry()}
                disabled={dialogBusy || dialog.read === "failed"}
                className={`${dangerSubmit} flex-1`}
              >
                {dialogBusy && <Loader2 size={16} className="animate-spin" />}
                Delete
              </button>
            )}
            <button type="button" data-modal-initial onClick={closeDialog} disabled={dialogBusy} className={`${secondaryButton} flex-1`}>
              {held > 0 ? "Close" : "Cancel"}
            </button>
          </div>
        </Modal>
      )}
    </section>
  );
}

function ListSection({
  kind,
  entries,
  locked,
  onAdd,
  onMove,
  onEdit,
  onDelete,
}: {
  kind: ListKind;
  entries: Entry[];
  locked: boolean;
  onAdd: () => void;
  onMove: (index: number, step: 1 | -1) => void;
  onEdit: (entry: Entry) => void;
  onDelete: (entry: Entry) => void;
}) {
  const { title, word } = SECTION[kind];
  return (
    <div className="mt-6 border-t border-line-soft pt-5 first:mt-4 first:border-t-0 first:pt-0">
      <div className="flex items-center justify-between gap-3">
        <h3 id={headingId(kind)} tabIndex={-1} className="rounded text-[15px] font-semibold text-ink outline-none">
          {title}
        </h3>
        <button id={`add-${kind}`} type="button" aria-disabled={locked || undefined} onClick={onAdd} className={`${primaryButton} px-3.5 ${LOCKED}`}>
          <Plus size={18} />
          {`Add ${word}`}
        </button>
      </div>

      {entries.length === 0 && <p className="mt-3 text-[14px] text-ink-muted">None yet.</p>}
      {entries.length > 0 && (
        <ol className="mt-3 min-w-0 divide-y divide-line-soft">
          {entries.map((entry, index) => (
            <li key={entry.id} className="flex min-w-0 flex-col gap-3 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-center [overflow-wrap:anywhere]">
              <div className="min-w-0 flex-1">
                <p className="flex min-w-0 flex-wrap items-center gap-2 text-[15px] font-semibold text-ink [overflow-wrap:anywhere]">
                  <span className="min-w-0 [overflow-wrap:anywhere]">{entry.name}</span>
                  {entry.isLoss && <span className="rounded-lg bg-surface-dark px-2 py-0.5 text-[12px] font-medium text-ink">Usually a loss</span>}
                  {entry.isUse && <span className="rounded-lg bg-surface px-2 py-0.5 text-[12px] font-medium text-ink-muted">Used in the shop</span>}
                  {entry.allowsDecimals && <span className="rounded-lg bg-surface px-2 py-0.5 text-[12px] font-medium text-ink-muted">Decimals allowed</span>}
                </p>
                {heldBy(entry) > 0 && (
                  <p className="mt-1 text-[13px] text-ink-muted">
                    {`Used by ${heldBy(entry)} ${holders(kind, heldBy(entry))}`}
                  </p>
                )}
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  id={moveId(kind, entry.id, "up")}
                  type="button"
                  aria-label={`Move ${entry.name} up`}
                  aria-disabled={locked || index === 0 || undefined}
                  onClick={() => onMove(index, -1)}
                  className={`${secondaryButton} min-w-11 px-3 ${LOCKED}`}
                >
                  <ChevronUp size={18} />
                </button>
                <button
                  id={moveId(kind, entry.id, "down")}
                  type="button"
                  aria-label={`Move ${entry.name} down`}
                  aria-disabled={locked || index === entries.length - 1 || undefined}
                  onClick={() => onMove(index, 1)}
                  className={`${secondaryButton} min-w-11 px-3 ${LOCKED}`}
                >
                  <ChevronDown size={18} />
                </button>
                <button
                  id={`edit-${kind}-${entry.id}`}
                  type="button"
                  aria-label={`Edit ${entry.name}`}
                  aria-disabled={locked || undefined}
                  onClick={() => onEdit(entry)}
                  className={`${secondaryButton} ${LOCKED}`}
                >
                  Edit
                </button>
                <button
                  id={`delete-${kind}-${entry.id}`}
                  type="button"
                  aria-label={`Delete ${entry.name}`}
                  aria-disabled={locked || undefined}
                  onClick={() => onDelete(entry)}
                  className={`${dangerButton} ${LOCKED}`}
                >
                  Delete
                </button>
              </div>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

type Values = { name: string; allowsDecimals: boolean; isLoss: boolean; isUse: boolean };

// Adds an entry, or renames it and changes its flag. Save is off until the list has been read (for an edit) and while the entry is gone.
function EntryModal({
  kind,
  word,
  nameLabel,
  id,
  entry,
  read,
  gone,
  busy,
  onClose,
  onRetry,
  onSave,
}: {
  kind: ListKind;
  word: string;
  nameLabel: string;
  id?: string;
  entry?: Entry;
  read: ReadState;
  gone: boolean;
  busy: boolean;
  onClose: () => void;
  onRetry: () => void;
  onSave: (body: Record<string, unknown>) => Promise<Outcome | null>;
}) {
  const form = useSavedForm<Values>({
    name: entry?.name ?? "",
    allowsDecimals: entry?.allowsDecimals ?? false,
    isLoss: entry?.isLoss ?? false,
    isUse: entry?.isUse ?? false,
  });
  const { name, allowsDecimals, isLoss, isUse } = form.values;
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const wasFailed = useRef(false);
  // After Try again has worked, the name field gets focus.
  useEffect(() => {
    if (read === "ok" && wasFailed.current) nameRef.current?.focus();
    wasFailed.current = read === "failed";
  }, [read]);
  // A unit used by a product keeps its setting until those products change.
  const uses = entry?.productCount ?? 0;
  const locked = kind === "units" && uses > 0;

  const change = (patch: Partial<Values>) => {
    form.set(patch);
    setErrors((current) => withoutKeys(current, Object.keys(patch)));
  };

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    // Requests are refused by the card lock and by saveEntry; only a removed entry needs its own check.
    if (gone) return;
    const trimmed = name.trim();
    const parsed = BODY[kind].safeParse(
      kind === "units" ? { name: trimmed, allowsDecimals } : kind === "reasons" ? { name: trimmed, isLoss, isUse } : { name: trimmed },
    );
    if (!parsed.success) {
      setErrors(fieldErrors(parsed.error));
      return;
    }
    setErrors({});
    setFormError(null);
    const outcome = await onSave(parsed.data as Record<string, unknown>);
    if (!outcome || outcome.ok) return;
    const { failure } = outcome;
    if (failure instanceof ApiError && failure.code === "LIST_NAME_TAKEN") setErrors({ name: failure.message });
    else if (failure instanceof ApiError && failure.code === "NOT_FOUND") setFormError(CHANGED_ENTRY);
    else setFormError(messageOf(failure));
  };

  return (
    <Modal title={id ? `Edit ${entry?.name ?? ""}` : `Add ${word}`} onClose={onClose} busy={busy}>
      <form onSubmit={onSubmit} noValidate className="space-y-4">
        {gone && (
          <p role="alert" className={ALERT}>
            {`Someone else removed this ${word}. Close this, then add it again if you still need it.`}
          </p>
        )}
        {read === "reading" && <p className="flex items-center gap-2 text-[14px] text-ink-muted">Loading the latest list…</p>}
        {read === "failed" && (
          <div className="flex flex-wrap items-center gap-3">
            <p role="alert" className="text-[14px] font-medium text-ink [overflow-wrap:anywhere]">
              {READ_FAILED}
            </p>
            <button type="button" onClick={onRetry} disabled={busy} className={secondaryButton}>
              Try again
            </button>
          </div>
        )}
        <div>
          <label htmlFor="entry-name" className={labelClass}>
            {nameLabel}
          </label>
          <input
            id="entry-name"
            ref={nameRef}
            value={name}
            onChange={(event) => change({ name: event.target.value })}
            className={inputClass}
            {...fieldAria("entry-name", { error: errors.name })}
          />
          <FieldNotes id="entry-name" error={errors.name} />
        </div>

        {kind === "units" && (
          <div>
            <div className="flex items-center gap-3">
              <input
                id="entry-decimals"
                type="checkbox"
                checked={allowsDecimals}
                disabled={locked}
                onChange={(event) => change({ allowsDecimals: event.target.checked })}
                aria-describedby={locked ? "entry-decimals-hint" : undefined}
                className="h-6 w-6 shrink-0 accent-primary-ink"
              />
              <label htmlFor="entry-decimals" className="flex min-h-11 flex-1 items-center text-[15px] font-semibold text-ink">
                Allow decimals, such as 2.5
              </label>
            </div>
            {locked && (
              <p id="entry-decimals-hint" className="mt-1.5 text-[13px] text-ink-muted">
                {`${uses} ${uses === 1 ? "product uses" : "products use"} this unit, so this can't change yet.`}
              </p>
            )}
          </div>
        )}

        {kind === "reasons" && (
          <fieldset className="min-w-0 space-y-1">
            <legend className={`mb-2 ${partTitle}`}>What it does</legend>
            {REASON_KINDS.map((k, i) => (
              <div key={k.label} className="flex items-start gap-3">
                <input
                  id={`entry-kind-${i}`}
                  type="radio"
                  name="entry-kind"
                  checked={isLoss === k.isLoss && isUse === k.isUse}
                  onChange={() => change({ isLoss: k.isLoss, isUse: k.isUse })}
                  aria-describedby={`entry-kind-${i}-hint`}
                  className="mt-3 h-5 w-5 shrink-0 accent-primary-ink"
                />
                <div className="min-w-0 flex-1">
                  <label htmlFor={`entry-kind-${i}`} className="flex min-h-11 items-center text-[15px] font-semibold text-ink">
                    {k.label}
                  </label>
                  <p id={`entry-kind-${i}-hint`} className="-mt-1.5 text-[13px] text-ink-muted">
                    {k.hint}
                  </p>
                </div>
              </div>
            ))}
          </fieldset>
        )}

        {formError && !gone && (
          <p role="alert" className={ALERT}>
            {formError}
          </p>
        )}
        <button type="submit" disabled={busy || read !== "ok" || gone} className={`${primaryButton} w-full`}>
          {busy && <Loader2 size={16} className="animate-spin" />}
          Save
        </button>
      </form>
    </Modal>
  );
}
