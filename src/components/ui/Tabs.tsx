"use client";

import { useEffect, useRef } from "react";

type Option<T> = readonly [value: T, label: string];
type Props<T> = { label: string; options: readonly Option<T>[]; value: T; onPick: (value: T) => void };

/** A choice in a row: white, and the chosen one in the shop's colour. */
export const chip =
  "press flex min-h-11 shrink-0 items-center gap-1.5 rounded-chip bg-panel px-[17px] font-semibold whitespace-nowrap text-ink ring-1 ring-inset ring-line aria-pressed:bg-primary aria-pressed:text-on-primary aria-pressed:ring-transparent";

/** The parts of a page. Too many for a phone scroll sideways, with the chosen one in sight. */
export function Tabs<T extends string>({ label, options, value, onPick, id }: Props<T> & { id?: string }) {
  const row = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const chosen = row.current?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (chosen) row.current!.scrollLeft = chosen.offsetLeft - 24;
  }, [value]);
  return (
    <div ref={row} role="group" aria-label={label} className="relative -mx-3 flex gap-2 overflow-x-auto px-3 py-0.5 [scrollbar-width:none] lg:mx-0 lg:px-0.5">
      {options.map(([key, text]) => (
        <button
          key={key}
          id={id && `${id}-${key}`}
          type="button"
          aria-pressed={value === key}
          onClick={(e) => (e.currentTarget.focus(), onPick(key))}
          className={chip}
        >
          {text}
        </button>
      ))}
    </div>
  );
}

/** Two or three ways to see the same thing. */
export function Switch<T extends string | number>({ label, options, value, onPick, id, className = "" }: Props<T> & { id?: string; className?: string }) {
  return (
    <div role="group" aria-label={label} className={`grid auto-cols-fr grid-flow-col rounded-control bg-ink/5 p-1 ${className}`}>
      {options.map(([key, text]) => (
        <button
          key={key}
          id={id && `${id}-${key}`}
          type="button"
          aria-pressed={value === key}
          onClick={(e) => (e.currentTarget.focus(), onPick(key))}
          className="min-h-11 rounded-segment px-3 text-[15px] font-medium text-ink-muted hover:text-ink aria-pressed:bg-panel dark:aria-pressed:bg-ink/15 aria-pressed:font-semibold aria-pressed:text-ink aria-pressed:shadow-sm"
        >
          {text}
        </button>
      ))}
    </div>
  );
}
