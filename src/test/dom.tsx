import { act, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { ALL_PERMISSIONS, type PermissionKey } from "@/shared/permissions.ts";
import { DEFAULT_THEME, type Theme } from "@/shared/theme.ts";
import type { BranchRow, Me } from "@/shared/schemas.ts";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

export const B1 = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
export const B2 = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

// Renders into a fresh container. Callers unmount it themselves, or let the test file's afterEach do it.
export function mount(ui: ReactNode) {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  act(() => root.render(ui));
  return {
    container,
    rerender: (next: ReactNode) => act(() => root.render(next)),
    unmount: () => {
      act(() => root.unmount());
      container.remove();
    },
  };
}

export const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

export const apiError = (status: number, code: string, message: string) =>
  json(status, { error: { code, message }, requestId: "test" });

// Types into a controlled input the way a user does, so React's onChange sees the new value.
export function typeInto(element: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto = element instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(element, value);
  element.dispatchEvent(new Event("input", { bubbles: true }));
}

// The control a label points at. Fails loudly, so a missing label is a test failure, not a silent pass.
export function field(container: ParentNode, label: string): HTMLInputElement | HTMLTextAreaElement {
  const found = [...container.querySelectorAll("label")].find((l) => l.textContent?.trim() === label);
  const el = found?.htmlFor ? document.getElementById(found.htmlFor) : null;
  if (!el) throw new Error(`no field labelled ${label}`);
  return el as HTMLInputElement | HTMLTextAreaElement;
}

// The alert text that describes a control, or undefined when none.
export function errorFor(control: Element): string | undefined {
  const ids = (control.getAttribute("aria-describedby") ?? "").split(" ").filter(Boolean);
  return ids.map((id) => document.getElementById(id)).find((el) => el?.getAttribute("role") === "alert")?.textContent ?? undefined;
}

export function button(container: ParentNode, text: string): HTMLButtonElement {
  const found = [...container.querySelectorAll("button")].find((b) => b.textContent?.trim() === text || b.getAttribute("aria-label") === text);
  if (!found) throw new Error(`no button ${text}`);
  return found;
}

export function makeMe(
  o: { role?: "Owner" | "Staff"; permissions?: PermissionKey[]; branches?: Me["branches"]; theme?: Theme; logoUrl?: string | null; name?: string; ownPay?: boolean; linked?: boolean; dashboard?: Me["dashboard"] } = {},
): Me {
  const role = o.role ?? "Owner";
  return {
    user: {
      id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
      userId: "owner",
      name: o.name ?? "Owner Person",
      role,
      permissions: o.permissions ?? (role === "Owner" ? ALL_PERMISSIONS : []),
      mustChangePassword: false,
    },
    shop: {
      id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
      slug: "bakers",
      name: "Bakers",
      tagline: "Fresh",
      currency: "₹",
      timezone: "Asia/Kolkata",
      theme: o.theme ?? DEFAULT_THEME,
      logoUrl: o.logoUrl ?? null,
    },
    branches: o.branches ?? [
      { id: B1, name: "Main", code: "MN", isOpen: true },
      { id: B2, name: "Annex", code: "AN", isOpen: false },
    ],
    linked: o.linked ?? o.ownPay ?? false,
    ownPay: o.ownPay ?? false,
    dashboard: o.dashboard ?? null,
  };
}

export function branchRow(o: Partial<BranchRow> & Pick<BranchRow, "id" | "name" | "code">): BranchRow {
  return {
    address: "",
    phone: "",
    gstin: "",
    gstStateCode: "",
    gstScheme: "regular",
    isOpen: true,
    statusChangedAt: null,
    statusChangedByName: "",
    archivedAt: null,
    ...o,
  };
}
