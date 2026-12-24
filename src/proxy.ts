import { NextResponse, type NextRequest } from "next/server";
import { logFailure } from "@/lib/log.ts";
import { sendMe } from "@/lib/server-api.ts";

// A hanging API must not double the wait for the page: the page renders after this long without a refreshed session.
const PAGE_ME_TIMEOUT_MS = 3_000;

// Runs before page renders only. A server render cannot set cookies, so the session refresh that /me does is copied here.
// If /me fails the page still renders; the layout shows the error itself.
export async function proxy(req: NextRequest) {
  const response = NextResponse.next();
  if (!req.cookies.getAll().some((cookie) => cookie.name.endsWith("session_token"))) return response;
  // Platform admin pages refresh a platform session; every other page refreshes a shop session.
  const path = /^\/admin(\/|$)/.test(req.nextUrl.pathname) ? "/platform/me" : "/me";
  try {
    const upstream = await sendMe(req.headers, PAGE_ME_TIMEOUT_MS, path);
    for (const cookie of upstream.headers.getSetCookie()) response.headers.append("set-cookie", cookie);
  } catch (error) {
    logFailure("GET", path, error);
  }
  return response;
}

// Pages only: API calls and built assets go straight through, and so do the router's own prefetches.
export const config = {
  matcher: [
    {
      // Manifests, the service worker, the offline page and icons are read without a session.
      source: "/((?!api|_next/static|_next/image|favicon.ico|manifest/|sw\\.js|offline\\.html|icons/).*)",
      missing: [
        { type: "header", key: "next-router-prefetch" },
      ],
    },
  ],
};
