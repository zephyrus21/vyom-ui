import { ApiError } from "@/lib/api.ts";

// A platform session that ends during an action sends the admin to sign in again. Shop sessions have their own handling
// (SessionProvider), which the admin area does not mount.
export function leaveIfSignedOut(error: unknown): boolean {
  if (!(error instanceof ApiError) || error.code !== "UNAUTHENTICATED") return false;
  window.location.assign("/admin/login");
  return true;
}
