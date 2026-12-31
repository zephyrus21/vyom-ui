import { useSyncExternalStore } from "react";
import { CHANGED, KEY } from "./look-script.ts";

/** Light or dark, as chosen on this device; until then as the device is. */
export type Look = "device" | "light" | "dark";

export function readLook(): Look {
  try {
    const stored = localStorage.getItem(KEY);
    return stored === "light" || stored === "dark" ? stored : "device";
  } catch {
    return "device";
  }
}

export function setLook(look: Look): void {
  try {
    if (look === "device") localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, look);
  } catch {
    // Storage is blocked: the device's look stays.
  }
  window.dispatchEvent(new Event(CHANGED));
}

export const useLook = (): Look =>
  useSyncExternalStore(
    (changed) => {
      window.addEventListener(CHANGED, changed);
      return () => window.removeEventListener(CHANGED, changed);
    },
    readLook,
    () => "device",
  );

/** Whether the page is dark now. */
export const useDark = (): boolean =>
  useSyncExternalStore(
    (changed) => {
      const watch = new MutationObserver(changed);
      watch.observe(document.documentElement, { attributeFilter: ["data-theme"] });
      return () => watch.disconnect();
    },
    () => document.documentElement.dataset.theme === "dark",
    () => false,
  );
