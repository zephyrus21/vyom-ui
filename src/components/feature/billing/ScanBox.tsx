"use client";

import { useEffect, useRef, type RefObject } from "react";
import { inputClass } from "@/components/feature/settings/Field.tsx";
import { useScanKeys } from "@/components/feature/stock/scanKeys.ts";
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

// The box that is always ready. Typing searches; Enter, which a scanner sends, adds by barcode. A scan made anywhere else
// on the screen lands here; one made into a number box on the bill leaves the box as it was. While a dialog is open the
// scan is collected instead, so its Enter never presses a button.
// `off` while the payment dialog reads the keys itself. `byHand`: Enter in the box itself, too slow for a fast scanner.
export function ScanBox({ value, onChange, onScan, boxRef, off, onBroken, readingRef }: { value: string; onChange: (text: string) => void; onScan: (code: string, byHand?: boolean) => void; boxRef: RefObject<HTMLInputElement | null>; off?: boolean; onBroken: (message: string) => void; readingRef: RefObject<(() => boolean) | null> }) {
  // Before the reader of keys, which has to know the box a scan's first character lands in.
  useTypeToBox(boxRef);

  // A number box got back what it held: selected again, so that what is typed next replaces it.
  const reselect = () => {
    const at = document.activeElement;
    if (at instanceof HTMLInputElement && at.getAttribute("inputmode") === "decimal") at.select();
  };
  const keys = useScanKeys({
    held: () => document.querySelector('[role="dialog"]') !== null,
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
    <div className="min-w-0">
      <label htmlFor="bill-scan" className="sr-only">
        Scan or search
      </label>
      <input
        ref={boxRef}
        id="bill-scan"
        type="search"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== "Enter") return;
          event.preventDefault();
          const code = event.currentTarget.value.trim();
          if (code !== "") onScan(code, true);
        }}
        maxLength={120}
        placeholder="Scan or search…"
        autoComplete="off"
        enterKeyHint="go"
        className={`${inputClass} w-full`}
      />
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
