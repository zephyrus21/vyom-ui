import { useEffect, useRef } from "react";

// Where a key goes in a stock form, decided here and nowhere else (the search box only searches on its own Enter).
// A scanner types a fast row of keys that ends in Enter, so no time is measured:
// 1. While the line takes no keys (a save is running or frozen), they are collected, and Enter hands the text over.
//    A scan that has started stays collected until its Enter, so half a code never lands in a field.
// 2. A character typed with the focus outside a text box goes to the search box, else to the quantity.
// 3. Enter in a field or a list of the line never saves, only the Save button does; `onFieldEnter` says where a field leads.
export type KeyRules = {
  held: () => boolean;
  onScan: (text: string) => void;
  onFieldEnter: (field: HTMLInputElement) => void;
  // Another reader of keys is in charge: do nothing.
  off?: boolean;
  // Drop keys that come as fast as a scanner's, also in a field, which gets back what it held; on Enter they go to
  // `onScan`. For a form where no field is to take a scan.
  ignoreFast?: boolean;
};

// A scanner sends a character every few milliseconds; nobody types three in a row this fast.
const FAST_MS = 40;

// Keys a person presses and a scanner never does.
const BY_HAND = ["Backspace", "Delete", "Tab", "Escape", "ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"];

// Puts text into a field the way typing does, so that React hears of it.
function setValue(input: HTMLInputElement, value: string) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

export function useScanKeys(rules: KeyRules) {
  const buffer = useRef("");
  // The row of fast keys into one field, with what the field held before it.
  const run = useRef({ at: 0, field: null as HTMLInputElement | null, before: "", text: "", n: 0 });
  const latest = useRef(rules);
  useEffect(() => {
    latest.current = rules;
  });
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.isComposing || event.ctrlKey || event.metaKey || event.altKey) return;
      const { held, onScan, onFieldEnter, off, ignoreFast } = latest.current;
      if (off) return;
      const printable = event.key.length === 1;
      const stop = () => {
        event.preventDefault();
        event.stopPropagation();
      };

      if (held() || buffer.current !== "") {
        if (event.key === "Enter") {
          // With nothing collected, Enter keeps its meaning: it presses Try again or Close.
          const text = buffer.current.trim();
          if (text === "") return;
          stop();
          buffer.current = "";
          onScan(text);
        } else if (printable && (event.key !== " " || buffer.current !== "")) {
          stop();
          buffer.current += event.key;
        } else if (BY_HAND.includes(event.key)) {
          buffer.current = "";
        }
        return;
      }

      const at = document.activeElement;
      if (ignoreFast && at instanceof HTMLInputElement) {
        const now = event.timeStamp;
        const r = run.current;
        const quick = r.field === at && now - r.at < FAST_MS;
        if (printable) {
          run.current = quick ? { ...r, at: now, text: r.text + event.key, n: r.n + 1 } : { at: now, field: at, before: at.value, text: event.key, n: 1 };
          if (run.current.n < 3) return;
          if (run.current.n === 3) setValue(at, run.current.before);
          return stop();
        }
        if (event.key === "Enter" && quick && r.n > 1) {
          run.current = { at: 0, field: null, before: "", text: "", n: 0 };
          setValue(at, r.before);
          stop();
          return onScan(r.text);
        }
      }
      if (event.key === "Enter") {
        // Enter in a field or a list would submit the form by itself. The search box has its own Enter. A list keeps
        // the focus, so that one more Enter does not save either.
        const field = event.target;
        if (field instanceof HTMLSelectElement) stop();
        else if (field instanceof HTMLInputElement && field.type !== "search" && field.form !== null) {
          stop();
          onFieldEnter(field);
        }
        return;
      }
      if (!printable || event.key === " " || at instanceof HTMLInputElement || at instanceof HTMLSelectElement || at instanceof HTMLTextAreaElement) return;
      if (at !== document.body && !at?.closest('[role="dialog"]')) return;
      // The focus moves during the key press, so the character lands in the box.
      const search = document.querySelector<HTMLInputElement>('[role="dialog"] input[type="search"]');
      const target = search ?? document.querySelector<HTMLInputElement>("#stock-qty");
      target?.focus();
      // Selected, so the key replaces what is there instead of being added to it.
      target?.select();
    };
    // A scanner does not touch the screen: whoever does has stopped scanning.
    const forget = () => {
      buffer.current = "";
    };
    document.addEventListener("keydown", onKey, true);
    document.addEventListener("pointerdown", forget, true);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      document.removeEventListener("pointerdown", forget, true);
    };
  }, []);

  return {
    // The part of a scan whose Enter has not come yet, taken out of the buffer.
    takePartial: () => {
      const text = buffer.current;
      buffer.current = "";
      return text;
    },
  };
}
