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

/** A white sheet on the frame. `width` limits what lies on it. */
export function Sheet({ className = "", width = "max-w-[1100px]", children }: { className?: string; width?: string; children: ReactNode }) {
  return (
    <div className={`min-w-0 flex-1 rounded-t-[22px] bg-panel p-4 ring-1 ring-line lg:rounded-none lg:rounded-b-[22px] lg:ring-0 lg:px-[34px] lg:py-[30px] ${className}`}>
      <div className={`mx-auto w-full ${width}`}>{children}</div>
    </div>
  );
}

/** A list, and its detail beside it on a wide screen. `wideDetail` gives the detail the most room, and the list 360 px. */
export function Beside({ detail, wideDetail = false, className = "", children }: { detail?: ReactNode; wideDetail?: boolean; className?: string; children: ReactNode }) {
  const columns = wideDetail ? "lg:grid lg:grid-cols-[360px_minmax(0,1fr)] lg:gap-7" : "lg:grid lg:grid-cols-[minmax(0,1fr)_420px] lg:gap-7";
  return (
    // The list keeps its place in the tree, so opening a detail does not start it afresh.
    <div className={detail ? columns : undefined}>
      <div className={`min-w-0 ${className}`}>{children}</div>
      {/* Under the top bar, and above it in the stack, for the dialogs opened from the detail. */}
      {detail ? <div className="min-w-0 lg:sticky lg:top-[calc(var(--bar)+16px)] lg:z-50 lg:self-start">{detail}</div> : null}
    </div>
  );
}

/** A page's sheet and heading. `detail` is a `<Modal place="beside">`, or nothing while none is open. */
export function Page({ title, actions, detail, wideDetail, children }: { title: ReactNode; actions?: ReactNode; detail?: ReactNode; wideDetail?: boolean; children: ReactNode }) {
  return (
    <Sheet width="max-w-[1360px]">
      {/* On a phone the main button stands beside the heading and the others share the line under both. */}
      <div className="mb-5 flex flex-wrap items-center justify-between gap-x-5 gap-y-3 max-lg:mb-4 max-lg:justify-start max-lg:min-h-11 max-lg:gap-x-2 max-lg:gap-y-0">
        <h1 className="min-w-0 text-[26px] font-semibold leading-tight text-ink [overflow-wrap:anywhere] max-lg:flex-1 max-lg:text-2xl">{title}</h1>
        {actions && (
          <div className="flex flex-wrap items-center gap-2 max-lg:contents max-lg:[&>*]:order-3 max-lg:[&>*]:mt-2 max-lg:[&>:is(a,button)]:min-h-11 max-lg:[&>:is(a,button)]:px-4 max-lg:[&>:is(a,button)]:py-2 max-lg:[&>:is(a,button)]:text-[15px] max-lg:[&>.bg-primary]:order-1 max-lg:[&>.bg-primary]:mt-0">
            {actions}
          </div>
        )}
        <span aria-hidden className="order-2 h-0 basis-full lg:hidden" />
      </div>
      <Beside detail={detail} wideDetail={wideDetail}>{children}</Beside>
    </Sheet>
  );
}
