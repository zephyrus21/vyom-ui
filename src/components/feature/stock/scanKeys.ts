import { useEffect, useRef, type RefObject } from "react";

// Where a key goes in a form that takes scans, decided here and nowhere else (the search box only searches on its own
// Enter). A scanner types a fast row of keys that ends in Enter; only `ignoreFast` has to measure their time:
// 1. While the line takes no keys (a save is running or frozen), they are collected, and Enter hands the text over.
//    A scan that has started stays collected until its Enter, so half a code never lands in a field.
// 2. A character typed with the focus outside a text box goes to the search box, else to the quantity.
// 3. Enter in a field or a list of the line never saves, only the Save button does; `onFieldEnter` says where a field leads.
export type KeyRules = {
  held: () => boolean;
  onScan: (text: string) => void;
  // Left out: Enter does what the form itself has it do.
  onFieldEnter?: (field: HTMLInputElement) => void;
  // Another reader of keys is in charge: do nothing.
  off?: boolean;
  // For a form where no field is to take a scan. Three keys as fast as a scanner's are one: the field gets back what it
  // held, and they and all that follows go to `onScan` at Enter, however long that takes. A search box is left alone:
  // its own Enter takes its whole text. Not so the top bar's (a combobox): it finds bills and people, it takes no scan.
  ignoreFast?: boolean;
  // Only the end of such a scan was read, because it paused: nothing is looked up, and this is to be said.
  onBroken?: (message: string) => void;
  // For a form a person types into, and which takes no scan: every key reaches its field or list, and only Enter tells.
  // A row of SCAN_KEYS or more, each as fast as a scanner's and Enter too, was a scan: what was held before the row is
  // put back and the row goes to `onScan`. Without that Enter nothing is touched.
  // A function picks the fields judged this way; under `ignoreFast` they are left out of it.
  judgeAtEnter?: boolean | ((field: Element) => boolean);
};

// A scanner sends a character every few milliseconds; nobody types three in a row this fast.
const FAST_MS = 40;

// With `judgeAtEnter`: nobody types this many so fast and presses Enter as fast again.
const SCAN_KEYS = 6;

// A scanner that stops for a moment goes on well within this.
const PAUSE_MS = 300;

// Keys a person presses and a scanner never does.
const BY_HAND = ["Backspace", "Delete", "Tab", "Escape", "ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"];

// Puts text into a field or a list the way a person does, so that React hears of it.
function setValue(input: Box, value: string) {
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), "value")!.set!.call(input, value);
  input.dispatchEvent(new Event(input instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }));
}

// A short low tone for a scan that went wrong. Where the browser has no sound, the words say it alone.
export function beep(): void {
  try {
    const audio = new window.AudioContext();
    const tone = audio.createOscillator();
    tone.frequency.value = 220;
    tone.connect(audio.destination);
    tone.onended = () => void audio.close();
    tone.start();
    tone.stop(audio.currentTime + 0.25);
  } catch {
    // No sound here.
  }
}

// What a field held before a row of keys; `at` is the time of the row's latest key.
type Box = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
type Start = { at: number; field: Box; before: string };
const NO_RUN = { at: 0, field: null as Box | null, before: "", text: "", n: 0, prior: null as Start | null };

export function useScanKeys(rules: KeyRules) {
  const buffer = useRef("");
  // The row of fast keys into one field, with what the field held before it, and the keys just before the row, if any.
  const run = useRef(NO_RUN);
  // Keys with no pause between them as long as PAUSE_MS, from the first: where a scan that paused began. `wall` is this
  // machine's own clock, for `reading`.
  const chain = useRef<(Start & { wall: number }) | null>(null);
  // What is being collected is only the end of a scan.
  const broken = useRef(false);
  const latest = useRef(rules);
  useEffect(() => {
    latest.current = rules;
  });
  useEffect(() => {
    const endRow = () => {
      run.current = NO_RUN;
      chain.current = null;
    };
    const drop = () => {
      buffer.current = "";
      broken.current = false;
      endRow();
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.isComposing || event.ctrlKey || event.metaKey || event.altKey) return;
      const { held, onScan, onFieldEnter, off, ignoreFast, onBroken, judgeAtEnter } = latest.current;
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
          const lost = broken.current;
          drop();
          if (!lost) onScan(text);
        } else if (printable && (event.key !== " " || buffer.current !== "")) {
          stop();
          buffer.current += event.key;
        } else if (BY_HAND.includes(event.key)) {
          drop();
        }
        return;
      }

      const at = document.activeElement;
      // A list is judged this way under `ignoreFast` too: what its type-ahead takes can't be held back key by key.
      const atBox = at instanceof HTMLInputElement || at instanceof HTMLTextAreaElement || at instanceof HTMLSelectElement;
      const atEnter = atBox && (typeof judgeAtEnter === "function" ? judgeAtEnter(at) : !!judgeAtEnter);
      if (atEnter || (ignoreFast && at instanceof HTMLSelectElement)) {
        const now = event.timeStamp;
        const r = run.current;
        const quick = r.field === at && now - r.at < FAST_MS;
        if (printable) {
          run.current = quick ? { ...r, at: now, text: r.text + event.key, n: r.n + 1 } : { at: now, field: at, before: at.value, text: event.key, n: 1, prior: null };
        } else if (event.key === "Enter" && quick && r.n >= SCAN_KEYS) {
          stop();
          endRow();
          setValue(at, r.before);
          onScan(r.text);
          return;
        }
      }
      // Enter ends a row of keys, and so does a key only a person presses.
      if (event.key === "Enter" || BY_HAND.includes(event.key)) endRow();
      if (ignoreFast && !atEnter && printable && at instanceof HTMLInputElement) {
        const now = event.timeStamp;
        const r = run.current;
        const last = chain.current !== null && now - chain.current.at < PAUSE_MS ? chain.current : null;
        const quick = r.field === at && now - r.at < FAST_MS;
        run.current = quick ? { ...r, at: now, text: r.text + event.key, n: r.n + 1 } : { at: now, field: at, before: at.value, text: event.key, n: 1, prior: last };
        chain.current = { ...(last ?? { field: at, before: at.value }), at: now, wall: performance.now() };
        if ((at.type === "search" && at.getAttribute("role") !== "combobox") || run.current.n < 3) return;
        // A scan: it stays open until its Enter.
        const { before, text, prior } = run.current;
        stop();
        setValue(at, before);
        buffer.current = text;
        if (prior !== null) {
          broken.current = true;
          setValue(prior.field, prior.before);
          beep();
          const number = ["decimal", "numeric", "tel"].includes(prior.field.getAttribute("inputmode") ?? "");
          onBroken?.(number ? "The scan broke off. Check the number, then scan again." : "The scan broke off. Scan it again.");
        }
        return;
      }
      if (event.key === "Enter") {
        // Enter in a field or a list would submit the form by itself. The search box has its own Enter. A list keeps
        // the focus, so that one more Enter does not save either.
        const field = event.target;
        if (!onFieldEnter) return;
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
    const forget = () => drop();
    document.addEventListener("keydown", onKey, true);
    document.addEventListener("pointerdown", forget, true);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      document.removeEventListener("pointerdown", forget, true);
    };
  }, []);

  return {
    // A scan is arriving: the focus is not to be moved.
    reading: () => buffer.current !== "" || (chain.current !== null && performance.now() - chain.current.wall < PAUSE_MS),
    // The part of a scan whose Enter has not come yet, taken out of the buffer.
    takePartial: () => {
      const text = buffer.current;
      buffer.current = "";
      return text;
    },
  };
}

export const TYPED = 'input:not([type="radio"], [type="checkbox"]), textarea, select';
const SCANNED = "A barcode was scanned. It was not used here.";

// A form that takes no scan at all (a return, a cancel, a customer's account): a scanner's Enter is never a press of
// Save, on whatever has the focus, and what it typed into a field is taken out again. Nothing a person types is held
// back. Their Enter still works; in a field it goes on to what comes next.
export function useNoScanForm(form: RefObject<HTMLFormElement | null>, busy: boolean, say: (message: string) => void) {
  useScanKeys({
    held: () => busy || !document.activeElement?.matches(TYPED),
    onScan: () => say(SCANNED),
    onFieldEnter: (field) => {
      const stops = [...form.current!.querySelectorAll<HTMLElement>('input, textarea, select, button[type="submit"]')].filter((e) => !e.matches(":disabled"));
      stops[stops.indexOf(field) + 1]?.focus();
    },
    judgeAtEnter: true,
  });
}
