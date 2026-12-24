// @vitest-environment jsdom
import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SessionProvider } from "@/components/system/SessionProvider.tsx";
import { apiError, B1, B2, branchRow, button, json, makeMe, mount } from "@/test/dom.tsx";
import { BranchesCard } from "./BranchesCard.tsx";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

let mounted: ReturnType<typeof mount> | undefined;
afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
  vi.unstubAllGlobals();
});

// Serves the list on GET and the given reply on any other call.
const serve = (rows: ReturnType<typeof branchRow>[], reply?: Response) =>
  vi.fn(async (_url: string, init?: RequestInit) => (init?.method && init.method !== "GET" && reply ? reply : json(200, rows)));

const rows = [
  branchRow({ id: B1, name: "Main", code: "MN" }),
  branchRow({ id: B2, name: "Annex", code: "AN", isOpen: false }),
];

const renderCard = async () => {
  mounted = mount(<SessionProvider me={makeMe()}><BranchesCard /></SessionProvider>);
  await act(async () => {});
};

describe("BranchesCard archive", () => {
  it("asks first, and names the branch", async () => {
    const fetchMock = serve(rows);
    vi.stubGlobal("fetch", fetchMock);
    await renderCard();
    await act(async () => button(document.body, "Archive Annex").click());
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain("Archive Annex?");
    expect(fetchMock.mock.calls.some(([, init]) => (init as RequestInit | undefined)?.method === "POST")).toBe(false);
  });

  it("shows the reason when the last active branch cannot be archived", async () => {
    vi.stubGlobal(
      "fetch",
      serve([branchRow({ id: B1, name: "Main", code: "MN" })], apiError(409, "LAST_BRANCH", "The last active branch can't be archived. Add or restore another branch first.")),
    );
    await renderCard();
    await act(async () => button(document.body, "Archive Main").click());
    await act(async () => button(document.body, "Archive branch").click());
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain(
      "The last active branch can't be archived. Add or restore another branch first.",
    );
  });
});
