// @vitest-environment jsdom
import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SessionProvider } from "@/components/system/SessionProvider.tsx";
import { apiError, json, makeMe, mount } from "@/test/dom.tsx";
import { settle } from "@/test/stock.tsx";
import { OwnPayCard } from "./OwnPayCard.tsx";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
afterEach(() => vi.unstubAllGlobals());

const box = () => document.querySelector<HTMLInputElement>('input[role="switch"]')!;

describe("staff see their own pay", () => {
  it("saves at once, and goes back with the reason when saving fails", async () => {
    let fail = false;
    const sent: unknown[] = [];
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method === "PATCH") {
        sent.push(JSON.parse(init.body as string));
        return fail ? apiError(500, "INTERNAL", "Something went wrong.") : json(200, { staffSeeOwn: false });
      }
      return json(200, { staffSeeOwn: true });
    }));
    const view = mount(<SessionProvider me={makeMe()}><OwnPayCard /></SessionProvider>);
    await settle();
    expect(document.body.textContent).toContain("Staff see their own attendance and pay");
    expect(box().checked).toBe(true);
    act(() => box().click());
    await settle();
    expect([sent, box().checked]).toEqual([[{ staffSeeOwn: false }], false]);
    fail = true;
    act(() => box().click());
    await settle();
    expect(box().checked).toBe(false);
    expect(document.querySelector('[role="alert"]')!.textContent).toBe("Something went wrong.");
    view.unmount();
  });
});
