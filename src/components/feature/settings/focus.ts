import { useEffect, useRef, type RefObject } from "react";

// When a dialog closes and nothing has focus (its opener was removed, e.g. a deleted person or a removed logo),
// focus `target` instead of leaving focus on the page body.
export function useFocusAfterDialog(open: boolean, target: RefObject<HTMLElement | null>): void {
  const wasOpen = useRef(false);
  useEffect(() => {
    if (open) {
      wasOpen.current = true;
      return;
    }
    if (!wasOpen.current) return;
    wasOpen.current = false;
    if (!document.activeElement || document.activeElement === document.body) target.current?.focus();
  }, [open, target]);
}
