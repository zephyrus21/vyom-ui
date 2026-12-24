import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { beforeEach, describe, expect, it, vi } from "vitest";

// Runs public/sw.js as the browser would, with stubs for the service worker globals. The file itself is not changed for tests.
const SOURCE = readFileSync(fileURLToPath(new URL("../../public/sw.js", import.meta.url)), "utf8");
const ORIGIN = "https://vyom.test";
const OFFLINE_BODY = "<h1>You're offline</h1>";

type Listener = (event: object) => void;
interface Options {
  version?: string; // undefined: registered without ?v=, as when the build value is missing
  gate?: Promise<void>; // when set, caches.open waits for it, the way a slow disk would
}

function loadWorker(network: (request: Request) => Promise<Response>, { version, gate }: Options = {}) {
  const listeners = new Map<string, Listener>();
  const caches = new Map<string, Map<string, Response>>();
  const fetchMock = vi.fn(network);
  const skipWaiting = vi.fn();
  const claim = vi.fn();
  const waits: Promise<unknown>[] = [];

  const cacheApi = (name: string) => {
    if (!caches.has(name)) caches.set(name, new Map());
    const entries = caches.get(name)!;
    return {
      add: vi.fn(async (url: string) => {
        entries.set(new URL(url, ORIGIN).href, new Response(OFFLINE_BODY, { headers: { "content-type": "text/html" } }));
      }),
      put: vi.fn(async (request: Request, response: Response) => {
        // A real cache stores the body bytes; reading the stored copy proves it was not already consumed.
        entries.set(request.url, new Response(await response.arrayBuffer(), { headers: response.headers }));
      }),
      match: async (request: Request | string) => entries.get(typeof request === "string" ? new URL(request, ORIGIN).href : request.url),
    };
  };
  const cachesApi = {
    open: vi.fn(async (name: string) => {
      if (gate) await gate;
      return cacheApi(name);
    }),
    keys: vi.fn(async () => [...caches.keys()]),
    delete: vi.fn(async (name: string) => caches.delete(name)),
    match: vi.fn(async (request: Request | string) => {
      for (const entries of caches.values()) {
        const key = typeof request === "string" ? new URL(request, ORIGIN).href : request.url;
        if (entries.has(key)) return entries.get(key);
      }
      return undefined;
    }),
  };

  const self = {
    location: new URL(`${ORIGIN}/sw.js${version === undefined ? "" : `?v=${version}`}`),
    addEventListener: (type: string, listener: Listener) => listeners.set(type, listener),
    skipWaiting,
    clients: { claim },
  };
  new Function("self", "caches", "fetch", "Response", SOURCE)(self, cachesApi, fetchMock, Response);

  // Dispatches a fetch event and returns what the worker passed to respondWith (undefined when it let the request through).
  // Promises given to waitUntil are collected in `waits`, as the browser keeps the worker alive for them.
  async function fetchEvent(request: Request) {
    let answer: Promise<Response> | undefined;
    listeners.get("fetch")!({
      request,
      respondWith: (promise: Promise<Response>) => (answer = promise),
      waitUntil: (promise: Promise<unknown>) => waits.push(promise),
    });
    return answer ? await answer : undefined;
  }

  async function lifecycle(type: "install" | "activate") {
    const pending: Promise<unknown>[] = [];
    listeners.get(type)!({ waitUntil: (promise: Promise<unknown>) => pending.push(promise) });
    await Promise.all(pending);
  }

  return { caches, fetchMock, skipWaiting, claim, fetchEvent, lifecycle, cachesApi, waits };
}

const get = (path: string, init: RequestInit = {}) => new Request(new URL(path, ORIGIN), { method: "GET", ...init });
// Node cannot build a Request in navigate mode, and the worker reads only these three fields.
const navigate = (path: string) => ({ url: new URL(path, ORIGIN).href, method: "GET", mode: "navigate" }) as unknown as Request;
const page = (body: string) => new Response(body, { status: 200, headers: { "content-type": "text/html" } });
const script = (body: string, init: ResponseInit = {}) =>
  new Response(body, { status: 200, headers: { "content-type": "text/javascript" }, ...init });
const cachedNames = (worker: ReturnType<typeof loadWorker>) => [...worker.caches.keys()];

describe("service worker: which requests it answers", () => {
  let worker: ReturnType<typeof loadWorker>;

  beforeEach(() => {
    worker = loadWorker(async () => page("<html>network</html>"), { version: "v1" });
  });

  it("leaves POST requests to the network", async () => {
    const answer = await worker.fetchEvent(new Request(new URL("/settings", ORIGIN), { method: "POST" }));
    expect(answer).toBeUndefined();
  });

  it("leaves cross-origin requests to the network", async () => {
    const answer = await worker.fetchEvent(get("https://elsewhere.test/_next/static/a.js"));
    expect(answer).toBeUndefined();
  });

  it.each(["/api/me", "/api/public/shops/acme/logo?v=3", "/manifest/acme", "/manifest/_", "/icons/icon-192.png"])(
    "leaves %s to the network, never caching it",
    async (path) => {
      const answer = await worker.fetchEvent(get(path));
      expect(answer).toBeUndefined();
      expect([...worker.caches.values()].flatMap((entries) => [...entries.keys()])).toEqual([]);
    },
  );

  it("leaves client-side navigation data (RSC payloads) to the network, never caching it", async () => {
    const answer = await worker.fetchEvent(get("/settings?_rsc=abc", { headers: { RSC: "1" } }));
    expect(answer).toBeUndefined();
    expect(worker.caches.size).toBe(0);
  });

  it("passes a page load through to the network and caches nothing from it", async () => {
    const answer = await worker.fetchEvent(navigate("/settings"));
    expect(await answer!.text()).toBe("<html>network</html>");
    expect(worker.caches.size).toBe(0);
  });

  it("shows offline.html when a page load cannot reach the network", async () => {
    worker = loadWorker(
      async () => {
        throw new TypeError("Failed to fetch");
      },
      { version: "v1" },
    );
    await worker.lifecycle("install");
    const answer = await worker.fetchEvent(navigate("/settings"));
    expect(await answer!.text()).toBe(OFFLINE_BODY);
  });

  it("caches build assets the first time they load, and serves them from the cache after", async () => {
    worker = loadWorker(async () => script("console.log(1)"), { version: "v1" });
    const first = await worker.fetchEvent(get("/_next/static/chunks/a.js"));
    expect(await first!.text()).toBe("console.log(1)");
    await Promise.all(worker.waits);
    const second = await worker.fetchEvent(get("/_next/static/chunks/a.js"));
    expect(await second!.text()).toBe("console.log(1)");
    expect(worker.fetchMock).toHaveBeenCalledTimes(1);
  });

  it("does not cache a failed build asset", async () => {
    worker = loadWorker(async () => new Response("missing", { status: 404 }), { version: "v1" });
    await worker.fetchEvent(get("/_next/static/chunks/gone.js"));
    await Promise.all(worker.waits);
    expect(worker.caches.size).toBe(0);
  });

  it("does not cache a build asset that was redirected", async () => {
    const redirected = script("moved");
    Object.defineProperty(redirected, "redirected", { value: true });
    worker = loadWorker(async () => redirected, { version: "v1" });
    const answer = await worker.fetchEvent(get("/_next/static/chunks/moved.js"));
    expect(await answer!.text()).toBe("moved");
    await Promise.all(worker.waits);
    expect(worker.caches.size).toBe(0);
  });

  it("does not cache an HTML answer under a build-asset path", async () => {
    worker = loadWorker(async () => new Response("<html>sign in</html>", { status: 200, headers: { "content-type": "text/html; charset=utf-8" } }), {
      version: "v1",
    });
    await worker.fetchEvent(get("/_next/static/chunks/html.js"));
    await Promise.all(worker.waits);
    expect(worker.caches.size).toBe(0);
  });
});

describe("service worker: storing a build file while the page reads it", () => {
  it("stores the build file even though the page reads the body before the cache is open", async () => {
    // caches.open is held until the page has read the answer, as a real browser can do with a slow disk.
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const worker = loadWorker(async () => script("console.log(4)"), { version: "v1", gate });

    const answer = await worker.fetchEvent(get("/_next/static/chunks/d.js"));
    expect(await answer!.text()).toBe("console.log(4)");
    release();
    await Promise.all(worker.waits);

    expect(worker.caches.get("vyom-static-v1")?.get(`${ORIGIN}/_next/static/chunks/d.js`)).toBeDefined();
    const stored = await worker.caches.get("vyom-static-v1")!.get(`${ORIGIN}/_next/static/chunks/d.js`)!.text();
    expect(stored).toBe("console.log(4)");
  });

  it("still answers with the asset when the cache write is refused, and raises no error", async () => {
    const worker = loadWorker(async () => script("console.log(2)"), { version: "v1" });
    worker.cachesApi.open.mockRejectedValueOnce(new Error("quota exceeded"));
    const answer = await worker.fetchEvent(get("/_next/static/chunks/b.js"));
    expect(await answer!.text()).toBe("console.log(2)");
    // A rejected write is caught inside the worker, so waiting for it must not reject.
    await expect(Promise.all(worker.waits)).resolves.toBeDefined();
  });
});

describe("service worker: versions", () => {
  it("names its cache after the version in its own address", async () => {
    const worker = loadWorker(async () => page(""), { version: "2026-12-23-abc" });
    await worker.lifecycle("install");
    expect(cachedNames(worker)).toEqual(["vyom-static-2026-12-23-abc"]);
  });

  it("still works without a version, under a fallback name", async () => {
    const worker = loadWorker(async () => script("console.log(3)"));
    await worker.lifecycle("install");
    expect(cachedNames(worker)).toEqual(["vyom-static-dev"]);
    const answer = await worker.fetchEvent(get("/_next/static/chunks/c.js"));
    expect(await answer!.text()).toBe("console.log(3)");
  });

  it("removes every cache but its own on activation, so an old version's files do not pile up", async () => {
    const worker = loadWorker(async () => page(""), { version: "v2" });
    worker.caches.set("vyom-static-v1", new Map());
    worker.caches.set("bt-pages-v1", new Map());
    await worker.lifecycle("install");
    await worker.lifecycle("activate");
    expect(cachedNames(worker)).toEqual(["vyom-static-v2"]);
  });
});

describe("service worker: lifecycle", () => {
  it("installs by caching only offline.html, and does not take over early", async () => {
    const worker = loadWorker(async () => page(""), { version: "v1" });
    await worker.lifecycle("install");
    expect(worker.cachesApi.open).toHaveBeenCalledWith("vyom-static-v1");
    expect([...worker.caches.get("vyom-static-v1")!.keys()]).toEqual([`${ORIGIN}/offline.html`]);
    expect(worker.skipWaiting).not.toHaveBeenCalled();
    expect(worker.claim).not.toHaveBeenCalled();
  });
});
