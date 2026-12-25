"use client";

import { useSyncExternalStore, type ReactNode } from "react";

/** Where the layout turns wide: the menu goes on top and a detail opens beside its list. */
export const WIDE = "(min-width: 1024px)";

// False on the server and in browsers without matchMedia.
export function useMedia(query: string): boolean {
  return useSyncExternalStore(
    (changed) => {
      const list = window.matchMedia?.(query);
      list?.addEventListener("change", changed);
      return () => list?.removeEventListener("change", changed);
    },
    () => window.matchMedia?.(query).matches ?? false,
    () => false,
  );
}

export const useWide = () => useMedia(WIDE);

/** A white sheet on the frame. `width` limits what lies on it. */
export function Sheet({ className = "", width = "max-w-[1100px]", children }: { className?: string; width?: string; children: ReactNode }) {
  return (
    <div className={`min-w-0 flex-1 rounded-t-[22px] bg-panel p-4 ring-1 ring-line lg:rounded-[22px] lg:px-[34px] lg:py-[30px] ${className}`}>
      <div className={`mx-auto w-full ${width}`}>{children}</div>
    </div>
  );
}

/** A list, and its detail beside it on a wide screen. */
export function Beside({ detail, className = "", children }: { detail?: ReactNode; className?: string; children: ReactNode }) {
  return (
    // The list keeps its place in the tree, so opening a detail does not start it afresh.
    <div className={detail ? "lg:grid lg:grid-cols-[minmax(0,1fr)_420px] lg:gap-7" : undefined}>
      <div className={`min-w-0 ${className}`}>{children}</div>
      {/* Under the top bar, and above it in the stack, for the dialogs opened from the detail. */}
      {detail ? <div className="min-w-0 lg:sticky lg:top-20 lg:z-50 lg:self-start">{detail}</div> : null}
    </div>
  );
}

/** A page's sheet and heading. `detail` is a `<Modal place="beside">`, or nothing while none is open. */
export function Page({ title, actions, detail, children }: { title: ReactNode; actions?: ReactNode; detail?: ReactNode; children: ReactNode }) {
  return (
    <Sheet width="max-w-[1360px]">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-x-5 gap-y-3">
        <h1 className="min-w-0 text-[26px] font-semibold leading-tight text-ink [overflow-wrap:anywhere]">{title}</h1>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
      <Beside detail={detail}>{children}</Beside>
    </Sheet>
  );
}
