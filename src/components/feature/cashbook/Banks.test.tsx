// @vitest-environment jsdom
import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SessionProvider } from "@/components/system/SessionProvider.tsx";
import { useGet } from "@/lib/cashbook.ts";
import { button, field, json, makeMe, mount, typeInto } from "@/test/dom.tsx";
import { Banks } from "./Banks.tsx";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

const check = { id: "33333333-3333-4333-8333-333333333333", at: "2026-12-24T10:00:00.000Z", by: "Asha", shown: "9950.00", book: "10000.00", difference: "-50.00", recorded: false };
const account = { id: "11111111-1111-4111-8111-111111111111", name: "HDFC current", archived: false, balance: "10000.00", lastCheck: null };

let mounted: ReturnType<typeof mount> | undefined;
afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
  vi.unstubAllGlobals();
});
const press = (name: string) => act(async () => button(document.body, name).click());

// The page asks for the accounts and hands them on.
function Harness() {
  const banks = useGet<Parameters<typeof Banks>[0]["banks"]["data"] & object>("/cashbook/banks");
  return <Banks closed={false} banks={banks} onChanged={() => banks.reload()} />;
}
describe("Banks", () => {
  it("checks against the bank, shows the difference with the hint, and records it", async () => {
    let now: object = account;
    const posts: [string, Record<string, unknown>][] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method !== "POST") return json(200, { accounts: [now] });
      posts.push([url, JSON.parse(init.body as string)]);
      const recorded = url.endsWith("/difference");
      now = { ...account, balance: recorded ? "9950.00" : "10000.00", lastCheck: { ...check, recorded } };
      return json(201, { check: { ...check, recorded }, balance: "10000.00" });
    }));
    mounted = mount(
      <SessionProvider me={makeMe()}>
        <Harness />
      </SessionProvider>,
    );
    await act(async () => {});
    expect(document.body.textContent).toContain("Per the book₹10,000");
    await press("Check against the bank");
    expect(document.body.textContent).toContain("The first check sets the starting balance");
    // A phone's decimal keypad has no minus sign, and an overdraft needs one.
    expect(field(document.body, "Balance the bank shows").getAttribute("inputmode")).toBe("text");
    await act(async () => typeInto(field(document.body, "Balance the bank shows"), "9950"));
    await press("Save check");
    expect(posts[0]).toEqual([`/api/cashbook/banks/${account.id}/checks`, expect.objectContaining({ shown: "9950.00" })]);
    expect(document.body.textContent).toContain("Last checked₹9,950 · 24 Dec");
    expect(document.body.textContent).toContain("Difference then− ₹50");
    expect(document.body.textContent).toContain("The bank showed ₹50 less than the book.");
    expect(document.body.textContent).toContain("Card or UPI money still on its way");
    await press("Record the difference");
    await press("Record it");
    expect(posts[1]![0]).toBe(`/api/cashbook/checks/${check.id}/difference`);
    expect(document.body.textContent).not.toContain("Record the difference");
    expect(document.body.textContent).toContain("Recorded in the book.");
  });
});
