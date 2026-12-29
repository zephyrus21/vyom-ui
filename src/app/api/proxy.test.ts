import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ERROR_MESSAGES } from "@/shared/errors.ts";
import { DELETE, GET, PATCH, POST, PUT } from "./[...path]/route.ts";

const API = "http://api.internal:4000";
const SECRET = "s".repeat(32);

type Upstream = { headers?: HeadersInit; body?: BodyInit | null; status?: number };

// Replaces fetch with a stub that answers with `reply`, and returns the mock so tests can read what was sent.
function upstream(reply: Upstream = {}) {
  const mock = vi.fn(async (_url: string | URL, _init?: RequestInit) => {
    return new Response(reply.body ?? "{}", {
      status: reply.status ?? 200,
      headers: reply.headers ?? { "content-type": "application/json" },
    });
  });
  vi.stubGlobal("fetch", mock);
  return mock;
}

const sentTo = (mock: ReturnType<typeof upstream>) => new URL(String(mock.mock.calls[0][0]));
const sentInit = (mock: ReturnType<typeof upstream>) => mock.mock.calls[0][1] as RequestInit;
const sentHeaders = (mock: ReturnType<typeof upstream>) => new Headers(sentInit(mock).headers);

beforeEach(() => {
  vi.stubEnv("API_URL", API);
  vi.stubEnv("PROXY_SECRET", SECRET);
  vi.stubEnv("CLIENT_IP_HEADER", "x-real-ip");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("proxy headers", () => {
  it("replaces a forged x-proxy-secret and x-client-ip with its own values", async () => {
    const mock = upstream();
    await GET(
      new Request("http://ui.test/api/me", {
        headers: { "x-proxy-secret": "forged", "x-client-ip": "6.6.6.6", "x-real-ip": "203.0.113.7" },
      }),
    );
    const headers = sentHeaders(mock);
    expect(headers.get("x-proxy-secret")).toBe(SECRET);
    expect(headers.get("x-client-ip")).toBe("203.0.113.7");
  });

  it("omits x-client-ip when CLIENT_IP_HEADER is unset, even if the browser sent one", async () => {
    vi.stubEnv("CLIENT_IP_HEADER", "");
    const mock = upstream();
    await GET(new Request("http://ui.test/api/me", { headers: { "x-client-ip": "6.6.6.6", "x-real-ip": "203.0.113.7" } }));
    expect(sentHeaders(mock).has("x-client-ip")).toBe(false);
    expect(sentHeaders(mock).get("x-proxy-secret")).toBe(SECRET);
  });

  it("forwards only the headers the API needs", async () => {
    const mock = upstream();
    await POST(
      new Request("http://ui.test/api/branch/status", {
        method: "POST",
        headers: {
          cookie: "vyom_session=abc",
          "content-type": "application/json",
          "x-branch-id": "b1",
          origin: "http://ui.test",
          "user-agent": "test",
        },
        body: "{}",
      }),
    );
    const headers = sentHeaders(mock);
    expect(headers.get("cookie")).toBe("vyom_session=abc");
    expect(headers.get("content-type")).toBe("application/json");
    expect(headers.get("x-branch-id")).toBe("b1");
    expect(headers.has("origin")).toBe(false);
    expect(headers.has("user-agent")).toBe(false);
  });

  it("does not follow redirects and passes the redirect status on", async () => {
    const mock = upstream({ status: 302, headers: { location: "http://elsewhere.test/" } });
    const res = await GET(new Request("http://ui.test/api/me"));
    expect(sentInit(mock).redirect).toBe("manual");
    expect(res.status).toBe(302);
  });
});

describe("proxy response", () => {
  it("passes two set-cookie headers through as separate lines", async () => {
    upstream({
      headers: new Headers([
        ["content-type", "application/json"],
        ["set-cookie", "a=1; Path=/; HttpOnly"],
        ["set-cookie", "b=2; Path=/; HttpOnly"],
      ]),
    });
    const res = await GET(new Request("http://ui.test/api/me"));
    expect(res.headers.getSetCookie()).toEqual(["a=1; Path=/; HttpOnly", "b=2; Path=/; HttpOnly"]);
  });

  it("preserves a binary body and the caching and safety headers", async () => {
    const bytes = new Uint8Array([0, 1, 2, 127, 128, 254, 255]);
    upstream({
      body: bytes,
      headers: {
        "content-type": "image/png",
        "cache-control": "public, max-age=31536000, immutable",
        "x-content-type-options": "nosniff",
      },
    });
    const res = await GET(new Request("http://ui.test/api/public/shops/bakers/logo?v=1"));
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(bytes);
    expect(res.headers.get("content-type")).toBe("image/png");
    expect(res.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
  });

  it("passes retry-after on a rate-limited reply", async () => {
    upstream({ status: 429, headers: { "content-type": "application/json", "retry-after": "300" } });
    const res = await POST(new Request("http://ui.test/api/auth/login", { method: "POST", body: "{}" }));
    expect(res.status).toBe(429);
    expect(res.headers.get("retry-after")).toBe("300");
  });

  it("returns 502 in the standard error shape when the API cannot be reached", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new TypeError("fetch failed"))));
    const res = await GET(new Request("http://ui.test/api/me"));
    expect(res.status).toBe(502);
    const text = await res.text();
    expect(JSON.parse(text)).toEqual({
      error: { code: "INTERNAL", message: ERROR_MESSAGES.INTERNAL },
      requestId: expect.any(String),
    });
    expect(text).not.toContain(API);
  });
});

describe("proxy path", () => {
  it("sends the method, body and query to the API", async () => {
    const mock = upstream();
    await POST(new Request("http://ui.test/api/auth/login?x=1", { method: "POST", body: '{"a":1}' }));
    expect(sentTo(mock).pathname).toBe("/auth/login");
    expect(sentTo(mock).search).toBe("?x=1");
    expect(sentInit(mock).method).toBe("POST");
    expect(await new Response(sentInit(mock).body as BodyInit).text()).toBe('{"a":1}');
  });

  it.each([
    "/api/health",
    "/api/health/",
    "/api//health",
    "/api///health",
    "/api/%68ealth",
    "/api/%2Fhealth",
    "/api/HEALTH",
    "/api/./health",
    "/api/%2e/health",
    "/api/public/%2e%2e/health",
    "/api/public/..%2Fhealth",
    "/api/%2e%2e%2fhealth",
    "/api/public/../../health",
    "/health",
  ])("refuses %s without calling the API", async (path) => {
    const mock = upstream();
    const res = await GET(new Request(`http://ui.test${path}`));
    expect(res.status).toBe(404);
    expect(mock).not.toHaveBeenCalled();
  });

  it.each(["/api//evil.example.com/x", "/api/%2f%2fevil.example.com/x", "/api/%40evil.example.com/x", "/api/@evil.example.com/x"])(
    "keeps %s on the API host",
    async (path) => {
      const mock = upstream();
      await GET(new Request(`http://ui.test${path}`));
      const url = sentTo(mock);
      expect(url.origin).toBe(API);
      expect(url.pathname.startsWith("/evil.example.com") || url.pathname.startsWith("/%40evil")).toBe(true);
    },
  );
});

describe("proxy methods", () => {
  // The methods vyom-api's routes use: app.get/post/patch/delete and scope.put (PUT /shop/logo).
  it("exports every method the API's routes use", async () => {
    const route = await import("./[...path]/route.ts");
    for (const method of ["GET", "POST", "PUT", "PATCH", "DELETE"] as const) {
      expect(typeof route[method]).toBe("function");
    }
  });

  it("sends a binary PUT to the API byte for byte", async () => {
    const mock = upstream();
    const bytes = new Uint8Array([0, 255, 137, 80, 78, 71, 13, 10, 128, 1]);
    await PUT(new Request("http://ui.test/api/shop/logo", { method: "PUT", headers: { "content-type": "image/png" }, body: bytes }));
    expect(sentInit(mock).method).toBe("PUT");
    expect(new Uint8Array(sentInit(mock).body as ArrayBuffer)).toEqual(bytes);
  });

  it.each(["POST", "PUT", "PATCH", "DELETE"] as const)("refuses a cross-site %s with 403 before calling the API", async (method) => {
    const mock = upstream();
    const handlers = { POST, PUT, PATCH, DELETE };
    const res = await handlers[method](
      new Request("http://ui.test/api/auth/login", { method, headers: { "sec-fetch-site": "cross-site" } }),
    );
    expect(res.status).toBe(403);
    expect(JSON.parse(await res.text())).toEqual({
      error: { code: "FORBIDDEN", message: ERROR_MESSAGES.FORBIDDEN },
      requestId: expect.any(String),
    });
    expect(mock).not.toHaveBeenCalled();
  });

  it("allows a same-origin write and a cross-site read", async () => {
    upstream();
    const write = await POST(
      new Request("http://ui.test/api/auth/logout", { method: "POST", headers: { "sec-fetch-site": "same-origin" } }),
    );
    expect(write.status).toBe(200);
    const read = await GET(new Request("http://ui.test/api/me", { headers: { "sec-fetch-site": "cross-site" } }));
    expect(read.status).toBe(200);
  });
});

describe("proxy body limit and timeout", () => {
  const LIMIT = 1024 * 1024;
  const url = "http://ui.test/api/shop/logo";

  it("refuses a body over 1 MiB declared by content-length, without calling the API", async () => {
    const mock = upstream();
    const res = await PUT(new Request(url, { method: "PUT", body: new Uint8Array(LIMIT + 1) }));
    expect(res.status).toBe(413);
    expect(JSON.parse(await res.text())).toEqual({
      error: { code: "VALIDATION", message: expect.any(String) },
      requestId: expect.any(String),
    });
    expect(mock).not.toHaveBeenCalled();
  });

  it("stops a chunked body at 1 MiB even with no content-length", async () => {
    const mock = upstream();
    const chunk = new Uint8Array(512 * 1024);
    let sent = 0;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (sent === 4) return controller.close();
        sent += 1;
        controller.enqueue(chunk);
      },
    });
    const res = await POST(new Request(url, { method: "POST", body: stream, duplex: "half" } as RequestInit));
    expect(res.status).toBe(413);
    expect(mock).not.toHaveBeenCalled();
  });

  it("answers 408 when the body stalls, so a silent client cannot hold the request", async () => {
    vi.useFakeTimers();
    try {
      const mock = upstream();
      const stream = new ReadableStream<Uint8Array>({ start() {} });
      const pending = POST(new Request(url, { method: "POST", body: stream, duplex: "half" } as RequestInit));
      await vi.advanceTimersByTimeAsync(30_000);
      const res = await pending;
      expect(res.status).toBe(408);
      expect(mock).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("accepts a body at the limit", async () => {
    const mock = upstream();
    const res = await PUT(new Request(url, { method: "PUT", body: new Uint8Array(LIMIT) }));
    expect(res.status).toBe(200);
    expect(mock).toHaveBeenCalledOnce();
  });
});

describe("proxy logging", () => {
  it("logs a failed call with method and path, never the query, headers or secret", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new TypeError("fetch failed"))));
    await GET(new Request("http://ui.test/api/me?token=secret-query", { headers: { cookie: "vyom_session=abc" } }));
    const logged = log.mock.calls.flat().join("\n");
    expect(logged).toContain("GET /api/me");
    expect(logged).toContain("fetch failed");
    expect(logged).not.toContain("secret-query");
    expect(logged).not.toContain("vyom_session");
    expect(logged).not.toContain(SECRET);
    log.mockRestore();
  });

  it("names a missing env variable in the log", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubEnv("PROXY_SECRET", "");
    upstream();
    await GET(new Request("http://ui.test/api/me"));
    expect(log.mock.calls.flat().join("\n")).toContain("PROXY_SECRET is not set");
    log.mockRestore();
  });
});

describe("proxy time limits", () => {
  const IMPORT = "http://ui.test/api/products/import?key=00000000-0000-4000-8000-000000000001";

  it("gives the product import 100 s for the API's answer and every other call 30 s", async () => {
    const timeout = vi.spyOn(AbortSignal, "timeout");
    try {
      upstream();
      await POST(new Request(IMPORT, { method: "POST", body: "x" }));
      await GET(new Request("http://ui.test/api/products"));
      await POST(new Request("http://ui.test/api/products/import/preview", { method: "POST", body: "x" }));
      expect(timeout.mock.calls).toEqual([[100_000], [30_000], [30_000]]);
    } finally {
      timeout.mockRestore();
    }
  });

  it("lets a product import body stall for 30 s, then answers 408 after 100 s", async () => {
    vi.useFakeTimers();
    try {
      const mock = upstream();
      const stream = new ReadableStream<Uint8Array>({ start() {} });
      let settled = false;
      const pending = POST(new Request(IMPORT, { method: "POST", body: stream, duplex: "half" } as RequestInit)).then((res) => {
        settled = true;
        return res;
      });
      await vi.advanceTimersByTimeAsync(30_000);
      expect(settled).toBe(false);
      await vi.advanceTimersByTimeAsync(70_000);
      expect((await pending).status).toBe(408);
      expect(mock).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("still answers 408 for any other stalled body after 30 s", async () => {
    vi.useFakeTimers();
    try {
      const mock = upstream();
      const stream = new ReadableStream<Uint8Array>({ start() {} });
      const pending = POST(new Request("http://ui.test/api/auth/login", { method: "POST", body: stream, duplex: "half" } as RequestInit));
      await vi.advanceTimersByTimeAsync(30_000);
      expect((await pending).status).toBe(408);
      expect(mock).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("does not extend the 100 s to a path that only starts like the import", async () => {
    const timeout = vi.spyOn(AbortSignal, "timeout");
    try {
      upstream();
      await POST(new Request("http://ui.test/api/products/import/preview", { method: "POST", body: "x" }));
      await GET(new Request("http://ui.test/api/products/import"));
      expect(timeout.mock.calls.flat()).toEqual([30_000, 30_000]);
    } finally {
      timeout.mockRestore();
    }
  });

  it("gives an answer of Vyom AI 5 minutes, and passes each piece on as it comes", async () => {
    const timeout = vi.spyOn(AbortSignal, "timeout");
    try {
      let push!: (text: string) => void;
      const body = new ReadableStream<Uint8Array>({ start: (c) => void (push = (text) => c.enqueue(new TextEncoder().encode(text))) });
      upstream({ body, headers: { "content-type": "application/x-ndjson" } });
      const res = await POST(new Request("http://ui.test/api/ai/ask", { method: "POST", body: "{}" }));
      push("first\n");
      const { value } = await res.body!.getReader().read(); // the body is still open
      expect(new TextDecoder().decode(value)).toBe("first\n");
      expect(timeout.mock.calls).toEqual([[300_000]]);
    } finally {
      timeout.mockRestore();
    }
  });
});
