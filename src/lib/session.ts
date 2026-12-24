import { api } from "./api.ts";
import { useBranch } from "./branch-store.ts";
import { forgetCustomers } from "./held-bills.ts";
import { clearReloadMark } from "./reload-mark.ts";
import { useUIStore } from "./ui-store.ts";

// The shop the device last signed in to. Read on the server, so it is checked against the slug schema before use.
export const SHOP_COOKIE = "vyom_shop";

export function rememberShop(slug: string): void {
  const secure = window.location.protocol === "https:" ? "; secure" : "";
  document.cookie = `${SHOP_COOKIE}=${slug}; path=/; max-age=31536000; samesite=lax${secure}`;
}

const LAST_USER = "vyom-last-user";

// Held bills name their customers, and a session can end without Sign out: someone else signing in here reads none.
// Only the user's id is kept.
export function signedInAs(userId: string): void {
  try {
    if (localStorage.getItem(LAST_USER) === userId) return;
    forgetCustomers();
    localStorage.setItem(LAST_USER, userId);
  } catch {
    // A blocked storage has nothing that can be read; a full one is cleared again next time.
  }
}

// Ends the session on the server first. If that fails the error reaches the caller, and the device keeps its state.
export async function signOut(): Promise<void> {
  await api("POST", "/auth/logout");
  // Held bills stay without their customers. Besides them only the remembered shop code (a cookie) stays. The service worker caches build assets and offline.html only.
  useBranch.setState({ byShop: {}, activeBranchId: null });
  useBranch.persist.clearStorage();
  useUIStore.setState({ message: null });
  clearReloadMark();
  forgetCustomers();
  window.location.assign("/login");
}
