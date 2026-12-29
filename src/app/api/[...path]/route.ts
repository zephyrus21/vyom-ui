import { ERROR_MESSAGES, type ErrorCode } from "@/shared/errors.ts";
import { callApi, PROXY_HEADERS, proxyPath } from "@/lib/server-api.ts";
import { logFailure } from "@/lib/log.ts";

// Only these reach the browser. Set-cookie is copied one line at a time, so a refreshed and a cleared session both arrive.
const RESPONSE_HEADERS = ["content-type", "cache-control", "x-content-type-options", "retry-after"] as const;
// The largest legitimate body is a logo (200 KB at the API). 1 MiB leaves room for JSON and refuses anything larger.
const BODY_LIMIT = 1024 * 1024;
// Covers reading the whole body, so a client that stops sending cannot hold the request open.
const BODY_TIMEOUT_MS = 30_000;
// A product import can take 40 seconds in a new database, so only that call gets longer: the body and the API's answer.
const IMPORT_TIMEOUT_MS = 100_000;
// Vyom AI's answer is passed on as it is written, and the limit covers all of it.
const AI_TIMEOUT_MS = 300_000;

class Refused extends Error {
  constructor(
    readonly status: number,
    readonly code: ErrorCode,
    message: string,
  ) {
    super(message);
  }
}

const tooLarge = () => new Refused(413, "VALIDATION", "That upload is too large. Please use a smaller file.");

function errorReply(status: number, code: ErrorCode, message: string): Response {
  return Response.json(
    { error: { code, message }, requestId: crypto.randomUUID() },
    { status, headers: { "cache-control": "no-store", "x-content-type-options": "nosniff" } },
  );
}

// Reads the body into memory, but never more than BODY_LIMIT bytes and never for longer than BODY_TIMEOUT_MS.
// The declared length is checked first, so an oversized request is refused without reading it.
async function readBody(req: Request, timeoutMs: number): Promise<ArrayBuffer | null> {
  if (Number(req.headers.get("content-length") ?? 0) > BODY_LIMIT) throw tooLarge();
  if (!req.body) return null;

  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  let timedOut = false;
  // Cancelling ends the pending read with done, so the loop exits and the timeout is reported below.
  const timer = setTimeout(() => {
    timedOut = true;
    void reader.cancel();
  }, timeoutMs);
  try {
    for (let next = await reader.read(); !next.done; next = await reader.read()) {
      size += next.value.byteLength;
      if (size > BODY_LIMIT) {
        void reader.cancel();
        throw tooLarge();
      }
      chunks.push(next.value);
    }
  } finally {
    clearTimeout(timer);
  }
  if (timedOut) throw new Refused(408, "VALIDATION", "The request took too long to send. Please try again.");

  const body = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return body.buffer;
}

async function proxy(req: Request): Promise<Response> {
  const url = new URL(req.url);
  const path = url.pathname.startsWith("/api/") ? proxyPath(url.pathname.slice("/api".length)) : null;
  if (path === null) return errorReply(404, "NOT_FOUND", ERROR_MESSAGES.NOT_FOUND);

  // A write from another site is refused before its body is read. Requests without the header (older browsers, tools) pass.
  const writes = req.method !== "GET" && req.method !== "HEAD";
  const fetchSite = req.headers.get("sec-fetch-site");
  if (writes && fetchSite !== null && fetchSite !== "same-origin") return errorReply(403, "FORBIDDEN", ERROR_MESSAGES.FORBIDDEN);

  const slow = req.method === "POST" && path === "/products/import";
  const bodyTimeoutMs = slow ? IMPORT_TIMEOUT_MS : BODY_TIMEOUT_MS;
  const timeoutMs = req.method === "POST" && path === "/ai/ask" ? AI_TIMEOUT_MS : bodyTimeoutMs;
  try {
    const upstream = await callApi({
      method: req.method,
      path,
      search: url.search,
      incoming: req.headers,
      forward: PROXY_HEADERS,
      body: writes ? await readBody(req, bodyTimeoutMs) : null,
      timeoutMs,
    });
    const headers = new Headers();
    for (const name of RESPONSE_HEADERS) {
      const value = upstream.headers.get(name);
      if (value !== null) headers.set(name, value);
    }
    for (const cookie of upstream.headers.getSetCookie()) headers.append("set-cookie", cookie);
    return new Response(upstream.body, { status: upstream.status, headers });
  } catch (error) {
    if (error instanceof Refused) return errorReply(error.status, error.code, error.message);
    logFailure(req.method, url.pathname, error);
    // The API's address and the network error stay out of the reply; the log has them.
    return errorReply(502, "INTERNAL", ERROR_MESSAGES.INTERNAL);
  }
}

export const GET = proxy;
export const POST = proxy;
export const PUT = proxy;
export const PATCH = proxy;
export const DELETE = proxy;
