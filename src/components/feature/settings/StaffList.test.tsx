// @vitest-environment jsdom
import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SessionProvider } from "@/components/system/SessionProvider.tsx";
import { ROLE_PRESETS } from "@/shared/permissions.ts";
import type { BranchRow, StaffRow } from "@/shared/schemas.ts";
import { B1, B2, apiError, branchRow, button, json, makeMe, mount } from "@/test/dom.tsx";
import { StaffList } from "./StaffList.tsx";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

const B3 = "cccccccc-0000-4000-8000-000000000003";
const ME = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const RAVI = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
const MEENA = "ffffffff-ffff-4fff-8fff-ffffffffffff";

const OWNER_ROW: StaffRow = {
  id: ME,
  userId: "owner",
  name: "Owner Person",
  role: "Owner",
  permissions: [],
  branchIds: [],
  archivedAt: null,
  canEdit: false,
};
const staff = (o: Partial<StaffRow> & Pick<StaffRow, "id" | "name" | "userId">): StaffRow => ({
  role: "Staff",
  permissions: [...ROLE_PRESETS.Cashier],
  branchIds: [B1],
  archivedAt: null,
  canEdit: true,
  ...o,
});
const ravi = staff({ id: RAVI, name: "Ravi Kumar", userId: "ravi" });
const meena = staff({ id: MEENA, name: "Meena Iyer", userId: "meena", branchIds: [B2], archivedAt: "2026-12-01T00:00:00.000Z" });
const branches: BranchRow[] = [
  branchRow({ id: B1, name: "Main", code: "MN" }),
  branchRow({ id: B2, name: "Annex", code: "AN" }),
  branchRow({ id: B3, name: "Old", code: "OL", archivedAt: "2026-11-01T00:00:00.000Z" }),
];
const managerMe = () => makeMe({ role: "Staff", permissions: ["staff.manage"], branches: [{ id: B1, name: "Main", code: "MN", isOpen: true }] });

let mounted: ReturnType<typeof mount> | undefined;
afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
  vi.unstubAllGlobals();
});

type Extra = (url: string, init: RequestInit) => Response | Promise<Response>;

// Serves the list and branch reads; other calls go to `extra`, or fail loudly.
const serve = (rows: StaffRow[], extra?: Extra, { staffFailures = 0 }: { staffFailures?: number } = {}) => {
  let failures = staffFailures;
  return vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? "GET";
    if (method === "GET" && url === "/api/staff") {
      if (failures > 0) {
        failures -= 1;
        return apiError(500, "INTERNAL", "Something went wrong. Please try again.");
      }
      return json(200, rows);
    }
    if (method === "GET" && url === "/api/branches") return json(200, branches);
    if (extra) return extra(url, init ?? {});
    throw new Error(`unexpected ${method} ${url}`);
  });
};

const renderList = async (me = makeMe(), fetchMock = serve([OWNER_ROW, ravi, meena])) => {
  vi.stubGlobal("fetch", fetchMock);
  mounted = mount(
    <SessionProvider me={me}>
      <StaffList />
    </SessionProvider>,
  );
  await act(async () => {});
  return fetchMock;
};

const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]')!;
const hasButton = (text: string) => [...document.querySelectorAll("button")].some((b) => b.textContent?.trim() === text || b.getAttribute("aria-label") === text);
const rowOf = (name: string) => [...document.querySelectorAll("li")].find((li) => li.textContent?.includes(name))!;
const requests = (fetchMock: ReturnType<typeof serve>) =>
  fetchMock.mock.calls.map(([url, init]) => ({ url: String(url), method: (init as RequestInit | undefined)?.method ?? "GET" }));

describe("StaffList", () => {
  it("shows archive actions to the Owner only", async () => {
    await renderList();
    expect(hasButton("Archive Ravi Kumar")).toBe(true);
    await act(async () => mounted!.unmount());
    mounted = undefined;
    await renderList(managerMe(), serve([ravi]));
    expect(hasButton("Archive Ravi Kumar")).toBe(false);
    expect(hasButton("Delete Ravi Kumar")).toBe(false);
  });

  it("shows All branches for the Owner's row, with no buttons on it", async () => {
    await renderList();
    expect(rowOf("Owner Person").textContent).toContain("All branches");
    expect(rowOf("Owner Person").querySelectorAll("button")).toHaveLength(0);
  });

  it("names a staff member's branches", async () => {
    await renderList();
    expect(rowOf("Ravi Kumar").textContent).toContain("Main");
  });

  it("lists archived people apart, and offers delete only for them", async () => {
    await renderList();
    expect(document.body.textContent).toContain("Archived");
    expect(hasButton("Restore Meena Iyer")).toBe(true);
    expect(hasButton("Delete Meena Iyer")).toBe(true);
    expect(hasButton("Delete Ravi Kumar")).toBe(false);
  });

  it("asks before archiving, names the person and says they are signed out; then moves their row", async () => {
    const archived = { ...ravi, archivedAt: "2026-12-23T10:00:00.000Z" };
    const fetchMock = await renderList(makeMe(), serve([OWNER_ROW, ravi, meena], (url, init) =>
      url === `/api/staff/${RAVI}/archive` && init.method === "POST" ? json(200, archived) : json(404, { error: { code: "NOT_FOUND", message: "x" } }),
    ));
    await act(async () => button(document.body, "Archive Ravi Kumar").click());
    expect(dialog().textContent).toContain("Archive Ravi Kumar?");
    expect(dialog().textContent).toContain("signed out");
    expect(requests(fetchMock).some((r) => r.method === "POST")).toBe(false);
    await act(async () => button(dialog(), "Archive").click());
    expect(fetchMock.mock.calls[fetchMock.mock.calls.length - 1][1]).toMatchObject({ method: "POST", body: JSON.stringify({ archived: true }) });
    expect(hasButton("Restore Ravi Kumar")).toBe(true);
  });

  it("shows the API's message in the archive dialog when it is refused", async () => {
    await renderList(makeMe(), serve([OWNER_ROW, ravi], () => apiError(403, "FORBIDDEN", "You don't have permission to do that.")));
    await act(async () => button(document.body, "Archive Ravi Kumar").click());
    await act(async () => button(dialog(), "Archive").click());
    expect(dialog().textContent).toContain("You don't have permission to do that.");
  });

  it("asks before deleting, says it cannot be undone, and removes the row once deleted", async () => {
    const fetchMock = await renderList(makeMe(), serve([OWNER_ROW, ravi, meena], (url, init) =>
      url === `/api/staff/${MEENA}` && init.method === "DELETE" ? new Response(null, { status: 204 }) : json(404, { error: { code: "NOT_FOUND", message: "x" } }),
    ));
    await act(async () => button(document.body, "Delete Meena Iyer").click());
    expect(dialog().textContent).toContain("Delete Meena Iyer?");
    expect(dialog().textContent).toContain("can't be undone");
    expect(requests(fetchMock).some((r) => r.method === "DELETE")).toBe(false);
    await act(async () => button(dialog(), "Delete").click());
    expect(requests(fetchMock).filter((r) => r.method === "DELETE")).toEqual([{ url: `/api/staff/${MEENA}`, method: "DELETE" }]);
    expect(document.body.textContent).not.toContain("Meena Iyer");
  });

  it("offers Edit only where the API allows it, and opens the editor for that person", async () => {
    await renderList(makeMe(), serve([OWNER_ROW, ravi, { ...staff({ id: MEENA, name: "Neha Rao", userId: "neha" }), canEdit: false }]));
    expect(hasButton("Edit Neha Rao")).toBe(false);
    await act(async () => button(document.body, "Edit Ravi Kumar").click());
    expect(dialog().textContent).toContain("Edit Ravi Kumar");
  });

  it("points a person's own row to My account, with no Edit", async () => {
    await renderList(managerMe(), serve([staff({ id: ME, name: "Manager Me", userId: "manager", canEdit: false, branchIds: [B1] })]));
    expect(rowOf("Manager Me").textContent).toContain("This is you. Change your password in My account.");
    expect(hasButton("Edit Manager Me")).toBe(false);
  });

  it("shows a failure with Try again, and loads again when asked", async () => {
    const fetchMock = serve([OWNER_ROW], undefined, { staffFailures: 1 });
    await renderList(makeMe(), fetchMock);
    expect(document.body.textContent).toContain("Something went wrong. Please try again.");
    await act(async () => button(document.body, "Try again").click());
    expect(rowOf("Owner Person")).toBeDefined();
  });

  it("tells a staff manager what to do when no one is listed", async () => {
    await renderList(managerMe(), serve([]));
    expect(document.body.textContent).toContain("No staff in your branches yet. Use Add staff to give someone a login.");
  });

  // The server limits the branch list to what the signed-in person may see; the checklist is that list, active only.
  it("offers the active branches the branch list gives, whatever the session lists", async () => {
    await renderList(managerMe(), serve([ravi]));
    await act(async () => button(document.body, "Add staff").click());
    const offered = [...dialog().querySelectorAll<HTMLInputElement>("input[type=checkbox]")].map((el) => el.value);
    expect(offered.filter((v) => branches.some((b) => b.id === v))).toEqual([B1, B2]);
  });

  // Fix round 1: a failed re-read, focus in dialogs, and what the delete copy says about the log.
  it("keeps the list on screen when a re-read fails, with the error and Try again above it", async () => {
    const base = serve([OWNER_ROW, ravi, meena]);
    let failing = false;
    const fetchMock = vi.fn((url: string, init?: RequestInit) =>
      failing && url === "/api/staff" && (init?.method ?? "GET") === "GET"
        ? Promise.resolve(apiError(500, "INTERNAL", "Something went wrong. Please try again."))
        : base(url, init),
    );
    await renderList(makeMe(), fetchMock as unknown as ReturnType<typeof serve>);
    failing = true;
    await act(async () => mounted!.rerender(<SessionProvider me={makeMe()}><StaffList /></SessionProvider>));

    const alert = document.querySelector('[role="alert"]')!;
    expect(alert.textContent).toContain("Something went wrong. Please try again.");
    expect(hasButton("Try again")).toBe(true);
    expect(rowOf("Ravi Kumar")).toBeTruthy();
    expect(alert.compareDocumentPosition(rowOf("Ravi Kumar")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("starts focus on Cancel in the archive confirmation", async () => {
    await renderList();
    await act(async () => document.querySelector<HTMLButtonElement>('button[aria-label="Archive Ravi Kumar"]')!.click());
    expect(document.activeElement?.textContent).toBe("Cancel");
  });

  it("moves focus off the page body after a person is deleted", async () => {
    const fetchMock = await renderList(makeMe(), serve([OWNER_ROW, ravi, meena], (_url, init) =>
      init.method === "DELETE" ? new Response(null, { status: 204 }) : new Response("{}", { status: 404 }),
    ));
    await act(async () => document.querySelector<HTMLButtonElement>('button[aria-label="Delete Meena Iyer"]')!.click());
    await act(async () => button(dialog(), "Delete").click());
    expect(requests(fetchMock)).toContainEqual({ url: `/api/staff/${MEENA}`, method: "DELETE" });
    expect(document.activeElement).not.toBe(document.body);
  });

  it("says the activity log entries stay but no longer name who made them", async () => {
    await renderList();
    await act(async () => document.querySelector<HTMLButtonElement>('button[aria-label="Delete Meena Iyer"]')!.click());
    expect(dialog().textContent).toContain("stay, but no longer name who made them");
  });
});
