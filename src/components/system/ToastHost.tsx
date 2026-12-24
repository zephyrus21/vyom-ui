"use client";

import { useEffect } from "react";
import { useUIStore } from "@/lib/ui-store.ts";

export function ToastHost() {
  const message = useUIStore((state) => state.message);
  const variant = useUIStore((state) => state.variant);
  const nonce = useUIStore((state) => state.nonce);
  const clear = useUIStore((state) => state.clear);

  // Errors stay longer, so a person has time to read what went wrong; other messages pass quickly.
  useEffect(() => {
    if (message === null) return;
    const timer = setTimeout(clear, variant === "error" ? 6000 : 2600);
    return () => clearTimeout(timer);
  }, [nonce, message, variant, clear]);

  if (message === null) return null;
  const isError = variant === "error";
  // Errors interrupt; other messages wait their turn.
  return (
    <div
      role={isError ? "alert" : "status"}
      className={`fixed bottom-24 left-1/2 z-[300] flex max-w-[min(90vw,420px)] -translate-x-1/2 items-center rounded-2xl px-4 py-2.5 text-[13px] font-semibold [overflow-wrap:anywhere] shadow-card lg:bottom-6 ${
        isError ? "border border-danger bg-danger-bg text-ink" : "bg-ink text-surface"
      }`}
    >
      {message}
    </div>
  );
}
