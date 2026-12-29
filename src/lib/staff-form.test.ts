import { describe, expect, it } from "vitest";
import { ALL_PERMISSIONS, AVAILABLE_PERMISSIONS, ROLE_PRESETS, type Access } from "@/shared/permissions.ts";
import type { BranchRow, Me } from "@/shared/schemas.ts";
import { checklistFor, hiddenPermissions, presetChoices, togglePermission } from "./staff-form.ts";
import { makeMe, branchRow, B1, B2 } from "@/test/dom.tsx";

const manager: Access = { role: "Staff", permissions: ["staff.manage", "store.status", ...ROLE_PRESETS.Manager] };
const owner: Access = { role: "Owner", permissions: ALL_PERMISSIONS };

const allowed = (actor: Access) =>
  Object.fromEntries(presetChoices(actor).map((choice) => [choice.role, choice.allowed]));

describe("presetChoices", () => {
  it("offers a staff manager Manager, Cashier and Storekeeper, but not Admin", () => {
    expect(allowed(manager)).toEqual({ Admin: false, Manager: true, Cashier: true, Storekeeper: true });
  });

  it("offers the Owner all four presets", () => {
    expect(allowed(owner)).toEqual({ Admin: true, Manager: true, Cashier: true, Storekeeper: true });
  });
});

describe("hiddenPermissions", () => {
  it("returns what a preset holds that has no checkbox", () => {
    expect(hiddenPermissions(ROLE_PRESETS.Admin)).toEqual(["bill.delete", "cashbook.reopen"]);
  });

  // The other presets name only rights that are on screen: none of them gives anything out unseen.
  it("finds none in the other presets", () => {
    for (const role of ["Manager", "Cashier", "Storekeeper"] as const) expect(hiddenPermissions(ROLE_PRESETS[role])).toEqual([]);
  });

  it("leaves out the permissions that are on screen", () => {
    expect(hiddenPermissions(["staff.manage", "bill.delete"])).toEqual(["bill.delete"]);
  });
});

describe("hiddenPermissions and rights no longer offered", () => {
  it("does not count them as coming later", () => {
    expect(hiddenPermissions(["advance.request", "advance.delete", "bill.delete"])).toEqual(["bill.delete"]);
  });
});

describe("togglePermission", () => {
  it("adds a visible permission and keeps every hidden one", () => {
    const next = togglePermission(ROLE_PRESETS.Cashier, "store.status");
    expect(next).toHaveLength(ROLE_PRESETS.Cashier.length + 1);
    expect(ROLE_PRESETS.Cashier.every((key) => next.includes(key))).toBe(true);
    expect(next).toContain("store.status");
  });

  it("removes a visible permission and keeps every hidden one", () => {
    const start = [...ROLE_PRESETS.Cashier, "staff.manage" as const];
    const next = togglePermission(start, "staff.manage");
    expect(next).toEqual(ROLE_PRESETS.Cashier);
  });
});

describe("checklistFor", () => {
  const B3 = "cccccccc-0000-4000-8000-000000000003";
  const all: BranchRow[] = [
    branchRow({ id: B1, name: "Main", code: "MN" }),
    branchRow({ id: B2, name: "Annex", code: "AN" }),
    branchRow({ id: B3, name: "Old", code: "OL", archivedAt: "2026-12-01T00:00:00.000Z" }),
  ];

  it("offers every active branch the list gives, and no archived one", () => {
    expect(checklistFor(all).map((b) => b.id)).toEqual([B1, B2]);
  });

  it("offers a branch the list gives even when the session does not list it yet", () => {
    const onlyNew: BranchRow[] = [branchRow({ id: B2, name: "Annex", code: "AN" })];
    expect(checklistFor(onlyNew).map((b) => b.id)).toEqual([B2]);
  });
});
