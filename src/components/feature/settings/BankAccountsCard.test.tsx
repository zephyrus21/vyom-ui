// @vitest-environment jsdom
import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SessionProvider } from "@/components/system/SessionProvider.tsx";
import { apiError, button, field, json, makeMe, mount, typeInto } from "@/test/dom.tsx";
import { BankAccountsCard } from "./BankAccountsCard.tsx";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

const ID = "11111111-1111-4111-8111-111111111111";
let mounted: ReturnType<typeof mount> | undefined;
afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
  vi.unstubAllGlobals();
});
const press = (name: string) => act(async () => button(document.body, name).click());
const type = (label: string, value: string) => act(async () => typeInto(field(document.body, label), value));

describe("BankAccountsCard", () => {
  it("adds, renames and puts away accounts, showing why the server refuses", async () => {
    const writes: [string, string, unknown][] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      if (!init?.method || init.method === "GET") return json(200, { accounts: [{ id: ID, name: "Bank", archived: false, inUse: true }], branches: [] });
      const body = JSON.parse(init.body as string);
      writes.push([init.method, url, body]);
      return "archived" in body ? apiError(409, "IN_USE", "A branch still uses this account.") : json(200, { id: ID });
    }));
    mounted = mount(
      <SessionProvider me={makeMe()}>
        <BankAccountsCard />
      </SessionProvider>,
    );
    await act(async () => {});
    await press("Add account");
    await type("Name", "Paytm");
    await press("Add");
    await press("Rename");
    await type("Name", "HDFC");
    await press("Save");
    await press("Put away");
    await press("Put it away");
    expect(document.body.textContent).toContain("A branch still uses this account.");
    expect(writes).toEqual([
      ["POST", "/api/bank-accounts", { name: "Paytm" }],
      ["PATCH", `/api/bank-accounts/${ID}`, { name: "HDFC" }],
      ["PATCH", `/api/bank-accounts/${ID}`, { archived: true }],
    ]);
  });
});
