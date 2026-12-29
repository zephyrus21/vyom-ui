// @vitest-environment jsdom
import { act, useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SessionProvider } from "@/components/system/SessionProvider.tsx";
import { AVAILABLE_PERMISSIONS, ROLE_PRESETS, type PermissionKey } from "@/shared/permissions.ts";
import type { BranchRow, StaffRow } from "@/shared/schemas.ts";
import { B1, B2, apiError, branchRow, button, errorFor, field, json, makeMe, mount, typeInto } from "@/test/dom.tsx";
import { toast } from "@/lib/ui-store.ts";
import { StaffModal } from "./StaffModal.tsx";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/lib/ui-store.ts", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/ui-store.ts")>()), toast: vi.fn() }));

const PERSON = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
const choices: BranchRow[] = [branchRow({ id: B1, name: "Main", code: "MN" }), branchRow({ id: B2, name: "Annex", code: "AN" })];
const managerMe = () =>
  makeMe({ role: "Staff", permissions: ["staff.manage", "store.status", ...ROLE_PRESETS.Manager], branches: [{ id: B1, name: "Main", code: "MN", isOpen: true }] });

const ravi = (o: Partial<StaffRow> = {}): StaffRow => ({
  id: PERSON,
  userId: "ravi",
  name: "Ravi Kumar",
  role: "Staff",
  permissions: [...ROLE_PRESETS.Cashier],
  branchIds: [B1],
  archivedAt: null,
  canEdit: true,
  ...o,
});

let mounted: ReturnType<typeof mount> | undefined;
afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
  vi.unstubAllGlobals();
});

type Reply = Response | ((init: RequestInit) => Response | Promise<Response>);

// Answers every call with `reply`, and returns the mock so tests can read the requests.
const serve = (reply: Reply = json(201, { id: PERSON })) =>
  vi.fn(async (_url: string, init?: RequestInit) => (typeof reply === "function" ? reply(init ?? {}) : reply));

const sent = (fetchMock: ReturnType<typeof serve>) =>
  fetchMock.mock.calls.map(([url, init]) => ({
    url: String(url),
    method: (init as RequestInit | undefined)?.method ?? "GET",
    body: (init as RequestInit | undefined)?.body ? JSON.parse(String((init as RequestInit).body)) : undefined,
  }));

type OpenOptions = {
  me?: ReturnType<typeof makeMe>;
  person?: StaffRow;
  fetchMock?: ReturnType<typeof serve>;
  onChanged?: (row: StaffRow | null) => void;
  onClose?: () => void;
};

const open = async ({ me = makeMe(), person, fetchMock = serve(), onChanged = vi.fn(), onClose = vi.fn() }: OpenOptions = {}) => {
  vi.stubGlobal("fetch", fetchMock);
  mounted = mount(
    <SessionProvider me={me}>
      <StaffModal person={person} choices={choices} onClose={onClose} onChanged={onChanged} />
    </SessionProvider>,
  );
  await act(async () => {});
  return { fetchMock, onChanged, onClose };
};

const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]')!;
const box = (value: string) => document.querySelector<HTMLInputElement>(`input[type="checkbox"][value="${value}"]`)!;
const tick = async (el: HTMLInputElement) => act(async () => el.click());
const press = async (el: HTMLElement) => act(async () => el.click());

// Fills the create form with valid values for everything except what a test changes.
async function fillCreate(container: HTMLElement, { branch = B1 }: { branch?: string } = {}) {
  typeInto(field(container, "Name"), "Ravi Kumar");
  typeInto(field(container, "User ID"), "ravi");
  typeInto(field(container, "Temporary password"), "Temp-pass-1");
  await tick(box(branch));
}

describe("StaffModal create", () => {
  it("asks for the temporary password without letting the browser save or fill it", async () => {
    await open();
    const password = field(mounted!.container, "Temporary password") as HTMLInputElement;
    expect(password.type).toBe("password");
    expect(password.autocomplete).toBe("new-password");
    await press(button(dialog(), "Show password"));
    expect((field(mounted!.container, "Temporary password") as HTMLInputElement).type).toBe("text");
  });

  it("refuses a password under 8 characters and sends nothing", async () => {
    const { fetchMock } = await open();
    typeInto(field(mounted!.container, "Name"), "Ravi Kumar");
    typeInto(field(mounted!.container, "User ID"), "ravi");
    typeInto(field(mounted!.container, "Temporary password"), "short");
    await tick(box(B1));
    await press(button(dialog(), "Add staff"));
    expect(errorFor(field(mounted!.container, "Temporary password"))).toBe("Passwords need at least 8 characters.");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("disables a preset the manager may not grant, and gives the reason", async () => {
    await open({ me: managerMe() });
    expect(button(dialog(), "Admin").disabled).toBe(true);
    expect(dialog().textContent).toContain("Admin: needs permissions you can't give.");
    expect(button(dialog(), "Manager").disabled).toBe(false);
    expect(button(dialog(), "Cashier").disabled).toBe(false);
    expect(button(dialog(), "Storekeeper").disabled).toBe(false);
  });

  it("offers the Owner all four presets", async () => {
    await open();
    for (const name of ["Admin", "Manager", "Cashier", "Storekeeper"]) expect(button(dialog(), name).disabled).toBe(false);
  });

  it("sends a chosen preset's full set, including the permissions the grid does not show", async () => {
    const { fetchMock } = await open();
    await press(button(dialog(), "Cashier"));
    await fillCreate(mounted!.container);
    await press(button(dialog(), "Add staff"));
    const [post] = sent(fetchMock);
    expect([...post.body.permissions].sort()).toEqual([...ROLE_PRESETS.Cashier].sort());
  });

  it("keeps the hidden permissions when a visible one is ticked and unticked", async () => {
    const { fetchMock } = await open();
    await press(button(dialog(), "Cashier"));
    await tick(box("staff.manage"));
    await tick(box("staff.manage"));
    await tick(box("store.status"));
    await fillCreate(mounted!.container);
    await press(button(dialog(), "Add staff"));
    const [post] = sent(fetchMock);
    expect(post.body.permissions).toEqual(expect.arrayContaining([...ROLE_PRESETS.Cashier, "store.status"]));
    expect(post.body.permissions).not.toContain("staff.manage");
  });

  it("says that a preset includes permissions for later features, and only one that does", async () => {
    const { fetchMock } = await open();
    await press(button(dialog(), "Manager"));
    expect(dialog().textContent).not.toContain("coming later");
    await press(button(dialog(), "Admin"));
    const later = ROLE_PRESETS.Admin.filter((key) => !AVAILABLE_PERMISSIONS.includes(key)).length;
    expect(later).toBeGreaterThan(1);
    expect(dialog().textContent).toContain(`Also includes ${later} permissions for features that are coming later.`);
    await fillCreate(mounted!.container);
    await press(button(dialog(), "Add staff"));
    expect(sent(fetchMock)[0]!.body.permissions).toEqual(expect.arrayContaining(["bill.delete", "cashbook.reopen"]));
  });

  it("shows the cash book and expense rights, with their reports and no reopening", async () => {
    await open();
    for (const key of ["cashbook.view", "cashbook.entry", "cashbook.close", "cashbook.bank", "expense.view", "expense.create", "expense.pay", "expense.cancel"]) {
      expect(box(key), key).not.toBeNull();
    }
    expect(box("cashbook.reopen")).toBeNull();
    expect(box("cashbook.reports")).not.toBeNull();
    expect(dialog().textContent).toContain("Count the cash and see whether any is missing or extra");
  });

  it("disables a visible permission the manager cannot give", async () => {
    await open({ me: managerMe() });
    expect(box("store.settings").disabled).toBe(true);
    expect(box("store.status").disabled).toBe(false);
    expect(box("staff.manage").disabled).toBe(false);
  });

  it("requires a branch for a manager, and says so before sending", async () => {
    const { fetchMock } = await open({ me: managerMe() });
    typeInto(field(mounted!.container, "Name"), "Ravi Kumar");
    typeInto(field(mounted!.container, "User ID"), "ravi");
    typeInto(field(mounted!.container, "Temporary password"), "Temp-pass-1");
    await press(button(dialog(), "Add staff"));
    expect(dialog().textContent).toContain("Choose at least one of your branches.");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("shows a taken User ID under the User ID field", async () => {
    await open({ fetchMock: serve(apiError(409, "USER_ID_TAKEN", "That user ID can't be used in this shop. Try another.")) });
    await fillCreate(mounted!.container);
    await press(button(dialog(), "Add staff"));
    expect(errorFor(field(mounted!.container, "User ID"))).toBe("That user ID can't be used in this shop. Try another.");
  });

  it("after saving, reminds what to pass on and never shows the password again", async () => {
    const { onChanged, onClose } = await open();
    await fillCreate(mounted!.container);
    await press(button(dialog(), "Add staff"));
    const text = dialog().textContent ?? "";
    expect(text).toContain("bakers");
    expect(text).toContain("ravi");
    expect(text).toContain("temporary password");
    expect(text).not.toContain("Temp-pass-1");
    expect(onChanged).toHaveBeenCalledWith(null);
    expect(onClose).not.toHaveBeenCalled();
  });

  it("keeps typed values when erased and typed again in every field", async () => {
    const { fetchMock } = await open();
    const c = mounted!.container;
    typeInto(field(c, "Name"), "Ravi");
    typeInto(field(c, "Name"), "");
    typeInto(field(c, "Name"), "Ravi Kumar");
    typeInto(field(c, "User ID"), "r");
    typeInto(field(c, "User ID"), "");
    typeInto(field(c, "User ID"), "ravi");
    typeInto(field(c, "Temporary password"), "Temp");
    typeInto(field(c, "Temporary password"), "");
    typeInto(field(c, "Temporary password"), "Temp-pass-1");
    await tick(box(B1));
    await tick(box(B1));
    await tick(box(B1));
    await press(button(dialog(), "Add staff"));
    const [post] = sent(fetchMock);
    expect(post.body).toMatchObject({ name: "Ravi Kumar", userId: "ravi", password: "Temp-pass-1", branchIds: [B1] });
  });

  it("keeps the typed values and shows the API's message when the save fails", async () => {
    await open({ fetchMock: serve(apiError(403, "CANNOT_GRANT", "You can't give that permission.")) });
    await fillCreate(mounted!.container);
    await press(button(dialog(), "Add staff"));
    expect(dialog().textContent).toContain("You can't give that permission.");
    expect((field(mounted!.container, "Name") as HTMLInputElement).value).toBe("Ravi Kumar");
  });
});

describe("StaffModal edit", () => {
  it("sends only the field that changed", async () => {
    const { fetchMock } = await open({ person: ravi(), fetchMock: serve(json(200, ravi({ name: "Ravi K" }))) });
    typeInto(field(mounted!.container, "Name"), "Ravi K");
    await press(button(dialog(), "Save changes"));
    expect(sent(fetchMock)).toEqual([{ url: `/api/staff/${PERSON}`, method: "PATCH", body: { name: "Ravi K" } }]);
  });

  it("shows the User ID as text, not as an input", async () => {
    await open({ person: ravi() });
    expect([...mounted!.container.querySelectorAll("label")].some((l) => l.textContent === "User ID")).toBe(false);
    expect(dialog().textContent).toContain("ravi");
  });

  it("keeps Save disabled until something changes", async () => {
    await open({ person: ravi() });
    expect(button(dialog(), "Save changes").disabled).toBe(true);
    typeInto(field(mounted!.container, "Name"), "Ravi K");
    expect(button(dialog(), "Save changes").disabled).toBe(false);
    typeInto(field(mounted!.container, "Name"), "Ravi Kumar");
    expect(button(dialog(), "Save changes").disabled).toBe(true);
  });

  it("sends a branch-only change as the branch list", async () => {
    const { fetchMock } = await open({ person: ravi(), fetchMock: serve(json(200, ravi({ branchIds: [B1, B2] }))) });
    await tick(box(B2));
    await press(button(dialog(), "Save changes"));
    const [patch] = sent(fetchMock);
    expect([...patch.body.branchIds].sort()).toEqual([B1, B2]);
    expect(Object.keys(patch.body).sort()).toEqual(["branchIds", "expectedBranchIds"]);
    expect(patch.body.expectedBranchIds).toEqual([B1]);
  });

  it("holds the hidden permissions through a toggle of a visible one, all the way to the request", async () => {
    const hidden: PermissionKey[] = [...ROLE_PRESETS.Cashier, "store.status"];
    const { fetchMock } = await open({
      me: makeMe(),
      person: ravi({ permissions: hidden }),
      fetchMock: serve(json(200, ravi({ permissions: hidden.filter((k) => k !== "store.status") }))),
    });
    await tick(box("store.status"));
    await press(button(dialog(), "Save changes"));
    const [patch] = sent(fetchMock);
    expect([...patch.body.permissions].sort()).toEqual([...ROLE_PRESETS.Cashier].sort());
  });

  it("keeps at least one branch for a manager", async () => {
    const { fetchMock } = await open({ me: managerMe(), person: ravi() });
    await tick(box(B1));
    await press(button(dialog(), "Save changes"));
    expect(dialog().textContent).toContain("Choose at least one of your branches.");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("says that archived branches are not listed and stay assigned", async () => {
    await open({ person: ravi() });
    expect(dialog().textContent).toContain("Archived branches aren't listed here. They stay assigned.");
  });

  it("keeps the typed name and shows the API's message when the save fails", async () => {
    await open({ person: ravi(), fetchMock: serve(apiError(403, "STAFF_HAS_MORE_ACCESS", "This person has more access than you can change.")) });
    typeInto(field(mounted!.container, "Name"), "Ravi K");
    await press(button(dialog(), "Save changes"));
    expect(dialog().textContent).toContain("This person has more access than you can change.");
    expect((field(mounted!.container, "Name") as HTMLInputElement).value).toBe("Ravi K");
  });

  it("does not close while a save is running", async () => {
    let finish!: (r: Response) => void;
    const pending = new Promise<Response>((resolve) => (finish = resolve));
    const { onClose } = await open({ person: ravi(), fetchMock: serve(() => pending) });
    typeInto(field(mounted!.container, "Name"), "Ravi K");
    await press(button(dialog(), "Save changes"));
    await act(async () => document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })));
    expect(onClose).not.toHaveBeenCalled();
    await act(async () => finish(json(200, ravi({ name: "Ravi K" }))));
  });

  it("a typed name is kept through erase and retype", async () => {
    const { fetchMock } = await open({ person: ravi(), fetchMock: serve(json(200, ravi({ name: "Ravi K" }))) });
    typeInto(field(mounted!.container, "Name"), "");
    typeInto(field(mounted!.container, "Name"), "Ravi K");
    await press(button(dialog(), "Save changes"));
    expect(sent(fetchMock)[0].body).toEqual({ name: "Ravi K" });
  });
});

describe("StaffModal password reset", () => {
  it("is a separate part that says it signs the person out and what they must do next", async () => {
    await open({ person: ravi() });
    expect(dialog().textContent).toContain("Reset password");
    expect(dialog().textContent).toContain("signs Ravi Kumar out");
    expect(dialog().textContent).toContain("choose a new password at their next login");
  });

  it("sends only the password, and does not close the dialog", async () => {
    const { fetchMock, onChanged, onClose } = await open({ person: ravi(), fetchMock: serve(json(200, ravi())) });
    typeInto(field(mounted!.container, "New password"), "Fresh-pass-2");
    await press(button(dialog(), "Reset password"));
    expect(sent(fetchMock)).toEqual([{ url: `/api/staff/${PERSON}`, method: "PATCH", body: { password: "Fresh-pass-2" } }]);
    expect(onChanged).toHaveBeenCalledWith(expect.objectContaining({ id: PERSON }));
    expect(onClose).not.toHaveBeenCalled();
  });

  it("refuses a short password and sends nothing", async () => {
    const { fetchMock } = await open({ person: ravi() });
    typeInto(field(mounted!.container, "New password"), "short");
    await press(button(dialog(), "Reset password"));
    expect(errorFor(field(mounted!.container, "New password"))).toBe("Passwords need at least 8 characters.");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("types, erases and retypes the new password", async () => {
    const { fetchMock } = await open({ person: ravi(), fetchMock: serve(json(200, ravi())) });
    typeInto(field(mounted!.container, "New password"), "Fresh");
    typeInto(field(mounted!.container, "New password"), "");
    typeInto(field(mounted!.container, "New password"), "Fresh-pass-2");
    await press(button(dialog(), "Reset password"));
    expect(sent(fetchMock)[0].body).toEqual({ password: "Fresh-pass-2" });
  });
});

// Fix round 1: the access an open dialog was based on, a newer version, and what a refusal does.
const STALE_BRANCH = "99999999-9999-4999-8999-999999999999";
const dialogText = () => dialog().textContent ?? "";
const branchBox = (id: string) => document.querySelector<HTMLInputElement>(`input[type="checkbox"][value="${id}"]`)!;

function mountWith(person: StaffRow | undefined, fetchMock: ReturnType<typeof serve>, me = makeMe()) {
  vi.stubGlobal("fetch", fetchMock);
  const onChanged = vi.fn();
  const onClose = vi.fn();
  const view = (p: StaffRow | undefined) => (
    <SessionProvider me={me}>
      <StaffModal person={p} choices={choices} onClose={onClose} onChanged={onChanged} />
    </SessionProvider>
  );
  mounted = mount(view(person));
  return { onChanged, onClose, rerender: (p: StaffRow) => mounted!.rerender(view(p)) };
}

describe("StaffModal fix round 1: the access it was opened with", () => {
  it("sends the expected access it opened with, not a newer version that arrived while open", async () => {
    const cashier = [...ROLE_PRESETS.Cashier];
    const fetchMock = serve(json(200, ravi()));
    const h = mountWith(ravi({ permissions: cashier }), fetchMock);
    await act(async () => {});
    await act(async () => h.rerender(ravi({ permissions: [...cashier, "store.settings"] })));

    expect(dialogText()).toContain("changed by someone else");
    await tick(box("store.status"));
    await press(button(dialog(), "Save changes"));

    const [patch] = sent(fetchMock);
    expect([...patch.body.expectedPermissions].sort()).toEqual([...cashier].sort());
    expect(patch.body.permissions).toEqual(expect.arrayContaining([...cashier, "store.status"]));
    expect(patch.body.permissions).not.toContain("store.settings");
  });

  it("on STAFF_CHANGED, shows the stored access and the API's message, and keeps the typed name", async () => {
    const stored = ravi({ permissions: [...ROLE_PRESETS.Cashier, "staff.manage"], branchIds: [B1, B2] });
    const message = "This person was changed by someone else. Check the details and save again.";
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) =>
      (init?.method ?? "GET") === "GET"
        ? json(200, _url === "/api/branches" ? choices : [stored])
        : apiError(409, "STAFF_CHANGED", message),
    );
    const h = mountWith(ravi(), fetchMock);
    typeInto(field(mounted!.container, "Name"), "Ravi K");
    await tick(box("store.status"));
    await press(button(dialog(), "Save changes"));

    expect(dialogText()).toContain(message);
    expect((field(mounted!.container, "Name") as HTMLInputElement).value).toBe("Ravi K");
    expect(box("staff.manage").checked).toBe(true);
    expect(box("store.status").checked).toBe(false);
    expect(branchBox(B2).checked).toBe(true);
    expect(h.onChanged).toHaveBeenLastCalledWith(null);
    expect(h.onClose).not.toHaveBeenCalled();
  });

  it("sends only the branches the checklist shows", async () => {
    const { fetchMock } = await open({ person: ravi({ branchIds: [B1, STALE_BRANCH] }), fetchMock: serve(json(200, ravi())) });
    await tick(box(B2));
    await press(button(dialog(), "Save changes"));
    const [patch] = sent(fetchMock);
    expect([...patch.body.branchIds].sort()).toEqual([B1, B2]);
  });

  it("refuses to save a manager's branch choice that is only a stale id", async () => {
    const { fetchMock } = await open({ me: managerMe(), person: ravi({ branchIds: [STALE_BRANCH] }) });
    typeInto(field(mounted!.container, "Name"), "Ravi K");
    await press(button(dialog(), "Save changes"));
    expect(dialogText()).toContain("Choose at least one of your branches.");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("StaffModal fix round 1: one busy state and no toast over the dialog", () => {
  it("disables Cancel and Save while a reset runs", async () => {
    let finish!: (r: Response) => void;
    const pending = new Promise<Response>((resolve) => (finish = resolve));
    await open({ person: ravi(), fetchMock: serve(() => pending) });
    typeInto(field(mounted!.container, "Name"), "Ravi K");
    typeInto(field(mounted!.container, "New password"), "Fresh-pass-2");
    await press(button(dialog(), "Reset password"));

    expect(button(dialog(), "Cancel").disabled).toBe(true);
    expect(button(dialog(), "Save changes").disabled).toBe(true);
    await act(async () => finish(json(200, ravi())));
  });

  it("disables Reset while a save runs", async () => {
    let finish!: (r: Response) => void;
    const pending = new Promise<Response>((resolve) => (finish = resolve));
    await open({ person: ravi(), fetchMock: serve(() => pending) });
    typeInto(field(mounted!.container, "New password"), "Fresh-pass-2");
    typeInto(field(mounted!.container, "Name"), "Ravi K");
    await press(button(dialog(), "Save changes"));

    expect(button(dialog(), "Reset password").disabled).toBe(true);
    await act(async () => finish(json(200, ravi({ name: "Ravi K" }))));
  });

  it("shows no toast for a new person, whose reminder is in the dialog", async () => {
    await open();
    await fillCreate(mounted!.container);
    await press(button(dialog(), "Add staff"));
    expect(dialogText()).toContain("temporary password");
    expect(toast).not.toHaveBeenCalledWith("Staff added", "success");
  });

  it("confirms a reset in the dialog, with no toast", async () => {
    vi.mocked(toast).mockClear();
    await open({ person: ravi(), fetchMock: serve(json(200, ravi())) });
    typeInto(field(mounted!.container, "New password"), "Fresh-pass-2");
    await press(button(dialog(), "Reset password"));
    expect(dialogText()).toContain("Password reset.");
    expect(toast).not.toHaveBeenCalled();
  });

  it("closes the dialog and sends the message to a toast when the person is gone", async () => {
    const message = "We couldn't find that. It may have been removed.";
    const { onClose } = await open({ person: ravi(), fetchMock: serve(apiError(404, "NOT_FOUND", message)) });
    typeInto(field(mounted!.container, "Name"), "Ravi K");
    await press(button(dialog(), "Save changes"));
    expect(onClose).toHaveBeenCalled();
    expect(toast).toHaveBeenCalledWith(message, "error");
  });
});

describe("StaffModal fix round 1: accessibility", () => {
  it("links the branch hint and error to the branches fieldset", async () => {
    await open({ me: managerMe() });
    await press(button(dialog(), "Add staff"));
    const fieldset = [...dialog().querySelectorAll("fieldset")].find((f) => f.querySelector("legend")?.textContent === "Branches")!;
    const described = (fieldset.getAttribute("aria-describedby") ?? "").split(" ");
    expect(described).toContain("staff-branches-hint");
    expect(described).toContain("staff-branches-error");
    expect(described.every((id) => document.getElementById(id))).toBe(true);
  });

  it("names the roles once, through the legend", async () => {
    await open();
    expect(document.querySelector('[role="group"][aria-label="Roles"]')).toBeNull();
  });

  it("gives the show-password control one label and no aria-pressed", async () => {
    await open();
    const show = button(dialog(), "Show password");
    expect(show.getAttribute("aria-pressed")).toBeNull();
  });
});

// Fix round 1b: a branch the row holds but the page does not offer is never sent, compared or dropped silently.
describe("StaffModal fix round 1b: a stored branch with no checkbox", () => {
  const OLD_DEPOT = branchRow({ id: STALE_BRANCH, name: "Old Depot", code: "OD" });
  const patches = (fetchMock: ReturnType<typeof vi.fn>) =>
    fetchMock.mock.calls
      .filter(([, init]) => (init as RequestInit | undefined)?.method === "PATCH")
      .map(([, init]) => JSON.parse(String((init as RequestInit).body)));

  it("sends only the name when only the name is edited", async () => {
    const fetchMock = serve(json(200, ravi({ name: "Ravi Z", branchIds: [B1, STALE_BRANCH] })));
    await open({ person: ravi({ branchIds: [B1, STALE_BRANCH] }), fetchMock });
    typeInto(field(mounted!.container, "Name"), "Ravi Z");
    await press(button(dialog(), "Save changes"));
    expect(Object.keys(patches(fetchMock)[0])).toEqual(["name"]);
  });

  it("sends only the shown branches as expected; after STAFF_CHANGED the hidden branch appears, ticked, and the next save sends it", async () => {
    const msg = "This person was changed by someone else. Check the details and save again.";
    const serverRow = ravi({ branchIds: [B1, STALE_BRANCH] });
    let patchCount = 0;
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      if (method === "PATCH") {
        patchCount += 1;
        return patchCount === 1 ? apiError(409, "STAFF_CHANGED", msg) : json(200, serverRow);
      }
      if (url === "/api/staff") return json(200, [serverRow]);
      if (url === "/api/branches") return json(200, [...choices, OLD_DEPOT]);
      throw new Error(`unexpected ${method} ${url}`);
    });
    await open({ person: ravi({ branchIds: [B1, STALE_BRANCH] }), fetchMock });

    await tick(box(B2));
    await press(button(dialog(), "Save changes"));
    expect([...patches(fetchMock)[0].branchIds].sort()).toEqual([B1, B2]);
    expect(patches(fetchMock)[0].expectedBranchIds).toEqual([B1]);
    expect(dialogText()).toContain(msg);
    expect(box(STALE_BRANCH).checked).toBe(true);

    await tick(box(B2));
    await press(button(dialog(), "Save changes"));
    const second = patches(fetchMock)[1];
    expect([...second.branchIds].sort()).toEqual([B1, B2, STALE_BRANCH].sort());
    expect([...second.expectedBranchIds].sort()).toEqual([B1, STALE_BRANCH].sort());
  });

  it("saves a name change when a branch was archived while the dialog was open", async () => {
    const fetchMock = serve(json(200, ravi({ name: "Ravi Z", branchIds: [B1] })));
    const { onClose } = await open({ person: ravi({ branchIds: [B1, B2] }), fetchMock });
    typeInto(field(mounted!.container, "Name"), "Ravi Z");
    await press(button(dialog(), "Save changes"));
    expect(patches(fetchMock)[0]).toEqual({ name: "Ravi Z" });
    expect(onClose).toHaveBeenCalled();
  });
});

// Fix round 2: the checklist is the branch list the server gives, not the session's older list of the manager's branches.
describe("StaffModal fix round 2: a branch the session does not list yet", () => {
  const QUAY = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
  const QUAY_ROW = branchRow({ id: QUAY, name: "Quay", code: "QY" });
  const patchBodies = (fetchMock: ReturnType<typeof vi.fn>) =>
    fetchMock.mock.calls
      .filter(([, init]) => (init as RequestInit | undefined)?.method === "PATCH")
      .map(([, init]) => JSON.parse(String((init as RequestInit).body)));

  it("shows Quay after the refusal re-reads branches, and the next save sends it", async () => {
    const msg = "This person was changed by someone else. Check the details and save again.";
    const serverRow = ravi({ branchIds: [B1, QUAY] });
    let patchCount = 0;
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      if (method === "PATCH") {
        patchCount += 1;
        return patchCount === 1 ? apiError(409, "STAFF_CHANGED", msg) : json(200, serverRow);
      }
      if (url === "/api/staff") return json(200, [serverRow]);
      if (url === "/api/branches") return json(200, [...choices, QUAY_ROW]);
      throw new Error(`unexpected ${method} ${url}`);
    });
    const { onChanged } = await open({ me: managerMe(), person: ravi({ branchIds: [B1, QUAY] }), fetchMock });

    expect(box(QUAY)).toBeNull();
    await tick(box(B2));
    await press(button(dialog(), "Save changes"));
    expect(dialogText()).toContain(msg);
    expect(box(QUAY).checked).toBe(true);
    expect(onChanged).toHaveBeenCalledWith(null);

    await tick(box(B2));
    await press(button(dialog(), "Save changes"));
    expect([...patchBodies(fetchMock)[1].branchIds].sort()).toEqual([B1, B2, QUAY].sort());
    expect([...patchBodies(fetchMock)[1].expectedBranchIds].sort()).toEqual([B1, QUAY].sort());
  });
});

// Fix round 2: a refused save hands the list the stored row before it reloads, so a reload that fails cannot leave old access on screen.
describe("StaffModal fix round 2: the list gets the stored row before the reload", () => {
  // A list that keeps the row it was given. Its reload fails, so only a row handed over with onChanged updates it.
  function ListWithFailingReload({ start, onChanged }: { start: StaffRow; onChanged: (row: StaffRow | null) => void }) {
    const [person, setPerson] = useState<StaffRow>(start);
    return (
      <SessionProvider me={makeMe()}>
        <StaffModal
          person={person}
          choices={choices}
          onClose={vi.fn()}
          onChanged={(row) => {
            onChanged(row);
            if (row) setPerson(row);
          }}
        />
      </SessionProvider>
    );
  }

  it("hands the stored row over before the reload, and shows no stale 'Now' notice when the reload fails", async () => {
    const stored = ravi({ permissions: [...ROLE_PRESETS.Cashier, "staff.manage"], branchIds: [B1, B2] });
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if ((init?.method ?? "GET") !== "GET") return apiError(409, "STAFF_CHANGED", "This person was changed by someone else. Check the details and save again.");
      if (url === "/api/branches") return json(200, choices);
      return json(200, [stored]);
    });
    vi.stubGlobal("fetch", fetchMock);
    const onChanged = vi.fn();
    mounted = mount(<ListWithFailingReload start={ravi()} onChanged={onChanged} />);
    await act(async () => {});
    await tick(box("store.status"));
    await press(button(dialog(), "Save changes"));
    await act(async () => {});

    const calls = onChanged.mock.calls.map(([row]) => row);
    // The first call is the stored row, and the last is the reload request.
    expect(calls[0]).toEqual(expect.objectContaining({ id: PERSON, permissions: stored.permissions, branchIds: stored.branchIds }));
    expect(calls.at(-1)).toBeNull();
    expect(dialogText()).not.toContain("Now:");
  });
});

describe("StaffModal No access", () => {
  it("clears every permission, the ones the grid does not show included", async () => {
    const hiddenToo = [...ROLE_PRESETS.Cashier, "salary.view" as const];
    const { fetchMock } = await open({ person: ravi({ permissions: hiddenToo }), fetchMock: serve(json(200, ravi({ permissions: [] }))) });
    await press(button(dialog(), "No access"));
    expect(button(dialog(), "No access").getAttribute("aria-pressed")).toBe("true");
    await press(button(dialog(), "Save changes"));
    const [patch] = sent(fetchMock);
    expect(patch.body).toEqual({ permissions: [], expectedPermissions: hiddenToo });
  });

  it("is accepted for a manager's own staff, so the save is not refused", async () => {
    const { fetchMock, onChanged } = await open({
      me: managerMe(),
      person: ravi({ permissions: [...ROLE_PRESETS.Cashier] }),
      fetchMock: serve(json(200, ravi({ permissions: [] }))),
    });
    await press(button(dialog(), "No access"));
    await press(button(dialog(), "Save changes"));
    expect(sent(fetchMock)[0].body.permissions).toEqual([]);
    expect(onChanged).toHaveBeenCalledWith(expect.objectContaining({ id: PERSON, permissions: [] }));
  });
});

describe("StaffModal return rights", () => {
  it("offers both, each in plain words", async () => {
    await open();
    for (const part of ["Take returns and exchanges", "Take goods back or swap them, within the shop's return rules", "Return outside the rules", "Take back past the time limit, or a product that can't be returned"]) {
      expect(dialog().textContent).toContain(part);
    }
  });
});
