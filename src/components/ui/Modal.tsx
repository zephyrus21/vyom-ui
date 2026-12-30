"use client";

import { useCallback, useEffect, useId, useRef, type ReactNode } from "react";
import { ArrowLeft, X } from "lucide-react";
import { useWide, WIDE } from "./Page.tsx";

const FOCUSABLE =
  'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

// Several dialogs can be open, one over another: the page scrolls again when the last has gone, in whatever order.
let locks = 0;
let overflowBefore = "";

const PLACES = {
  window: {
    outer: "fixed inset-0 z-[220] flex items-end justify-center bg-black/50 sm:items-center",
    panel: "max-h-[90vh] w-full max-w-[520px] rounded-t-[20px] border border-line bg-panel shadow-card sm:rounded-[20px]",
  },
  // Exactly over the bill's sheet (globals.css holds its measures); the whole screen on a phone.
  bill: {
    outer: "fixed inset-0 z-[220] flex bg-panel/35",
    panel: "bill-panel h-dvh w-full bg-panel lg:fixed lg:top-[calc(var(--bar)+4px)] lg:right-[var(--page-x)] lg:bottom-4 lg:h-auto lg:w-[var(--bill-w)] lg:rounded-[18px] lg:ring-1 lg:ring-line",
  },
  // Beside its list on a wide screen; else a dialog over the whole screen.
  beside: { outer: "fixed inset-0 z-[220] flex", panel: "h-dvh w-full bg-panel" },
  region: { outer: undefined, panel: "relative z-[2] max-h-[calc(100dvh-var(--bar)-28px)] w-full rounded-[18px] bg-panel shadow-sm ring-1 ring-line" },
};

// Over the bill a press on the dimmed page closes nothing: it covers the products, and what was typed would be lost.
// Escape closes it, Tab cycles inside it, and focus goes back to the element that opened it.
// While `busy` (a request is running), Escape, the close button and a backdrop click do nothing.
// `place="beside"` on a wide screen is no dialog but a region: the page around it stays in use, except while busy.
export function Modal({
  title,
  onClose,
  busy = false,
  place = "window",
  children,
}: {
  title: string;
  onClose: () => void;
  busy?: boolean;
  place?: "window" | "bill" | "beside";
  children: ReactNode;
}) {
  const wide = useWide();
  const region = place === "beside" && wide;
  const style = PLACES[region ? "region" : place];
  const panelRef = useRef<HTMLDivElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const titleId = useId();

  // Refs keep the effects below from running again however often the caller passes new props.
  const onCloseRef = useRef(onClose);
  const busyRef = useRef(busy);
  useEffect(() => {
    onCloseRef.current = onClose;
    busyRef.current = busy;
  }, [onClose, busy]);
  const close = useCallback(() => {
    if (!busyRef.current) onCloseRef.current();
  }, []);

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    const panel = panelRef.current;
    // A region starts on its heading. A dialog starts on the element marked data-modal-initial (a confirmation's
    // Cancel), else the first field, not the close button.
    if (place === "beside" && window.matchMedia?.(WIDE).matches) headingRef.current?.focus({ preventScroll: true });
    else {
      const focusables = Array.from(panel?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? []);
      const first = panel?.querySelector<HTMLElement>("[data-modal-initial]") ?? focusables.find((el) => !el.hasAttribute("data-modal-close"));
      (first ?? panel)?.focus();
    }
    return () => {
      const at = document.activeElement;
      // A region closed because something else on the page was pressed: that keeps the focus.
      if (place !== "beside" || !at || at === document.body || panel?.contains(at)) opener?.focus?.();
    };
  }, [place]);

  useEffect(() => {
    const panel = panelRef.current;
    if (!region && locks++ === 0) {
      overflowBefore = document.body.style.overflow;
      document.body.style.overflow = "hidden";
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" && event.key !== "Tab") return;
      // The keys belong to the dialog on top, the last in the page. A region yields to every dialog.
      const dialogs = document.querySelectorAll('[role="dialog"]');
      const top = dialogs[dialogs.length - 1];
      if (region ? top : top !== panel) return;
      // Beside its list, a key typed into the list's search or filters is that field's own (Escape empties a search box).
      const at = event.target;
      if (region && !busyRef.current && at instanceof Element && !panel?.contains(at) && at.matches("input, select, textarea")) return;
      if (event.key === "Escape") {
        // The dialog above may be gone by now, having taken this key.
        if (event.defaultPrevented) return;
        event.preventDefault();
        event.stopPropagation();
        close();
        return;
      }
      if (!panel || (region && !busyRef.current)) return;
      const items = Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE));
      // Focus stays in the dialog even when nothing in it can take focus (every button disabled during a save).
      if (items.length === 0 || !panel.contains(document.activeElement)) {
        event.preventDefault();
        (items[0] ?? panel).focus();
        return;
      }
      const firstItem = items[0];
      const lastItem = items[items.length - 1];
      if (event.shiftKey && document.activeElement === firstItem) {
        event.preventDefault();
        lastItem.focus();
      } else if (!event.shiftKey && document.activeElement === lastItem) {
        event.preventDefault();
        firstItem.focus();
      }
    };

    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      if (!region && --locks === 0) document.body.style.overflow = overflowBefore;
    };
  }, [close, region]);

  return (
    <div
      className={style.outer}
      onClick={(event) => {
        if (!region && place !== "bill" && event.target === event.currentTarget) close();
      }}
    >
      {region && busy && <div data-busy-layer aria-hidden className="fixed inset-0 z-[1]" />}
      <div
        ref={panelRef}
        role={region ? "region" : "dialog"}
        aria-modal={region ? undefined : "true"}
        aria-labelledby={titleId}
        data-beside={region ? "" : undefined}
        tabIndex={-1}
        className={`overflow-x-hidden overflow-y-auto p-5 text-ink outline-none max-lg:scroll-pt-20 ${style.panel}`}
      >
        {/* On a phone an arrow back at the left, and the head stays as the rest scrolls, so the way out is always in sight. */}
        <div className="mb-4 flex items-center gap-3 max-lg:sticky max-lg:-top-5 max-lg:z-20 max-lg:-mx-5 max-lg:-mt-5 max-lg:mb-2 max-lg:bg-panel max-lg:px-4 max-lg:pt-3 max-lg:pb-2 lg:justify-between">
          <h2 ref={headingRef} id={titleId} tabIndex={-1} className="min-w-0 text-[19px] font-bold text-ink outline-none [overflow-wrap:anywhere]">
            {title}
          </h2>
          <button
            type="button"
            data-modal-close
            onClick={close}
            disabled={busy}
            aria-label="Close"
            className="press flex h-11 w-11 shrink-0 items-center justify-center rounded-control bg-ink/5 text-ink-muted max-lg:order-first max-lg:text-ink disabled:opacity-50"
          >
            <ArrowLeft size={20} aria-hidden className="lg:hidden" />
            <X size={18} aria-hidden className="max-lg:hidden" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
