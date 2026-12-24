// next/navigation over the real address bar. On its own, so that vi.mock can load it while the screens are loading.
import { useSyncExternalStore } from "react";

const subscribe = (changed: () => void) => {
  window.addEventListener("popstate", changed);
  return () => window.removeEventListener("popstate", changed);
};
const go = (url: string) => {
  window.history.pushState(null, "", url);
  window.dispatchEvent(new PopStateEvent("popstate"));
};
const router = { push: go, refresh: () => {} };
export const useRouter = () => router;
export const usePathname = () => "/customers";
export const useSearchParams = () => new URLSearchParams(useSyncExternalStore(subscribe, () => window.location.search));
