// Set when a signed-in page reloads because its session ended. While it is set, another session end shows a message
// instead of reloading, so a reload that ends the session again cannot loop. Any successful API call clears it, and
// so does a login. Time plays no part, so a slow API cannot loop either.
const KEY = "vyom:session-reloaded";

const storage = () => (typeof window === "undefined" ? null : window.sessionStorage);

export function markReloaded(): void {
  storage()?.setItem(KEY, "1");
}

export function clearReloadMark(): void {
  storage()?.removeItem(KEY);
}

export function reloadMarked(): boolean {
  return storage()?.getItem(KEY) === "1";
}
