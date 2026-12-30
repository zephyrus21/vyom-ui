"use client";

import { useSyncExternalStore, type ReactNode } from "react";

/** Where the layout turns wide: the menu goes to the left and a detail opens beside its list. */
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

// Null until the browser has said, so nothing that depends on the width is drawn before it is known (the server cannot say).
export function useWideOrNull(): boolean | null {
  return useSyncExternalStore(
    (changed) => {
      const list = window.matchMedia?.(WIDE);
      list?.addEventListener("change", changed);
      return () => list?.removeEventListener("change", changed);
    },
    () => window.matchMedia?.(WIDE).matches ?? false,
    () => null,
  );
}

/** A part of a page: its figures, its list, a group of settings. White on the grey sheet, so that each stands apart. */
export const card = "min-w-0 rounded-[18px] bg-panel p-4 shadow-sm ring-1 ring-line lg:p-5";

/** The grey page under the cards; `white`: a sheet of its own, where there are none. `width` limits what lies on it. */
export function Sheet({ className = "", width = "max-w-[1100px]", white = false, children }: { className?: string; width?: string; white?: boolean; children: ReactNode }) {
  return (
    <div className={`min-w-0 flex-1 ${white ? "rounded-t-[22px] bg-panel px-4 ring-1 ring-line lg:px-[34px] lg:py-[30px]" : "bg-surface px-3 lg:px-5 lg:pt-1 lg:pb-6"} py-4 ${className}`}>
      <div className={`mx-auto w-full ${width}`}>{children}</div>
    </div>
  );
}

/** A list, and its detail beside it on a wide screen. */
export function Beside({ detail, className = "", children }: { detail?: ReactNode; className?: string; children: ReactNode }) {
  return (
    // The list keeps its place in the tree, so opening a detail does not start it afresh.
    <div className={detail ? "lg:grid lg:grid-cols-[minmax(0,1fr)_400px] lg:gap-5" : undefined}>
      <div className={`min-w-0 ${className}`}>{children}</div>
      {/* Under the top bar, and above it in the stack, for the dialogs opened from the detail. */}
      {detail ? <div className="min-w-0 lg:sticky lg:top-[calc(var(--bar)+4px)] lg:z-50 lg:self-start">{detail}</div> : null}
    </div>
  );
}

/**
 * A page. Its name is in the top, which is the same on every page (Topbar). At its head stand its `tabs`, and its buttons:
 * `main`, what is done most, last and in the shop's colour. `detail` is a `<Modal place="beside">`, or nothing while none is open.
 */
export function Page({ tabs, main, actions, detail, children }: { tabs?: ReactNode; main?: ReactNode; actions?: ReactNode; detail?: ReactNode; children: ReactNode }) {
  return (
    <Sheet width="max-w-[1360px]">
      {(tabs || main || actions) && (
        <div className="mb-[11px] flex flex-col gap-[11px] lg:mb-4 lg:flex-row lg:items-center lg:justify-between">
          {tabs}
          {(main || actions) && (
            <div className="flex flex-wrap gap-2 lg:ml-auto max-lg:[&>*]:flex-1 max-lg:[&>*]:px-3 max-lg:[&>*]:whitespace-nowrap">
              {actions}
              {main}
            </div>
          )}
        </div>
      )}
      <Beside detail={detail}>{children}</Beside>
    </Sheet>
  );
}
