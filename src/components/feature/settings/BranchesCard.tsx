"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Loader2, Plus } from "lucide-react";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { Modal } from "@/components/ui/Modal.tsx";
import { api, messageOf } from "@/lib/api.ts";
import { toast } from "@/lib/ui-store.ts";
import type { BranchRow } from "@/shared/schemas.ts";
import { BranchModal } from "./BranchModal.tsx";
import { useFocusAfterDialog } from "./focus.ts";
import { applyBranch, loadBranches } from "./branches.ts";
import { onRefused } from "./form.ts";
import { primaryButton, secondaryButton } from "./Field.tsx";
import { stateText } from "@/shared/gst-states.ts";
import { openSection } from "@/components/ui/Strip.tsx";

// Owners see every branch and can add, archive and restore. Staff see only their own active branches (the API decides).
export function BranchesCard() {
  const session = useSession();
  const owner = session.me.user.role === "Owner";
  const [rows, setRows] = useState<BranchRow[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [editing, setEditing] = useState<BranchRow | "new" | null>(null);
  const [archiving, setArchiving] = useState<BranchRow | null>(null);
  const [archiveError, setArchiveError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  useFocusAfterDialog(archiving !== null, headingRef);

  const load = useCallback(() => {
    loadBranches().then(
      (list) => {
        setRows(list);
        setLoadError(null);
      },
      (error: unknown) => setLoadError(messageOf(error)),
    );
  }, []);
  // The list is read again whenever the session changes, so an edit made elsewhere reaches an open list.
  useEffect(() => load(), [load, session.me]);

  // The dialog edits the row as it is now, so a change that arrives while it is open reaches its untouched fields.
  const editingRow = editing && editing !== "new" ? (rows?.find((item) => item.id === editing.id) ?? editing) : undefined;

  // Puts a saved row in the list at once. The header is updated by applyBranch.
  const show = (row: BranchRow) => {
    setRows((list) => {
      if (!list) return [row];
      return list.some((item) => item.id === row.id) ? list.map((item) => (item.id === row.id ? row : item)) : [...list, row];
    });
    applyBranch(session, row);
  };

  const setArchived = async (row: BranchRow, archived: boolean) => {
    setBusyId(row.id);
    setArchiveError(null);
    try {
      const next = await api<BranchRow>("POST", `/branches/${row.id}/archive`, { archived });
      show(next);
      setArchiving(null);
      toast(archived ? "Branch archived" : "Branch restored", "success");
    } catch (error) {
      // An archive is confirmed in its dialog, so its reason shows there; a restore has no dialog.
      if (archived) setArchiveError(messageOf(error));
      else toast(messageOf(error), "error");
      onRefused(error, session.refresh);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section aria-labelledby="branches" className={openSection}>
      <div className="flex items-center justify-between gap-3">
        <h2 id="branches" ref={headingRef} tabIndex={-1} className="rounded text-lg font-semibold text-ink outline-none">
          Branches
        </h2>
        {owner && (
          <button type="button" onClick={() => setEditing("new")} className={`${primaryButton} px-3.5`}>
            <Plus size={18} />
            Add branch
          </button>
        )}
      </div>

      {loadError && (
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <p role="alert" className="text-[14px] font-medium text-ink">
            {loadError}
          </p>
          <button type="button" onClick={load} className={secondaryButton}>
            Try again
          </button>
        </div>
      )}
      {!loadError && rows === null && (
        <p className="mt-4 flex items-center gap-2 text-[14px] text-ink-muted">
          <Loader2 size={16} className="animate-spin" /> Loading branches…
        </p>
      )}
      {rows?.length === 0 && <p className="mt-4 text-[14px] text-ink-muted">No branches yet.</p>}

      {rows && rows.length > 0 && (
        <ul className="mt-4 divide-y divide-line-soft">
          {rows.map((row) => (
            <li key={row.id} className="flex flex-col gap-3 py-4 first:pt-0 last:pb-0 sm:flex-row sm:items-center">
              <div className="min-w-0 flex-1">
                <p className="flex min-w-0 flex-wrap items-center gap-2 text-[15px] font-semibold text-ink">
                  <span className="min-w-0 [overflow-wrap:anywhere]">{row.name}</span>
                  <span className="rounded-lg bg-surface px-2 py-0.5 text-[12px] font-medium text-ink-muted">{row.code}</span>
                  {row.archivedAt && <span className="rounded-lg bg-surface-dark px-2 py-0.5 text-[12px] font-medium text-ink">Archived</span>}
                </p>
                <p className="mt-1 text-[13px] text-ink-muted [overflow-wrap:anywhere]">
                  {row.address || "No address"} · {row.phone || "No phone"}
                </p>
                <p className="mt-0.5 text-[13px] text-ink-muted">
                  GSTIN {row.gstin || "not set"} · State code {stateText(row.gstStateCode) || "not set"}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button type="button" aria-label={`Edit ${row.name}`} onClick={() => setEditing(row)} className={secondaryButton}>
                  Edit
                </button>
                {owner && !row.archivedAt && (
                  <button
                    type="button"
                    aria-label={`Archive ${row.name}`}
                    onClick={() => {
                      setArchiveError(null);
                      setArchiving(row);
                    }}
                    className={secondaryButton}
                  >
                    Archive
                  </button>
                )}
                {owner && row.archivedAt && (
                  <button
                    type="button"
                    aria-label={`Restore ${row.name}`}
                    disabled={busyId === row.id}
                    onClick={() => void setArchived(row, false)}
                    className={secondaryButton}
                  >
                    {busyId === row.id && <Loader2 size={16} className="animate-spin" />}
                    Restore
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      {editing && (
        <BranchModal
          mode={editing === "new" ? "create" : "edit"}
          branch={editingRow}
          onClose={() => setEditing(null)}
          onSaved={(row) => {
            setEditing(null);
            if (row) show(row);
            else load();
          }}
        />
      )}

      {archiving && (
        <Modal title={`Archive ${archiving.name}?`} onClose={() => setArchiving(null)} busy={busyId === archiving.id}>
          <p className="text-[14px] text-ink-muted">
            It leaves the branch list and the header. You can restore it later. Its code stays reserved, so no new branch can use it.
          </p>
          {archiveError && (
            <p role="alert" className="mt-3 rounded-xl border border-danger bg-danger-bg px-3.5 py-2.5 text-[14px] font-medium text-ink">
              {archiveError}
            </p>
          )}
          <div className="mt-5 flex gap-2.5">
            <button
              type="button"
              onClick={() => void setArchived(archiving, true)}
              disabled={busyId === archiving.id}
              className={`${primaryButton} flex-1`}
            >
              {busyId === archiving.id && <Loader2 size={16} className="animate-spin" />}
              Archive branch
            </button>
            <button
              type="button"
              data-modal-initial
              onClick={() => setArchiving(null)}
              disabled={busyId === archiving.id}
              className={`${secondaryButton} flex-1`}
            >
              Cancel
            </button>
          </div>
        </Modal>
      )}
    </section>
  );
}
