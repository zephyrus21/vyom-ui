// @vitest-environment jsdom
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { apiError, button, json, mount } from "@/test/dom.tsx";
import type { PlatformShopRow } from "@/shared/schemas.ts";
import { ShopList } from "./ShopList.tsx";

const SHOP_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const SHOP_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const row = (o: Partial<PlatformShopRow> & Pick<PlatformShopRow, "id" | "name" | "slug">): PlatformShopRow => ({
  status: "active",
  branchCount: 1,
  createdAt: "2026-12-01T10:00:00.000Z",
  ...o,
});

let mounted: ReturnType<typeof mount> | undefined;
afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const flush = () => act(async () => {});

describe("ShopList", () => {
  beforeEach(() => {
    vi.stubGlobal("location", { ...window.location, assign: vi.fn() });
  });

  it("lists each shop with its code, branches, status and created date, and labels suspended shops", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        json(200, [
          row({ id: SHOP_A, name: "Bakers Theory", slug: "bakers-theory", branchCount: 2 }),
          row({ id: SHOP_B, name: "Cafe Mocha", slug: "cafe-mocha", status: "suspended", branchCount: 1 }),
        ]),
      ),
    );
    mounted = mount(<ShopList />);
    await flush();
    const text = mounted.container.textContent ?? "";
    expect(text).toContain("Bakers Theory");
    expect(text).toContain("bakers-theory");
    expect(text).toContain("2 branches");
    expect(text).toContain("1 branch");
    expect(text).toContain("Suspended");
    expect(text).toContain("Active");
    expect(text).toContain("Dec 2026");
    const link = mounted.container.querySelector<HTMLAnchorElement>(`a[href="/admin/shops/${SHOP_A}"]`);
    expect(link?.textContent).toBe("Bakers Theory");
  });

  it("says what to do when there are no shops yet", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json(200, [])));
    mounted = mount(<ShopList />);
    await flush();
    expect(mounted.container.textContent).toContain("No shops yet. Use New shop to add the first one.");
  });

  it("shows loading, then a failure with a way to try again", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(apiError(500, "INTERNAL", "Something went wrong. Please try again."))
      .mockResolvedValueOnce(json(200, []));
    vi.stubGlobal("fetch", fetchMock);
    mounted = mount(<ShopList />);
    expect(mounted.container.textContent).toContain("Loading shops");
    await flush();
    expect(mounted.container.querySelector('[role="alert"]')?.textContent).toBe("Something went wrong. Please try again.");
    await act(async () => button(mounted!.container, "Try again").click());
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(mounted.container.textContent).toContain("No shops yet");
  });

  it("sends an admin whose session has ended to the admin sign-in", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => apiError(401, "UNAUTHENTICATED", "Please log in to continue.")));
    mounted = mount(<ShopList />);
    await flush();
    expect(window.location.assign).toHaveBeenCalledWith("/admin/login");
  });
});
