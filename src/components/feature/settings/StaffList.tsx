"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import { Loader2, Plus } from "lucide-react";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { Modal } from "@/components/ui/Modal.tsx";
import { api, messageOf } from "@/lib/api.ts";
import { checklistFor } from "@/lib/staff-form.ts";
import { toast } from "@/lib/ui-store.ts";
import { roleLabel } from "@/shared/permissions.ts";
import type { BranchRow, StaffRow } from "@/shared/schemas.ts";
import { loadBranches } from "./branches.ts";
import { onRefused } from "./form.ts";
import { useFocusAfterDialog } from "./focus.ts";
import { dangerButton, dangerSubmit, primaryButton, secondaryButton } from "./Field.tsx";
import { StaffModal } from "./StaffModal.tsx";

type Action = "archive" | "restore" | "delete";
type Loaded = { staff: StaffRow[]; branches: BranchRow[] };

const CONFIRM: Record<Action, { title: (name: string) => string; body: (name: string) => string; button: string }> = {
  archive: {
    title: (name) => `Archive ${name}?`,
    body: (name) => `${name} is signed out straight away and can't log in until they are restored. Their branches and permissions are kept.`,
    button: "Archive",
  },
  restore: {
    title: (name) => `Restore ${name}?`,
    body: (name) => `${name} can sign in again with the branches and permissions they had.`,
    button: "Restore",
  },
  delete: {
    title: (name) => `Delete ${name}?`,
    body: (name) => `This can't be undone. ${name}'s sign-in and branch access are removed. Their past activity log entries stay, but no longer name who made them.`,
    button: "Delete",
  },
};

// Owners see everyone, and can archive, restore and delete. Staff managers see the people in their own branches, and can edit them.
export function StaffList() {
  const session = useSession();
  const { me } = session;
  const owner = me.user.role === "Owner";
  const [data, setData] = useState<Loaded | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [editing, setEditing] = useState<StaffRow | "new" | null>(null);
  const [confirming, setConfirming] = useState<{ row: StaffRow; action: Action } | null>(null);
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const headingRef = useRef<HTMLHeadingElement>(null);
  useFocusAfterDialog(editing !== null || confirming !== null, headingRef);

  // Read again when the session changes, so an edit made elsewhere reaches an open list. The data stays on screen meanwhile.
  useEffect(() => {
    let alive = true;
    Promise.all([api<StaffRow[]>("GET", "/staff"), loadBranches()]).then(
      ([staff, branches]) => {
        if (!alive) return;
        setData({ staff, branches });
        setLoadError(null);
      },
      (error: unknown) => {
        if (alive) setLoadError(messageOf(error));
      },
    );
    return () => {
      alive = false;
    };
  }, [attempt, me]);

  const reload = () => setAttempt((n) => n + 1);
  const retry = () => {
    setLoadError(null);
    reload();
  };

  // Puts a saved person in the list at once; the list is read again later too.
  const put = (row: StaffRow) =>
    setData((current) =>
      current && {
        ...current,
        staff: current.staff.some((item) => item.id === row.id)
          ? current.staff.map((item) => (item.id === row.id ? row : item))
          : [...current.staff, row],
      },
    );

  const removeRow = (id: string) => setData((current) => current && { ...current, staff: current.staff.filter((item) => item.id !== id) });

  const run = async (row: StaffRow, action: Action) => {
    setBusy(true);
    setConfirmError(null);
    try {
      if (action === "delete") {
        await api<null>("DELETE", `/staff/${row.id}`);
        removeRow(row.id);
        toast("Staff deleted", "success");
      } else {
        put(await api<StaffRow>("POST", `/staff/${row.id}/archive`, { archived: action === "archive" }));
        toast(action === "archive" ? "Staff archived" : "Staff restored", "success");
      }
      setConfirming(null);
    } catch (error) {
      setConfirmError(messageOf(error));
      onRefused(error, session.refresh);
    } finally {
      setBusy(false);
    }
  };

  if (data === null) {
    return (
      <section aria-labelledby="staff" className="min-w-0 rounded-[18px] border border-line p-4 sm:p-6">
        <Heading headingRef={headingRef} onAdd={undefined} />
        {loadError ? (
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <p role="alert" className="text-[14px] font-medium text-ink">
              {loadError}
            </p>
            <button type="button" onClick={retry} className={secondaryButton}>
              Try again
            </button>
          </div>
        ) : (
          <p className="mt-4 flex items-center gap-2 text-[14px] text-ink-muted">
            <Loader2 size={16} className="animate-spin" /> Loading staff…
          </p>
        )}
      </section>
    );
  }

  const names = new Map(data.branches.map((b) => [b.id, b.name]));
  const choices = checklistFor(data.branches);
  const active = data.staff.filter((row) => !row.archivedAt);
  const archived = data.staff.filter((row) => row.archivedAt);
  const editingRow = editing && editing !== "new" ? (data.staff.find((row) => row.id === editing.id) ?? editing) : undefined;

  const branchText = (row: StaffRow) => {
    if (row.role === "Owner") return "All branches";
    const named = row.branchIds.map((id) => names.get(id)).filter((name): name is string => Boolean(name));
    return named.length > 0 ? named.join(", ") : "No branches";
  };

  const personRow = (row: StaffRow) => {
    const isSelf = row.id === me.user.id;
    const isOwnerRow = row.role === "Owner";
    return (
      <li key={row.id} className="flex flex-col gap-3 py-4 first:pt-0 last:pb-0 sm:flex-row sm:items-center">
        <div className="min-w-0 flex-1">
          <p className="flex min-w-0 flex-wrap items-center gap-2 text-[15px] font-semibold text-ink">
            <span className="min-w-0 [overflow-wrap:anywhere]">{row.name}</span>
            <span className="rounded-lg bg-surface px-2 py-0.5 text-[12px] font-medium text-ink-muted">{roleLabel(row)}</span>
            {row.archivedAt && <span className="rounded-lg bg-surface-dark px-2 py-0.5 text-[12px] font-medium text-ink">Archived</span>}
          </p>
          <p className="mt-1 text-[13px] text-ink-muted [overflow-wrap:anywhere]">
            User ID {row.userId} · {branchText(row)}
          </p>
          {isSelf && <p className="mt-1 text-[13px] text-ink-muted">This is you. Change your password in My account.</p>}
        </div>
        {!isOwnerRow && !isSelf && (
          <div className="flex flex-wrap gap-2">
            {row.canEdit && (
              <button type="button" aria-label={`Edit ${row.name}`} onClick={() => setEditing(row)} className={secondaryButton}>
                Edit
              </button>
            )}
            {owner && !row.archivedAt && (
              <button
                type="button"
                aria-label={`Archive ${row.name}`}
                onClick={() => {
                  setConfirmError(null);
                  setConfirming({ row, action: "archive" });
                }}
                className={secondaryButton}
              >
                Archive
              </button>
            )}
            {owner && row.archivedAt && (
              <>
                <button
                  type="button"
                  aria-label={`Restore ${row.name}`}
                  onClick={() => {
                    setConfirmError(null);
                    setConfirming({ row, action: "restore" });
                  }}
                  className={secondaryButton}
                >
                  Restore
                </button>
                <button
                  type="button"
                  aria-label={`Delete ${row.name}`}
                  onClick={() => {
                    setConfirmError(null);
                    setConfirming({ row, action: "delete" });
                  }}
                  className={dangerButton}
                >
                  Delete
                </button>
              </>
            )}
          </div>
        )}
      </li>
    );
  };

  return (
    <section aria-labelledby="staff" className="min-w-0 rounded-[18px] border border-line p-4 sm:p-6">
      <Heading headingRef={headingRef} onAdd={() => setEditing("new")} />
      {loadError && (
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <p role="alert" className="text-[14px] font-medium text-ink">
            {loadError}
          </p>
          <button type="button" onClick={retry} className={secondaryButton}>
            Try again
          </button>
        </div>
      )}

      {data.staff.length === 0 && (
        <p className="mt-4 text-[14px] text-ink-muted">No staff in your branches yet. Use Add staff to give someone a login.</p>
      )}

      {active.length > 0 && <ul className="mt-4 divide-y divide-line-soft">{active.map(personRow)}</ul>}

      {archived.length > 0 && (
        <div className="mt-5 border-t border-line-soft pt-4">
          <h3 className="text-base font-semibold text-ink">Archived ({archived.length})</h3>
          <ul className="mt-2 divide-y divide-line-soft">{archived.map(personRow)}</ul>
        </div>
      )}

      {editing && (
        <StaffModal
          key={editingRow?.id ?? "new"}
          person={editingRow}
          choices={choices}
          onClose={() => setEditing(null)}
          onChanged={(row) => (row ? put(row) : reload())}
        />
      )}

      {confirming && (
        <Modal title={CONFIRM[confirming.action].title(confirming.row.name)} onClose={() => setConfirming(null)} busy={busy}>
          <p className="text-[14px] text-ink-muted [overflow-wrap:anywhere]">{CONFIRM[confirming.action].body(confirming.row.name)}</p>
          {confirmError && (
            <p role="alert" className="mt-3 rounded-xl border border-danger bg-danger-bg px-3.5 py-2.5 text-[14px] font-medium text-ink">
              {confirmError}
            </p>
          )}
          <div className="mt-5 flex gap-2.5">
            <button
              type="button"
              onClick={() => void run(confirming.row, confirming.action)}
              disabled={busy}
              className={`${confirming.action === "delete" ? dangerSubmit : primaryButton} flex-1`}
            >
              {busy && <Loader2 size={16} className="animate-spin" />}
              {CONFIRM[confirming.action].button}
            </button>
            <button
              type="button"
              data-modal-initial
              onClick={() => setConfirming(null)}
              disabled={busy}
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

function Heading({ onAdd, headingRef }: { onAdd: (() => void) | undefined; headingRef: RefObject<HTMLHeadingElement | null> }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <h2 id="staff" ref={headingRef} tabIndex={-1} className="rounded text-lg font-semibold text-ink outline-none">
        Logins and roles
      </h2>
      {onAdd && (
        <button type="button" onClick={onAdd} className={`${primaryButton} px-3.5`}>
          <Plus size={18} />
          Add staff
        </button>
      )}
    </div>
  );
}
