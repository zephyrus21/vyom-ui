"use client";

import { useEffect, useRef, type RefObject } from "react";
import { ScanBarcode, Search } from "lucide-react";
import { inputClass } from "@/components/feature/settings/Field.tsx";
import { useScanKeys } from "@/components/feature/stock/scanKeys.ts";
import { useCamera } from "./camera.ts";
import { barcodeProblem } from "@/lib/stock-form.ts";

// What is typed or scanned with the focus outside a field goes to `boxRef`. While a dialog is open it is left alone.
export function useTypeToBox(boxRef: RefObject<HTMLInputElement | null>) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey || event.key.length !== 1 || event.key === " ") return;
      if (document.querySelector('[role="dialog"]') !== null) return;
      const active = document.activeElement;
      if (active instanceof HTMLElement && (active.isContentEditable || active.matches('input:not([type="radio"]):not([type="checkbox"]), textarea, select'))) return;
      boxRef.current?.focus({ preventScroll: true });
      boxRef.current?.select();
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [boxRef]);
}

// Keys closer together than this are a scanner's (scanKeys.ts judges the same way).
const FAST_MS = 40;

// The box that is always ready. Typing searches; Enter, which a scanner sends, adds by barcode. A scan made anywhere else
// on the screen lands here; one made into a number box on the bill leaves the box as it was. While a dialog is open the
// scan is collected instead, so its Enter never presses a button.
// `off` while the payment dialog reads the keys itself. `byHand`: typed into the box itself, not at a scanner's speed.
// `hint`: what Enter will do, after the word "Enter".
export function ScanBox({ hint, value, onChange, onScan, boxRef, off, onBroken, readingRef }: { hint: string; value: string; onChange: (text: string) => void; onScan: (code: string, byHand?: boolean) => void; boxRef: RefObject<HTMLInputElement | null>; off?: boolean; onBroken: (message: string) => void; readingRef: RefObject<(() => boolean) | null> }) {
  // How many keys into the box came as fast as a scanner's, up to the last one.
  const row = useRef({ at: 0, n: 0 });
  // Before the reader of keys, which has to know the box a scan's first character lands in.
  useTypeToBox(boxRef);

  // A number box got back what it held: selected again, so that what is typed next replaces it.
  const reselect = () => {
    const at = document.activeElement;
    if (at instanceof HTMLInputElement && at.getAttribute("inputmode") === "decimal") at.select();
  };
  const keys = useScanKeys({
    // Not in the search of bills and people, a dialog on a phone: what a hand types there is its own.
    held: () => document.querySelector('[role="dialog"]') !== null && !document.activeElement?.matches('[role="dialog"] [role="combobox"]'),
    onScan: (code) => {
      reselect();
      onScan(code);
    },
    onBroken: (message) => {
      reselect();
      onBroken(message);
    },
    onFieldEnter: () => {},
    off,
    ignoreFast: true,
  });
  useEffect(() => {
    readingRef.current = keys.reading;
  });

  // With a mouse, the box has the focus when the page opens; a touch screen's keyboard would cover the products.
  useEffect(() => {
    if (typeof window.matchMedia !== "function" || !window.matchMedia("(pointer: fine)").matches) return;
    if (document.activeElement === null || document.activeElement === document.body) boxRef.current?.focus({ preventScroll: true });
  }, [boxRef]);

  return (
    <div className="relative min-w-0">
      <ScanBarcode size={24} aria-hidden className="pointer-events-none absolute top-4 left-4 text-ink-muted max-lg:hidden" />
      <Search size={20} aria-hidden className="pointer-events-none absolute top-[15px] left-4 text-ink-muted lg:hidden" />
      <button type="button" aria-label="Scan with the camera" onClick={(e) => (e.currentTarget.focus(), useCamera.setState({ open: true }))} className="absolute top-[3px] right-[3px] z-[1] grid size-11 place-items-center rounded-control text-ink-muted lg:hidden">
        <ScanBarcode size={22} aria-hidden />
      </button>
      <label htmlFor="bill-scan" className="sr-only">
        Scan or search
      </label>
      <input
        ref={boxRef}
        id="bill-scan"
        type="search"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        aria-describedby={hint ? "bill-scan-hint" : undefined}
        onKeyDown={(event) => {
          const { at, n } = row.current;
          const quick = event.timeStamp - at < FAST_MS;
          if (event.key.length === 1) row.current = { at: event.timeStamp, n: quick ? n + 1 : 1 };
          if (event.key !== "Enter") return;
          event.preventDefault();
          const code = event.currentTarget.value.trim();
          row.current = { at: 0, n: 0 };
          // Three fast keys and a fast Enter: a scanner, whose text is a barcode and never a name.
          if (code !== "") onScan(code, !(quick && n >= 3));
        }}
        maxLength={120}
        placeholder="Scan or search"
        autoComplete="off"
        enterKeyHint="go"
        className={`${inputClass} h-[50px] w-full bg-panel! pr-14 pl-[46px] ring-1 ring-line lg:h-14 lg:pr-4 lg:pl-[52px] lg:text-lg ${hint ? "lg:pr-[50%]" : ""}`}
      />
      {/* Under the box on a phone; inside it at the right where there is room. Always there, so that it is read out. */}
      <p aria-live="polite" id="bill-scan-hint" className={hint ? "pointer-events-none mt-1.5 px-1 text-[14px] leading-tight text-ink-muted lg:absolute lg:right-3 lg:top-0 lg:mt-0 lg:flex lg:h-14 lg:w-[46%] lg:items-center lg:justify-end lg:text-right" : "sr-only"}>
        {hint && (
          <span className="min-w-0 [overflow-wrap:anywhere] lg:line-clamp-2">
            <kbd className="font-sans font-semibold text-ink">Enter</kbd>
            {` ${hint}`}
          </span>
        )}
      </p>
    </div>
  );
}

// For a number box on the bill: its text is selected on focus. A fast scanner is taken care of above; from a slower one,
// something that is clearly a barcode still goes to the bill on Enter, and the box gets back what it held.
export function useScanGuard(value: string, onChange: (text: string) => void, onScan: (code: string) => void) {
  const before = useRef(value);
  return {
    onFocus: (event: React.FocusEvent<HTMLInputElement>) => {
      before.current = value;
      event.currentTarget.select();
    },
    onKeyDown: (event: React.KeyboardEvent<HTMLInputElement>) => {
      if (event.key !== "Enter") return;
      event.preventDefault();
      const text = event.currentTarget.value.trim();
      if (barcodeProblem(text) !== null || (text.length > 3 && /[^0-9.,\s]/.test(text))) {
        onChange(before.current);
        onScan(text);
      } else before.current = text;
      event.currentTarget.select();
    },
  };
}
