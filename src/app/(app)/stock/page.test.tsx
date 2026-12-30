// @vitest-environment jsdom
import { describe, expect, it, vi, afterEach } from "vitest";
import { SessionProvider } from "@/components/system/SessionProvider.tsx";
import { BranchGate } from "@/components/system/BranchGate.tsx";
import { ROLE_PRESETS } from "@/shared/permissions.ts";
import { ERROR_MESSAGES } from "@/shared/errors.ts";
import { makeMe, mount } from "@/test/dom.tsx";
import { Topbar } from "@/components/layout/Topbar.tsx";
import StockPage from "./page.tsx";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }), usePathname: () => "/stock", useSearchParams: () => new URLSearchParams() }));

let mounted: ReturnType<typeof mount> | undefined;
afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
  vi.unstubAllGlobals();
});

describe("Stock page", () => {
  it("says it is not allowed when the person has no stock.view", () => {
    mounted = mount(
      <SessionProvider me={makeMe({ role: "Staff", permissions: ROLE_PRESETS.Cashier, branches: [{ id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", name: "Main", code: "MN", isOpen: true }] })}>
        <StockPage />
      </SessionProvider>,
    );
    expect(mounted.container.textContent).toContain("You don't have permission to do that.");
    expect(mounted.container.textContent).toContain(ERROR_MESSAGES.FORBIDDEN);
  });

  it("shows its heading to someone with stock.view and a branch", () => {
    mounted = mount(
      <SessionProvider me={makeMe({ role: "Staff", permissions: ROLE_PRESETS.Storekeeper, branches: [{ id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", name: "Main", code: "MN", isOpen: true }] })}>
        {/* The page's name is in the top. */}
        <Topbar />
        <StockPage />
      </SessionProvider>,
    );
    expect(mounted.container.querySelector("h1")?.textContent).toBe("Stock");
  });

  it("shows only the branch notice, and makes no API call, to someone with stock.view and no branch", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    mounted = mount(
      <SessionProvider me={makeMe({ role: "Staff", permissions: ROLE_PRESETS.Storekeeper, branches: [] })}>
        <BranchGate>
          <StockPage />
        </BranchGate>
      </SessionProvider>,
    );
    expect(mounted.container.textContent).toContain("You have not been assigned to a branch.");
    expect(mounted.container.querySelector("h1")).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
