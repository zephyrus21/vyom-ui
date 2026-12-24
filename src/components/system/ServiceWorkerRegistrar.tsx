"use client";

import { useEffect } from "react";

// Production only. The build's version goes in the address, so a new deploy installs a new worker with its own cache.
// A failed registration must never affect the page, so every failure is ignored.
export function ServiceWorkerRegistrar() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production") return;
    const version = process.env.VYOM_SW_VERSION;
    try {
      if (!("serviceWorker" in navigator)) return;
      navigator.serviceWorker.register(version ? `/sw.js?v=${encodeURIComponent(version)}` : "/sw.js").catch(() => {});
    } catch {
      // Some browsers throw when service workers are blocked; the app works without one.
    }
  }, []);

  return null;
}
