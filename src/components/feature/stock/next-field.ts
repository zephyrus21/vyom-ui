import type { KeyboardEvent } from "react";

// The controls a person types in, in page order. Buttons and checkboxes are left out, so Enter never lands on Remove.
const TYPEABLE =
  "input:not([disabled]):not([type=checkbox]):not([type=file]):not([type=hidden]):not([type=button]):not([type=submit]), select:not([disabled]), textarea:not([disabled])";

export function focusNext(from: HTMLElement): void {
  const form = from.closest("form");
  if (!form) return;
  const items = Array.from(form.querySelectorAll<HTMLElement>(TYPEABLE));
  items[items.indexOf(from) + 1]?.focus();
}

// Enter in a scanner's barcode box moves to the next field to type in. It never saves the product.
export function noSubmit(event: KeyboardEvent<HTMLInputElement>): void {
  if (event.key !== "Enter") return;
  event.preventDefault();
  focusNext(event.currentTarget);
}
