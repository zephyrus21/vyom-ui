import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { config, proxy } from "./proxy.ts";

const API = "http://api.internal:4000";

beforeEach(() => {
  vi.stubEnv("API_URL", API);
  vi.stubEnv("PROXY_SECRET", "s".repeat(32));
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("page proxy: session refresh", () => {
  it("calls /me with the session cookie and copies each set-cookie onto the page response", async () => {
    const mock = vi.fn(
      async (_url: string | URL, _init?: RequestInit) =>
        new Response("{}", {
          status: 200,
          headers: new Headers([
            ["set-cookie", "better-auth.session_token=new; Path=/; Expires=Thu, 01 Jan 2027 00:00:00 GMT"],
            ["set-cookie", "vyom_other=1; Path=/"],
          ]),
        }),
    );
    vi.stubGlobal("fetch", mock);
    const res = await proxy(new NextRequest("http://ui.test/settings", { headers: { cookie: "better-auth.session_token=old" } }));
    expect(String(mock.mock.calls[0][0])).toBe(`${API}/me`);
    expect(res.headers.getSetCookie()).toEqual([
      "better-auth.session_token=new; Path=/; Expires=Thu, 01 Jan 2027 00:00:00 GMT",
      "vyom_other=1; Path=/",
    ]);
  });

  it("does nothing for a request with no session cookie", async () => {
    const mock = vi.fn();
    vi.stubGlobal("fetch", mock);
    const res = await proxy(new NextRequest("http://ui.test/login"));
    expect(mock).not.toHaveBeenCalled();
    expect(res.headers.getSetCookie()).toEqual([]);
  });

  it("lets the page continue, and logs the failure, when /me cannot be reached", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new TypeError("fetch failed"))));
    const res = await proxy(new NextRequest("http://ui.test/settings", { headers: { cookie: "better-auth.session_token=old" } }));
    expect(res.status).toBe(200);
    expect(log.mock.calls.flat().join("\n")).toContain("GET /me");
  });
});

describe("page proxy: timing and matching", () => {
  it("gives /me three seconds, then lets the page render without the session refresh", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubGlobal(
      "fetch",
      vi.fn(
        (_url: string | URL, init?: RequestInit) =>
          new Promise((_resolve, reject) => {
            init?.signal?.addEventListener("abort", () => reject(new DOMException("timed out", "TimeoutError")));
          }),
      ),
    );
    const started = Date.now();
    const res = await proxy(new NextRequest("http://ui.test/settings", { headers: { cookie: "better-auth.session_token=old" } }));
    const elapsed = Date.now() - started;
    expect(res.status).toBe(200);
    expect(elapsed).toBeGreaterThanOrEqual(2900);
    expect(elapsed).toBeLessThan(4000);
    expect(log.mock.calls.flat().join("\n")).toContain("GET /me");
  }, 10_000);

  it("still skips the router's own prefetches", () => {
    expect(config.matcher[0].missing).toEqual([{ type: "header", key: "next-router-prefetch" }]);
  });
});

describe("page proxy: platform sessions", () => {
  it("checks an /admin page with /platform/me, so the platform session is refreshed like a shop one", async () => {
    const mock = vi.fn(
      async (_url: string | URL, _init?: RequestInit) =>
        new Response("{}", { status: 200, headers: new Headers([["set-cookie", "better-auth.session_token=new; Path=/"]]) }),
    );
    vi.stubGlobal("fetch", mock);
    const res = await proxy(new NextRequest("http://ui.test/admin/shops/x", { headers: { cookie: "better-auth.session_token=old" } }));
    expect(String(mock.mock.calls[0][0])).toBe(`${API}/platform/me`);
    expect(res.headers.getSetCookie()).toEqual(["better-auth.session_token=new; Path=/"]);
  });

  it("keeps checking shop pages with /me, including a path that only starts with the same letters", async () => {
    const mock = vi.fn(async (_url: string | URL, _init?: RequestInit) => new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", mock);
    await proxy(new NextRequest("http://ui.test/administrators", { headers: { cookie: "better-auth.session_token=old" } }));
    expect(String(mock.mock.calls[0][0])).toBe(`${API}/me`);
  });
});

// The matcher is a regular expression over the path. A path it matches runs the session refresh above.
const runsProxy = (path: string) => new RegExp(`^${config.matcher[0].source}$`).test(path);

describe("page proxy: matcher", () => {
  it.each(["/settings", "/login/acme", "/admin", "/change-password"])("runs for the page %s", (path) => {
    expect(runsProxy(path)).toBe(true);
  });

  it.each(["/sw.js", "/offline.html", "/icons/icon-192.png", "/icons/apple-touch-icon.png", "/manifest/acme", "/manifest/_", "/api/me", "/_next/static/a.js"])(
    "does not run for %s",
    (path) => {
      expect(runsProxy(path)).toBe(false);
    },
  );
});
