import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_THEME } from "@/shared/theme.ts";
import { GET } from "./[slug]/route.ts";

const API = "http://api.internal:4000";
const SECRET = "s".repeat(32);

const branding = (over: Record<string, unknown> = {}) => ({
  slug: "acme",
  name: "Acme Stores",
  tagline: "",
  theme: { primary: "#1f5f99", background: "#f4f8fc" },
  logoUrl: null,
  ...over,
});

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

// Answers the two API calls the manifest makes: the branding (GET) and the logo's type (HEAD).
function api(branding: () => Response | Promise<Response>, logo: () => Response | Promise<Response> = () => new Response(null, { status: 404 })) {
  const mock = vi.fn(async (url: string | URL, init?: RequestInit) => {
    const path = new URL(String(url)).pathname;
    if (path.endsWith("/logo")) return logo();
    return branding();
  });
  vi.stubGlobal("fetch", mock);
  return mock;
}

const request = (slug: string) => GET(new Request(`https://vyom.test/manifest/${slug}`), { params: Promise.resolve({ slug }) });

const VYOM_ICONS = [
  { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
  { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
  { src: "/icons/icon-512-maskable.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
];

beforeEach(() => {
  vi.stubEnv("API_URL", API);
  vi.stubEnv("PROXY_SECRET", SECRET);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("GET /manifest/[slug]", () => {
  it("gives the shop's name, colours and logo, with the app's start page and identity", async () => {
    api(
      () => json(200, branding({ logoUrl: "/api/public/shops/acme/logo?v=3" })),
      () => new Response(null, { status: 200, headers: { "content-type": "image/webp" } }),
    );
    const res = await request("acme");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/manifest+json");
    expect(res.headers.get("cache-control")).toBe("public, max-age=60");
    const manifest = await res.json();
    expect(manifest).toMatchObject({
      name: "Acme Stores",
      short_name: "Acme Stores",
      id: "/",
      start_url: "/",
      scope: "/",
      display: "standalone",
      theme_color: "#1f5f99",
      background_color: "#f4f8fc",
    });
    expect(manifest.icons).toEqual([
      ...VYOM_ICONS,
      { src: "/api/public/shops/acme/logo?v=3", type: "image/webp" },
    ]);
    expect(manifest.icons.at(-1)).not.toHaveProperty("sizes");
  });

  it("shortens a long name for the icon label", async () => {
    api(() => json(200, branding({ name: "Supercalifragilisticexpialidocious Emporium" })));
    const manifest = await (await request("acme")).json();
    expect(manifest.name).toBe("Supercalifragilisticexpialidocious Emporium");
    expect(manifest.short_name.length).toBeLessThanOrEqual(12);
  });

  it("gives the Vyom defaults for an unknown slug, with status 200", async () => {
    api(() => json(404, { error: { code: "SHOP_NOT_FOUND", message: "x" }, requestId: "t" }));
    const res = await request("nobody");
    expect(res.status).toBe(200);
    const manifest = await res.json();
    expect(manifest).toMatchObject({
      name: "Vyom",
      short_name: "Vyom",
      start_url: "/",
      theme_color: DEFAULT_THEME.primary,
      background_color: DEFAULT_THEME.background,
    });
    expect(manifest.icons).toEqual(VYOM_ICONS);
  });

  it("does not call the API for a malformed slug and gives the defaults", async () => {
    const mock = api(() => json(200, branding()));
    const res = await request("Bad_Slug!");
    expect(res.status).toBe(200);
    expect((await res.json()).name).toBe("Vyom");
    expect(mock).not.toHaveBeenCalled();
  });

  it("gives the defaults, with status 200, when the API is down", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new TypeError("fetch failed"))));
    const res = await request("acme");
    expect(res.status).toBe(200);
    expect((await res.json()).name).toBe("Vyom");
  });

  it("gives the defaults when the API answers with a server error", async () => {
    api(() => json(500, { error: { code: "INTERNAL", message: "x" }, requestId: "t" }));
    const res = await request("acme");
    expect(res.status).toBe(200);
    expect((await res.json()).name).toBe("Vyom");
  });

  it("for a shop without a logo, lists only the Vyom icons and never asks for a logo", async () => {
    const mock = api(() => json(200, branding({ logoUrl: null })));
    const manifest = await (await request("acme")).json();
    expect(manifest.icons).toEqual(VYOM_ICONS);
    expect(manifest.name).toBe("Acme Stores");
    expect(mock.mock.calls.map(([url]) => new URL(String(url)).pathname)).toEqual(["/public/shops/acme"]);
  });

  it("keeps the shop's name and colours, without a logo icon, when the logo cannot be checked", async () => {
    api(
      () => json(200, branding({ logoUrl: "/api/public/shops/acme/logo?v=3" })),
      () => new Response(null, { status: 500 }),
    );
    const manifest = await (await request("acme")).json();
    expect(manifest.name).toBe("Acme Stores");
    expect(manifest.icons).toEqual(VYOM_ICONS);
  });

  it("never names an icon type the API does not store", async () => {
    api(
      () => json(200, branding({ logoUrl: "/api/public/shops/acme/logo?v=3" })),
      () => new Response(null, { status: 200, headers: { "content-type": "text/html" } }),
    );
    const manifest = await (await request("acme")).json();
    expect(manifest.icons).toEqual(VYOM_ICONS);
  });
});

describe("short_name", () => {
  it.each([
    ["Cafe Mocha", "Cafe Mocha"],
    ["Bakers Theory", "Bakers"],
    ["Bluebird Cafe", "Bluebird"],
    ["Supercalifragilistic Emporium", "Supercalifra"],
  ])("turns %s into %s", async (name, shortName) => {
    api(() => json(200, branding({ name })));
    const manifest = await (await request("acme")).json();
    expect(manifest.short_name).toBe(shortName);
  });

  it("cuts an emoji-heavy first word by whole characters, never through one", async () => {
    const name = "\u{1F950}".repeat(14) + " Bakery";
    api(() => json(200, branding({ name })));
    const { short_name: shortName } = await (await request("acme")).json();
    expect([...shortName]).toHaveLength(12);
    expect(shortName).toBe("\u{1F950}".repeat(12));
  });
});
