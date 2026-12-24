import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "./api.ts";
import { getBranding, getMe, getPlatformMe } from "./server-api.ts";

// What the page passes in: the request's cookie and the edge's client-IP header.
const incoming = () => new Headers({ cookie: "vyom_session=abc", "x-real-ip": "203.0.113.7" });

const SECRET = "s".repeat(32);
const reply = (status: number, body: unknown = {}) =>
  vi.fn(async () => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }));

beforeEach(() => {
  vi.stubEnv("API_URL", "http://api.internal:4000");
  vi.stubEnv("PROXY_SECRET", SECRET);
  vi.stubEnv("CLIENT_IP_HEADER", "x-real-ip");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("getMe", () => {
  it("sends the request's cookie, the proxy secret and the client IP", async () => {
    const mock = reply(200, { user: {} });
    vi.stubGlobal("fetch", mock);
    await getMe(incoming());
    const [url, init] = mock.mock.calls[0] as unknown as [string, RequestInit];
    const headers = new Headers(init.headers);
    expect(String(url)).toBe("http://api.internal:4000/me");
    expect(headers.get("cookie")).toBe("vyom_session=abc");
    expect(headers.get("x-proxy-secret")).toBe(SECRET);
    expect(headers.get("x-client-ip")).toBe("203.0.113.7");
  });

  it("returns null only for a 401", async () => {
    vi.stubGlobal("fetch", reply(401, { error: { code: "UNAUTHENTICATED", message: "x" }, requestId: "r" }));
    await expect(getMe(incoming())).resolves.toBeNull();
  });

  it("throws the API's own message for a suspended shop", async () => {
    vi.stubGlobal(
      "fetch",
      reply(403, { error: { code: "SHOP_SUSPENDED", message: "This shop is suspended at the moment. Please contact support." }, requestId: "r" }),
    );
    const error = await getMe(incoming()).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).code).toBe("SHOP_SUSPENDED");
    expect((error as ApiError).message).toContain("suspended");
  });

  it("throws when the API cannot be reached, rather than reporting a logged-out user", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new TypeError("fetch failed"))));
    await expect(getMe(incoming())).rejects.toThrow();
  });
});

describe("getBranding", () => {
  it("returns null for an unknown shop code", async () => {
    vi.stubGlobal("fetch", reply(404, { error: { code: "SHOP_NOT_FOUND", message: "x" }, requestId: "r" }));
    await expect(getBranding("nobody", incoming())).resolves.toBeNull();
  });

  it("returns the branding of a shop", async () => {
    const branding = { slug: "bakers", name: "Bakers", tagline: "", theme: { primary: "#7c4a1e", background: "#fdf6ee" }, logoUrl: null };
    vi.stubGlobal("fetch", reply(200, branding));
    await expect(getBranding("bakers", incoming())).resolves.toEqual(branding);
  });
});

describe("getPlatformMe", () => {
  it("checks /platform/me with the request's cookie and returns the admin", async () => {
    const mock = reply(200, { name: "Asha", email: "admin@example.com" });
    vi.stubGlobal("fetch", mock);
    await expect(getPlatformMe(incoming())).resolves.toEqual({ name: "Asha", email: "admin@example.com" });
    const [url] = mock.mock.calls[0] as unknown as [string];
    expect(String(url)).toBe("http://api.internal:4000/platform/me");
  });

  it("returns null for a shop session, which the platform route refuses with a 401", async () => {
    vi.stubGlobal("fetch", reply(401, { error: { code: "UNAUTHENTICATED", message: "x" }, requestId: "r" }));
    await expect(getPlatformMe(incoming())).resolves.toBeNull();
  });
});

describe("a wrong PROXY_SECRET", () => {
  it("logs one line that names PROXY_SECRET, never its value, and still reports the API's 403", async () => {
    delete (globalThis as { __vyomServerApiLog?: unknown }).__vyomServerApiLog;
    vi.resetModules();
    const api = await import("./server-api.ts");
    const refusal = () =>
      reply(403, { error: { code: "BAD_PROXY_SECRET", message: "Something went wrong. Please try again." }, requestId: "r" });
    vi.stubGlobal("fetch", refusal());
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const first = await api.getMe(incoming()).catch((error: unknown) => error);
      await api.getMe(incoming()).catch(() => undefined);
      expect((first as { code?: unknown }).code).toBe("BAD_PROXY_SECRET");
      expect(log).toHaveBeenCalledTimes(1);
      const line = String(log.mock.calls[0][0]);
      expect(line).toContain("PROXY_SECRET");
      expect(line).not.toContain(SECRET);
    } finally {
      log.mockRestore();
    }
  });
});

describe("CLIENT_IP_HEADER in production", () => {
  it("logs at most once a minute when a request arrives without the header", async () => {
    delete (globalThis as { __vyomServerApiLog?: unknown }).__vyomServerApiLog;
    vi.resetModules();
    vi.stubEnv("NODE_ENV", "production");
    vi.useFakeTimers();
    const api = await import("./server-api.ts");
    vi.stubGlobal("fetch", reply(200, { name: "Bakers", slug: "bakers" }));
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const withoutHeader = () => new Headers({ "x-other": "1" });
    try {
      await api.getBranding("bakers", withoutHeader());
      await api.getBranding("bakers", withoutHeader());
      await api.getBranding("bakers", withoutHeader());
      expect(log).toHaveBeenCalledTimes(1);
      expect(String(log.mock.calls[0][0])).toContain("CLIENT_IP_HEADER");
      vi.advanceTimersByTime(61_000);
      await api.getBranding("bakers", withoutHeader());
      expect(log).toHaveBeenCalledTimes(2);
    } finally {
      log.mockRestore();
      vi.useRealTimers();
    }
  });

  it("stays quiet when the header is present, and outside production", async () => {
    vi.resetModules();
    const api = await import("./server-api.ts");
    vi.stubGlobal("fetch", reply(200, { name: "Bakers", slug: "bakers" }));
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      await api.getBranding("bakers", incoming());
      await api.getBranding("bakers", new Headers({ "x-other": "1" }));
      expect(log).not.toHaveBeenCalled();
    } finally {
      log.mockRestore();
    }
  });
});

describe("getBranding timeout", () => {
  it("gives the API call the timeout the caller asks for", async () => {
    vi.stubGlobal("fetch", reply(404, { error: { code: "SHOP_NOT_FOUND", message: "x" }, requestId: "r" }));
    const timeout = vi.spyOn(AbortSignal, "timeout");
    await getBranding("nobody", incoming(), 3_000);
    expect(timeout).toHaveBeenCalledWith(3_000);
    timeout.mockRestore();
  });
});
