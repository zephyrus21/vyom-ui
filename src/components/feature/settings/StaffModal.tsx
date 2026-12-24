"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { Loader2 } from "lucide-react";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { Modal } from "@/components/ui/Modal.tsx";
import { ApiError, api, messageOf } from "@/lib/api.ts";
import { checklistFor, hiddenPermissions, presetChoices, togglePermission } from "@/lib/staff-form.ts";
import { toast } from "@/lib/ui-store.ts";
import { AVAILABLE_PERMISSIONS, PERMISSION_CATALOG, ROLE_PRESETS, presetForPerms, roleLabel, type PermissionKey } from "@/shared/permissions.ts";
import { grantableBy } from "@/shared/staff-rules.ts";
import { password as passwordRule, staffCreateBody, staffPatchBody, type BranchRow, type StaffRow } from "@/shared/schemas.ts";
import { loadBranches } from "./branches.ts";
import { changedFields, fieldErrors, onRefused, sameValue, useSavedForm, type Errors } from "./form.ts";
import { FieldNotes, fieldAria, inputClass, labelClass, primaryButton, secondaryButton } from "./Field.tsx";
import { PasswordField } from "./PasswordField.tsx";

type Values = { name: string; userId: string; password: string; permissions: PermissionKey[]; branchIds: string[] };
type Props = {
  // The person being edited, as the list has them now. Without one, the dialog adds someone.
  person?: StaffRow;
  // The branches this signed-in person may give out, already filtered.
  choices: BranchRow[];
  onClose: () => void;
  // A saved person replaces their row. After an add, `null` asks the list to read again.
  onChanged: (row: StaffRow | null) => void;
};

// The permissions the grid shows: the catalogue's entries for the stage-1 features.
const GRID = PERMISSION_CATALOG.flatMap((group) => group.perms).filter((p) => AVAILABLE_PERMISSIONS.includes(p.key));
const BRANCH_HINT = "Choose the branches this person works in.";
const MANAGER_BRANCH_HINT = "You can give only your own branches.";
const MANAGER_BRANCH_ERROR = "Choose at least one of your branches.";
const USER_ID_HINT = "Used with the shop code to sign in. It can't be changed later.";
const ARCHIVED_NOTE = "Archived branches aren't listed here. They stay assigned.";
const roleChip = (pressed: boolean) =>
  `min-h-11 rounded-xl border px-4 text-[14px] font-bold text-ink disabled:cursor-not-allowed disabled:opacity-60 ${
    pressed ? "border-primary bg-surface" : "border-line bg-panel"
  }`;

// Adds a person or edits one. Only the Owner may leave branches empty; staff must give at least one of their own.
export function StaffModal({ person, choices, onClose, onChanged }: Props) {
  const session = useSession();
  const { me } = session;
  const owner = me.user.role === "Owner";
  const grantable = grantableBy(me.user);
  const blank: Values = { name: "", userId: "", password: "", permissions: [], branchIds: [] };
  // The branches this person may be given here: the checklist. Read again after a refused save.
  const [offered, setOffered] = useState<BranchRow[]>(choices);
  const offeredIds = new Set(offered.map((b) => b.id));

  // The row this draft is based on. A later row from the list does not replace it: the difference is shown instead,
  // and a save sends the lists it was based on, so the server can refuse a save made over a change nobody saw.
  const [base, setBase] = useState<StaffRow | undefined>(person);
  // The baseline holds only the stored branches that have a checkbox. A stored branch with no checkbox is left out of
  // both the comparison and expectedBranchIds, so the server (which still holds it) refuses a branch change rather than dropping it.
  const stored: Values = base
    ? { ...blank, name: base.name, permissions: base.permissions, branchIds: base.branchIds.filter((id) => offeredIds.has(id)) }
    : blank;
  const form = useSavedForm<Values>(stored);
  const values = form.values;
  // The typed values as of the last render, for a request that finishes after more has been typed.
  const latest = useRef(values);
  useEffect(() => {
    latest.current = values;
  });

  const [saving, setSaving] = useState(false);
  const [resyncing, setResyncing] = useState(false);
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [added, setAdded] = useState<{ name: string; userId: string } | null>(null);
  const [resetting, setResetting] = useState(false);
  const [resetValue, setResetValue] = useState("");
  const [resetError, setResetError] = useState<string | null>(null);
  const [resetNote, setResetNote] = useState<string | null>(null);
  // One busy state for every control that could change what is on screen, so nothing runs over a save or a reset.
  const busy = saving || resetting || resyncing;

  const set = (patch: Partial<Values>) => form.set(patch);
  const toggleBranch = (id: string) =>
    set({ branchIds: values.branchIds.includes(id) ? values.branchIds.filter((b) => b !== id) : [...values.branchIds, id] });

  // Only what the checklist shows is checked and sent. An id that is no longer offered is not something the person can change here.
  const shownBranchIds = values.branchIds.filter((id) => offeredIds.has(id));

  const changed = Object.keys(changedFields(stored, { ...values, name: values.name.trim() })).length > 0;
  const title = base ? `Edit ${base.name}` : "Add staff";
  const presets = presetChoices(me.user);
  const hidden = hiddenPermissions(values.permissions);
  const hasLockedPermission = GRID.some((p) => !grantable.has(p.key));
  const newer = person && base && (!sameValue(person.permissions, base.permissions) || !sameValue(person.branchIds, base.branchIds));

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    setErrors({});
    setFormError(null);
    if (!owner && shownBranchIds.length === 0) {
      setErrors({ branchIds: MANAGER_BRANCH_ERROR });
      return;
    }
    let body: Record<string, unknown>;
    let parsedUserId = "";
    if (base) {
      const parsed = staffPatchBody.safeParse({ name: values.name, permissions: values.permissions, branchIds: shownBranchIds });
      if (!parsed.success) {
        setErrors(fieldErrors(parsed.error));
        return;
      }
      const patch = changedFields(stored, parsed.data);
      if (Object.keys(patch).length === 0) return;
      // Each list is sent with the list it was read as. The server compares the two and refuses the whole save if they differ.
      body = {
        ...patch,
        ...(patch.permissions ? { expectedPermissions: stored.permissions } : {}),
        ...(patch.branchIds ? { expectedBranchIds: stored.branchIds } : {}),
      };
    } else {
      const parsed = staffCreateBody.safeParse({ ...values, branchIds: shownBranchIds });
      if (!parsed.success) {
        setErrors(fieldErrors(parsed.error));
        return;
      }
      body = parsed.data;
      parsedUserId = parsed.data.userId;
    }

    setSaving(true);
    form.begin();
    try {
      if (base) {
        const row = await api<StaffRow>("PATCH", `/staff/${base.id}`, body);
        form.succeed();
        onChanged(row);
        onClose();
        toast("Staff saved", "success");
      } else {
        await api<{ id: string }>("POST", "/staff", body);
        // The password is dropped with the rest of what was sent, so it is not kept after the save.
        form.succeed();
        setAdded({ name: values.name.trim(), userId: parsedUserId });
        onChanged(null);
      }
    } catch (error) {
      form.fail();
      if (base && error instanceof ApiError && error.code === "STAFF_CHANGED") {
        setFormError(error.message);
        await resync(base.id);
      } else if (base && error instanceof ApiError && error.code === "NOT_FOUND") {
        // The person is gone. The dialog closes and the message goes to a toast, where it stays after the dialog.
        onChanged(null);
        onClose();
        onRefused(error, session.refresh);
      } else if (error instanceof ApiError && error.code === "USER_ID_TAKEN") {
        setErrors({ userId: error.message });
        onRefused(error, session.refresh);
      } else {
        setFormError(messageOf(error));
        onRefused(error, session.refresh);
      }
    } finally {
      setSaving(false);
    }
  };

  // After a refused save: read the stored row and the branch choices, make them the new base, and keep only what was typed in the name.
  // The lists then show what is stored, so a branch that was missing gets its checkbox; the other typed fields are kept.
  const resync = async (id: string) => {
    setResyncing(true);
    try {
      const [rows, branches] = await Promise.all([api<StaffRow[]>("GET", "/staff"), loadBranches()]);
      const row = rows.find((item) => item.id === id);
      if (!row) {
        onChanged(null);
        onClose();
        return;
      }
      const name = latest.current.name;
      // The stored row goes to the list first, so the "Now" notice reads the new access even if the reload below fails.
      onChanged(row);
      setBase(row);
      setOffered(checklistFor(branches));
      form.reset();
      form.set({ name });
      // The list reads staff and branches again, so the dialog's next open has the branch that was missing.
      onChanged(null);
    } catch (error) {
      setFormError(messageOf(error));
    } finally {
      setResyncing(false);
    }
  };

  // Its own request, so a reset never carries other edits. It signs the person out, so it does not close the dialog.
  const resetPassword = async () => {
    if (!base || busy) return;
    const parsed = passwordRule.safeParse(resetValue);
    if (!parsed.success) {
      setResetError(parsed.error.issues[0].message);
      return;
    }
    setResetting(true);
    setResetError(null);
    setResetNote(null);
    try {
      const row = await api<StaffRow>("PATCH", `/staff/${base.id}`, { password: parsed.data });
      setResetValue("");
      onChanged(row);
      setResetNote(`Password reset. ${base.name} must choose a new password at their next login.`);
    } catch (error) {
      setResetError(messageOf(error));
      onRefused(error, session.refresh);
    } finally {
      setResetting(false);
    }
  };

  if (added) {
    return (
      <Modal title="Staff added" onClose={onClose}>
        <div role="status" className="space-y-4 text-[14px] text-ink">
          <p>{added.name} can now sign in.</p>
          <p>Pass on the shop code, the User ID and the temporary password.</p>
          <dl className="grid grid-cols-[max-content_minmax(0,1fr)] gap-x-5 gap-y-2 rounded-xl border border-line-soft bg-surface p-3.5">
            <dt className="font-semibold text-ink-muted">Shop code</dt>
            <dd className="font-bold [overflow-wrap:anywhere]">{me.shop.slug}</dd>
            <dt className="font-semibold text-ink-muted">User ID</dt>
            <dd className="font-bold [overflow-wrap:anywhere]">{added.userId}</dd>
            <dt className="font-semibold text-ink-muted">Password</dt>
            <dd className="font-bold">The temporary password you set</dd>
          </dl>
          <p className="text-ink-muted">
            They must choose a new password at their first login. The password is not shown again after you close this.
          </p>
          <button type="button" onClick={onClose} className={`${primaryButton} w-full`}>
            Done
          </button>
        </div>
      </Modal>
    );
  }

  return (
    <Modal title={title} onClose={onClose} busy={busy}>
      {newer && person && (
        <div role="status" className="mb-5 rounded-xl border border-line bg-surface px-3.5 py-2.5 text-[14px] text-ink">
          <p className="font-bold">This person was changed by someone else while you were editing.</p>
          <p className="mt-1 text-ink-muted">
            Now: {roleLabel(person)}, with {person.branchIds.length} {person.branchIds.length === 1 ? "branch" : "branches"}. Check the access before you save.
          </p>
        </div>
      )}

      <form onSubmit={onSubmit} noValidate className="space-y-5">
        <div>
          <label htmlFor="staff-name" className={labelClass}>
            Name
          </label>
          <input
            id="staff-name"
            autoComplete="off"
            value={values.name}
            onChange={(event) => set({ name: event.target.value })}
            className={inputClass}
            {...fieldAria("staff-name", { error: errors.name })}
          />
          <FieldNotes id="staff-name" error={errors.name} />
        </div>

        {base ? (
          <div>
            <p className={labelClass}>User ID</p>
            <p className="text-[15px] font-semibold text-ink [overflow-wrap:anywhere]">{base.userId}</p>
          </div>
        ) : (
          <div>
            <label htmlFor="staff-user-id" className={labelClass}>
              User ID
            </label>
            <input
              id="staff-user-id"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              value={values.userId}
              onChange={(event) => set({ userId: event.target.value })}
              className={inputClass}
              {...fieldAria("staff-user-id", { hint: USER_ID_HINT, error: errors.userId })}
            />
            <FieldNotes id="staff-user-id" hint={USER_ID_HINT} error={errors.userId} />
          </div>
        )}

        {!base && (
          <PasswordField
            id="staff-password"
            label="Temporary password"
            value={values.password}
            onChange={(password) => set({ password })}
            hint="They must choose a new password at their first login."
            error={errors.password}
            disabled={busy}
          />
        )}

        <fieldset className="min-w-0">
          <legend className={labelClass}>Roles</legend>
          <div className="flex flex-wrap gap-2">
            {presets.map(({ role, allowed }) => {
              const reason = `preset-${role}-reason`;
              return (
                <button
                  key={role}
                  type="button"
                  aria-pressed={presetForPerms(values.permissions) === role}
                  disabled={!allowed || busy}
                  aria-describedby={allowed ? undefined : reason}
                  onClick={() => set({ permissions: [...ROLE_PRESETS[role]] })}
                  className={roleChip(presetForPerms(values.permissions) === role)}
                >
                  {role}
                </button>
              );
            })}
            {/* Clears every permission, including the ones the grid does not show. Never refused: the empty set is within any actor's reach. */}
            <button
              type="button"
              aria-pressed={values.permissions.length === 0}
              disabled={busy}
              onClick={() => set({ permissions: [] })}
              className={roleChip(values.permissions.length === 0)}
            >
              No access
            </button>
          </div>
          {presets
            .filter(({ allowed }) => !allowed)
            .map(({ role }) => (
              <p key={role} id={`preset-${role}-reason`} className="mt-2 text-[13px] text-ink-muted">
                {role}: needs permissions you can&apos;t give.
              </p>
            ))}
          <p className="mt-2 text-[13px] text-ink-muted">
            Current role: <span className="font-bold text-ink">{roleLabel({ role: "Staff", permissions: values.permissions })}</span>
          </p>
        </fieldset>

        <fieldset className="min-w-0">
          <legend className={labelClass}>Permissions</legend>
          <div className="space-y-2">
            {GRID.map((meta) => {
              const locked = !grantable.has(meta.key);
              return (
                <label
                  key={meta.key}
                  className={`flex min-h-11 items-start gap-3 rounded-xl border border-line-soft bg-panel px-3.5 py-2.5 ${locked ? "opacity-60" : ""}`}
                >
                  <input
                    type="checkbox"
                    value={meta.key}
                    checked={values.permissions.includes(meta.key)}
                    disabled={locked || busy}
                    onChange={() => set({ permissions: togglePermission(values.permissions, meta.key) })}
                    className="mt-0.5 h-5 w-5 shrink-0 accent-primary"
                  />
                  <span className="min-w-0 text-[14px] font-semibold text-ink">
                    {meta.label}
                    <span className="block text-[13px] font-normal text-ink-muted">{meta.hint}</span>
                  </span>
                </label>
              );
            })}
          </div>
          {hasLockedPermission && <p className="mt-2 text-[13px] text-ink-muted">Greyed-out permissions are ones you can&apos;t give.</p>}
          {hidden.length > 0 && (
            <p className="mt-2 text-[13px] text-ink-muted">
              Also includes {hidden.length} {hidden.length === 1 ? "permission" : "permissions"} for features that are coming later.
            </p>
          )}
        </fieldset>

        <fieldset
          className="min-w-0"
          aria-describedby={["staff-branches-hint", errors.branchIds ? "staff-branches-error" : null].filter(Boolean).join(" ")}
        >
          <legend className={labelClass}>Branches</legend>
          {offered.length === 0 ? (
            <p className="text-[14px] text-ink-muted">There are no active branches to choose from.</p>
          ) : (
            <div className="grid gap-2 sm:grid-cols-2">
              {offered.map((branch) => (
                <label
                  key={branch.id}
                  className="flex min-h-11 items-center gap-3 rounded-xl border border-line-soft bg-panel px-3.5 py-2.5 text-[14px] font-semibold text-ink"
                >
                  <input
                    type="checkbox"
                    value={branch.id}
                    checked={values.branchIds.includes(branch.id)}
                    disabled={busy}
                    onChange={() => toggleBranch(branch.id)}
                    className="h-5 w-5 shrink-0 accent-primary"
                  />
                  <span className="min-w-0 [overflow-wrap:anywhere]">
                    {branch.name} ({branch.code})
                  </span>
                </label>
              ))}
            </div>
          )}
          <FieldNotes id="staff-branches" hint={owner ? BRANCH_HINT : MANAGER_BRANCH_HINT} error={errors.branchIds} />
          {base && <p className="mt-2 text-[13px] text-ink-muted">{ARCHIVED_NOTE}</p>}
        </fieldset>

        {formError && (
          <p role="alert" className="rounded-xl border border-danger bg-danger-bg px-3.5 py-2.5 text-[14px] font-semibold text-ink">
            {formError}
          </p>
        )}
        <div className="flex gap-2.5 pt-1">
          <button type="submit" disabled={busy || (!!base && !changed)} className={`${primaryButton} flex-1`}>
            {saving && <Loader2 size={16} className="animate-spin" />}
            {base ? "Save changes" : "Add staff"}
          </button>
          <button type="button" onClick={onClose} disabled={busy} className={`${secondaryButton} flex-1`}>
            Cancel
          </button>
        </div>
      </form>

      {base && (
        <section aria-labelledby="staff-reset" className="mt-6 space-y-3 border-t border-line-soft pt-5">
          <h3 id="staff-reset" className="text-[15px] font-bold text-ink">
            Reset password
          </h3>
          <p className="text-[13px] text-ink-muted [overflow-wrap:anywhere]">
            Resetting the password signs {base.name} out everywhere. They must choose a new password at their next login.
          </p>
          <PasswordField
            id="staff-reset-password"
            label="New password"
            value={resetValue}
            onChange={(next) => {
              setResetValue(next);
              setResetError(null);
              setResetNote(null);
            }}
            error={resetError}
            disabled={busy}
          />
          {resetNote && (
            <p role="status" className="text-[14px] font-semibold text-ink">
              {resetNote}
            </p>
          )}
          <button
            type="button"
            onClick={() => void resetPassword()}
            disabled={busy || resetValue.length === 0}
            className={`${secondaryButton} w-full`}
          >
            {resetting && <Loader2 size={16} className="animate-spin" />}
            Reset password
          </button>
        </section>
      )}
    </Modal>
  );
}
