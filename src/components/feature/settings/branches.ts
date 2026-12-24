import { api } from "@/lib/api.ts";
import type { BranchRow, Me } from "@/shared/schemas.ts";
import type { Session } from "@/components/system/SessionProvider.tsx";

export const loadBranches = () => api<BranchRow[]>("GET", "/branches");

// The header's branch list after a branch changed: an archived branch leaves it, and a new or edited one takes its place.
export function withBranch(branches: Me["branches"], row: BranchRow): Me["branches"] {
  if (row.archivedAt) return branches.filter((b) => b.id !== row.id);
  const entry = { id: row.id, name: row.name, code: row.code, isOpen: row.isOpen };
  return branches.some((b) => b.id === row.id)
    ? branches.map((b) => (b.id === row.id ? entry : b))
    : [...branches, entry];
}

// Shows a saved branch at once, then asks the server for the full picture; that refresh is not awaited.
export function applyBranch(session: Pick<Session, "updateMe" | "refresh">, row: BranchRow): void {
  session.updateMe((me) => ({ ...me, branches: withBranch(me.branches, row) }));
  void session.refresh();
}
