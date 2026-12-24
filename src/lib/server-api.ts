import "server-only";
import { ApiError } from "./api.ts";
import { ERROR_MESSAGES, ERROR_STATUS, type ErrorCode } from "@/shared/errors.ts";
import type { Branding, Me, PlatformMe } from "@/shared/schemas.ts";

const TIMEOUT_MS = 30_000;
// The request headers that reach the API. Everything else is dropped, including any x-proxy-secret or x-client-ip the browser sent.
const SESSION_HEADERS = ["cookie"] as const;
export const PROXY_HEADERS = [...SESSION_HEADERS, "content-type", "x-branch-id"] as const;

function setting(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set. See .env.example.`);
  return value;
}

// Next builds this module into more than one server bundle (the proxy and the pages), and each bundle has its own
// variables. So the once-only state lives on globalThis, and each process logs each thing once.
type ServerApiLog = { proxySecret?: boolean; missingIpAt?: number };
const logState = ((globalThis as { __vyomServerApiLog?: ServerApiLog }).__vyomServerApiLog ??= {});

// The header the hosting edge sets to the real client IP. Unset means no IP is sent. Set but missing from a request
// means the edge is not setting it, and the API then sees this server's address. In production that is logged, at most once a minute.
const MISSING_IP_LOG_MS = 60_000;

export function clientIpFrom(incoming: Headers): string | null {
  const name = process.env.CLIENT_IP_HEADER;
  if (!name) return null;
  const ip = incoming.get(name);
  if (ip === null && process.env.NODE_ENV === "production") {
    const now = Date.now();
    if (now - (logState.missingIpAt ?? 0) >= MISSING_IP_LOG_MS) {
      logState.missingIpAt = now;
      console.error(`CLIENT_IP_HEADER is "${name}", but this request did not carry that header, so the API sees this server's address. Check that the hosting edge sets it on every request.`);
    }
  }
  return ip;
}

// A wrong PROXY_SECRET looks like a login problem to visitors. The API names it BAD_PROXY_SECRET, and its cause is logged once.
async function noteProxyRefusal(res: Response): Promise<void> {
  if (res.status !== 403 || logState.proxySecret) return;
  const data: unknown = await res.clone().json().catch(() => null);
  if ((data as { error?: { code?: unknown } } | null)?.error?.code !== "BAD_PROXY_SECRET") return;
  logState.proxySecret = true;
  console.error("PROXY_SECRET does not match the API's PROXY_SECRET, so the API refuses every call (BAD_PROXY_SECRET). Set the same value in this app's .env.local and in the API's .env, then restart both.");
}

// The one place that sets the proxy secret and the client IP. The proxy and every server-side call use it.
export function outgoingHeaders(incoming: Headers, forward: readonly string[], clientIp: string | null): Headers {
  const out = new Headers();
  for (const name of forward) {
    const value = incoming.get(name);
    if (value !== null) out.set(name, value);
  }
  out.set("x-proxy-secret", setting("PROXY_SECRET"));
  if (clientIp) out.set("x-client-ip", clientIp);
  return out;
}

// `path` must already be normalised (see proxyPath). Only the origin of API_URL is used, so the path cannot change the host.
export async function callApi(input: {
  method: string;
  path: string;
  search?: string;
  incoming: Headers;
  forward: readonly string[];
  body?: ArrayBuffer | null;
  timeoutMs?: number;
}): Promise<Response> {
  const url = new URL(setting("API_URL"));
  url.pathname = input.path;
  url.search = input.search ?? "";
  const res = await fetch(url, {
    method: input.method,
    headers: outgoingHeaders(input.incoming, input.forward, clientIpFrom(input.incoming)),
    body: input.body,
    redirect: "manual",
    signal: AbortSignal.timeout(input.timeoutMs ?? TIMEOUT_MS),
  } as RequestInit);
  await noteProxyRefusal(res);
  return res;
}

// The path after /api, as the browser sent it, turned into the path the API receives.
// Returns null for anything the proxy must refuse: dot segments, an empty path, or /health in any spelling.
export function proxyPath(rawPath: string): string | null {
  let decoded: string;
  try {
    decoded = decodeURIComponent(rawPath);
  } catch {
    return null;
  }
  const segments = decoded.split("/").filter((segment) => segment !== "");
  if (segments.length === 0 || segments.some((segment) => segment === "." || segment === "..")) return null;
  if (segments[0].toLowerCase() === "health") return null;
  return "/" + segments.map((segment) => encodeURIComponent(segment)).join("/");
}

async function readJson<T>(res: Response): Promise<T> {
  const data: unknown = await res.json().catch(() => null);
  if (res.ok) return data as T;
  const error = (data as { error?: { code?: unknown; message?: unknown } } | null)?.error;
  const code = typeof error?.code === "string" && error.code in ERROR_STATUS ? (error.code as ErrorCode) : "INTERNAL";
  const message = typeof error?.message === "string" ? error.message : ERROR_MESSAGES[code];
  throw new ApiError(code, res.status, message);
}

// The session check. Used by the page proxy as well, which needs the raw reply to copy its set-cookie lines.
// Platform admin pages check /platform/me instead: a shop session is refused there, and the reverse.
export function sendMe(incoming: Headers, timeoutMs?: number, path: "/me" | "/platform/me" = "/me"): Promise<Response> {
  return callApi({ method: "GET", path, incoming, forward: SESSION_HEADERS, timeoutMs });
}

// The platform admin's session, or null when there is none (a shop session included).
export async function getPlatformMe(incoming: Headers): Promise<PlatformMe | null> {
  const res = await sendMe(incoming, undefined, "/platform/me");
  if (res.status === 401) return null;
  return readJson<PlatformMe>(res);
}

// The signed-in user's session, or null when there is none. Any other refusal throws, so the page can say why.
// Takes the request headers from the caller, which reads them outside its try block: Next's dynamic-rendering signal comes from headers().
export async function getMe(incoming: Headers): Promise<Me | null> {
  const res = await sendMe(incoming);
  if (res.status === 401) return null;
  return readJson<Me>(res);
}

const LOGO_TYPES = new Set(["image/png", "image/jpeg", "image/webp"]);

// The stored type of a shop's logo, read from the API's logo reply. Null when the shop has none.
export async function getLogoType(slug: string, incoming: Headers): Promise<string | null> {
  const res = await callApi({
    method: "HEAD",
    path: `/public/shops/${encodeURIComponent(slug)}/logo`,
    incoming,
    forward: [],
  });
  if (!res.ok) return null;
  const type = res.headers.get("content-type")?.split(";")[0].trim() ?? "";
  return LOGO_TYPES.has(type) ? type : null;
}

// Public shop branding. Null for an unknown shop code, so the login page can ask for the code again.
export async function getBranding(slug: string, incoming: Headers, timeoutMs?: number): Promise<Branding | null> {
  const res = await callApi({
    method: "GET",
    path: `/public/shops/${encodeURIComponent(slug)}`,
    incoming,
    forward: [],
    timeoutMs,
  });
  if (res.status === 404) return null;
  return readJson<Branding>(res);
}
