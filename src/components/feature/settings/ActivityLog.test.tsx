// @vitest-environment jsdom
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SessionProvider } from "@/components/system/SessionProvider.tsx";
import { B1, apiError, button, field, json, makeMe, mount, typeInto } from "@/test/dom.tsx";
import { ActivityLog } from "./ActivityLog.tsx";
import type { PermissionKey } from "@/shared/permissions.ts";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }), usePathname: () => "/settings" }));

const entry = (id: string, at: string, text: string, o: { who?: string | null; branch?: string | null } = {}) => ({
  id, at, text, kind: "stock", who: o.who === undefined ? "Asha" : o.who, branch: o.branch === undefined ? "Main" : o.branch,
});
const people = [{ id: "p1", name: "Asha" }];
const answer = (items: unknown[], next: string | null = null) => json(200, { items, next, people });

let fetchMock: ReturnType<typeof vi.fn<(url: string) => Promise<Response>>>;
let unmount: () => void;
const urls = () => fetchMock.mock.calls.map(([url]) => url);

async function open(me = makeMe()) {
  const mounted = mount(<SessionProvider me={me}><ActivityLog /></SessionProvider>);
  unmount = mounted.unmount;
  await act(async () => {});
  return mounted.container;
}
async function choose(container: HTMLElement, label: string, value: string) {
  const el = field(container, label) as unknown as HTMLSelectElement;
  await act(async () => {
    if (el instanceof HTMLSelectElement) {
      el.value = value;
      el.dispatchEvent(new Event("change", { bubbles: true }));
    } else typeInto(el, value);
  });
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-03-10T06:00:00Z")); // 11:30 on 10 March in the shop
  fetchMock = vi.fn(async (_url: string) => answer([]));
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  unmount();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("Activity log", () => {
  it("groups entries by the shop's day, each with time, person, branch and text", async () => {
    fetchMock.mockImplementation(async () =>
      answer([
        entry("1", "2026-03-09T19:00:00.000000Z", "After midnight"), // 00:30 on the 10th in the shop
        entry("2", "2026-03-09T04:00:00.000000Z", "Yesterday's", { who: null, branch: null }),
        entry("3", "2026-03-01T04:00:00.000000Z", "a".repeat(120)),
      ]),
    );
    const container = await open();
    expect([...container.querySelectorAll("h3")].map((h) => h.textContent)).toEqual(["Today", "Yesterday", "1 Mar 2026"]);
    const rows = [...container.querySelectorAll("li")];
    expect(rows[0]!.textContent).toMatch(/12:30.*Asha · Main.*After midnight/i);
    expect(rows[1]!.textContent).toContain("A deleted login");
    expect(rows[1]!.textContent).not.toContain("Main");
    expect(rows[2]!.querySelector("p")!.className).toContain("[overflow-wrap:anywhere]");
  });

  it("asks with the chosen filters, offers the people of the first page, and clears from Nothing found", async () => {
    const container = await open();
    expect(container.textContent).toContain("There is no activity to show yet.");
    await choose(container, "Person", "p1");
    await choose(container, "Branch", B1);
    await choose(container, "Kind", "money");
    await choose(container, "From", "2026-03-01");
    await choose(container, "To", "2026-03-05");
    expect(urls().at(-1)).toBe(`/api/activity?person=p1&branch=${B1}&kind=money&from=2026-03-01&to=2026-03-05`);
    expect(container.textContent).toContain("Nothing found");
    await act(async () => button(container, "Clear filters").click());
    expect(urls().at(-1)).toBe("/api/activity");
    expect(container.textContent).not.toContain("Nothing found");
  });

  it("adds the next page below what is there, keeping the people", async () => {
    fetchMock.mockImplementation(async (url) =>
      url.includes("before=1") ? json(200, { items: [entry("2", "2026-03-01T04:00:00Z", "Older")], next: null }) : answer([entry("1", "2026-03-10T04:00:00Z", "Newer")], "1"),
    );
    const container = await open();
    await act(async () => button(container, "Show more").click());
    expect([...container.querySelectorAll("li p")].map((p) => p.textContent)).toEqual(["Newer", "Older"]);
    expect([...container.querySelectorAll("#activity-person option")].map((o) => o.textContent)).toEqual(["Everyone", "Asha"]);
    expect(container.textContent).not.toContain("Show more");
  });

  it("offers the kinds Consumables and Assets", async () => {
    const container = await open();
    const options = [...container.querySelectorAll("#activity-kind option")].map((o) => o.textContent);
    expect(options.slice(1, 4)).toEqual(["Stock and products", "Consumables", "Assets"]);
    await choose(container, "Kind", "assets");
    expect(urls().at(-1)).toContain("kind=assets");
  });

  it.each([
    [[], []],
    [["consumables.view"], ["Consumables"]],
    [["assets.view"], ["Assets"]],
  ] satisfies [PermissionKey[], string[]][])("offers of Consumables and Assets only what one may see: %j", async (permissions, offered) => {
    const container = await open(makeMe({ role: "Staff", permissions: ["activity.view", ...permissions] }));
    const options = [...container.querySelectorAll("#activity-kind option")].map((o) => o.textContent!);
    expect(options.filter((o) => o === "Consumables" || o === "Assets")).toEqual(offered);
    expect(options).toContain("Stock and products");
  });

  it("never lets a slow older answer replace a newer one", async () => {
    const waiting: ((r: Response) => void)[] = [];
    fetchMock.mockImplementation(() => new Promise<Response>((resolve) => waiting.push(resolve)));
    const container = await open();
    await choose(container, "Kind", "money");
    await act(async () => waiting[1]!(answer([entry("2", "2026-03-10T04:00:00Z", "Newer")])));
    await act(async () => waiting[0]!(answer([entry("1", "2026-03-10T04:00:00Z", "Older")])));
    expect(container.textContent).toContain("Newer");
    expect(container.textContent).not.toContain("Older");
  });

  it("does not leave the old entries under filters that could not be read", async () => {
    fetchMock.mockImplementationOnce(async () => answer([entry("1", "2026-03-10T04:00:00Z", "Of every kind")]));
    const container = await open();
    fetchMock.mockImplementationOnce(async () => apiError(500, "INTERNAL", "It broke."));
    await choose(container, "Kind", "money");
    expect(container.textContent).toContain("It broke.");
    expect(container.textContent).not.toContain("Of every kind");
  });

  it("says why it could not load, and tries again", async () => {
    fetchMock.mockImplementationOnce(async () => apiError(500, "INTERNAL", "It broke."));
    const container = await open();
    expect(container.textContent).toContain("It broke.");
    await act(async () => button(container, "Try again").click());
    expect(container.textContent).toContain("There is no activity to show yet.");
  });
});
