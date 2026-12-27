import { AVAILABLE_PERMISSIONS, PRESET_ROLES, ROLE_PRESETS, type Access, type PermissionKey, type PresetRole } from "@/shared/permissions.ts";
import { grantableBy } from "@/shared/staff-rules.ts";
import type { BranchRow } from "@/shared/schemas.ts";

// Every preset is listed. One is disabled when the actor could not grant all of its permissions.
export function presetChoices(actor: Access): { role: PresetRole; allowed: boolean }[] {
  const grantable = grantableBy(actor);
  return PRESET_ROLES.map((role) => ({ role, allowed: ROLE_PRESETS[role].every((key) => grantable.has(key)) }));
}

// The advance request step is gone: a role that still holds these keeps them, and nothing is said of them.
const RETIRED: PermissionKey[] = ["advance.request", "advance.delete"];

// Held permissions the grid does not show yet, because their feature arrives in a later stage.
export function hiddenPermissions(perms: PermissionKey[]): PermissionKey[] {
  return perms.filter((key) => !AVAILABLE_PERMISSIONS.includes(key) && !RETIRED.includes(key));
}

// Flips one permission. Hidden ones are not touched, so a toggle on a visible permission never drops them.
export function togglePermission(perms: PermissionKey[], key: PermissionKey): PermissionKey[] {
  return perms.includes(key) ? perms.filter((k) => k !== key) : [...perms, key];
}

// The branches a person may be given: the active ones from the branch list. The server already limits that list to what the
// signed-in person may see, so the session's own branch list (which can be older) is not consulted.
export function checklistFor(branches: BranchRow[]): BranchRow[] {
  return branches.filter((b) => !b.archivedAt);
}
