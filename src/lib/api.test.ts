// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, BRANCH_REFUSED, SESSION_ENDED } from "./api.ts";

const reply = (status: number, code: string) =>
  vi.fn(async () => new Response(JSON.stringify({ error: { code, message: `m ${code}` }, requestId: "r" }), { status }));

beforeEach(() => {
  vi.stubGlobal("fetch", reply(403, "SHOP_SUSPENDED"));
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("api: session-ended events", () => {
  it.each(["SHOP_SUSPENDED", "USER_ARCHIVED", "PASSWORD_CHANGE_REQUIRED", "UNAUTHENTICATED"])(
    "announces %s so the signed-in page can reload",
    async (code) => {
      vi.stubGlobal("fetch", reply(403, code));
      const seen: unknown[] = [];
      const listener = (event: Event) => seen.push((event as CustomEvent).detail);
      window.addEventListener(SESSION_ENDED, listener);
      await expect(api("GET", "/me")).rejects.toMatchObject({ code });
      window.removeEventListener(SESSION_ENDED, listener);
      expect(seen).toEqual([`m ${code}`]);
    },
  );

  it("does not announce a failed login, so the login form is unaffected", async () => {
    vi.stubGlobal("fetch", reply(401, "BAD_LOGIN"));
    const listener = vi.fn();
    window.addEventListener(SESSION_ENDED, listener);
    await expect(api("POST", "/auth/login", {})).rejects.toMatchObject({ code: "BAD_LOGIN" });
    window.removeEventListener(SESSION_ENDED, listener);
    expect(listener).not.toHaveBeenCalled();
  });

  it("still announces a refused branch as before", async () => {
    vi.stubGlobal("fetch", reply(403, "BRANCH_NOT_ALLOWED"));
    const listener = vi.fn();
    window.addEventListener(BRANCH_REFUSED, listener);
    await expect(api("GET", "/branches")).rejects.toMatchObject({ code: "BRANCH_NOT_ALLOWED" });
    window.removeEventListener(BRANCH_REFUSED, listener);
    expect(listener).toHaveBeenCalledOnce();
  });
});

describe("api: request bodies", () => {
  it("sends a picture as its own bytes, with the picture's own content type", async () => {
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const picture = new Blob([new Uint8Array([1, 2, 3])], { type: "image/png" });
    await api("PUT", "/shop/logo", picture);
    const init = fetchMock.mock.calls[0][1] as RequestInit;
    expect(init.body).toBe(picture);
    expect((init.headers as Record<string, string>)["content-type"]).toBe("image/png");
  });
});
