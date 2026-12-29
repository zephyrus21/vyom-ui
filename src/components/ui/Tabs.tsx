"use client";

import { useEffect, useRef } from "react";

type Option<T> = readonly [value: T, label: string];
type Props<T> = { label: string; options: readonly Option<T>[]; value: T; onPick: (value: T) => void };

/** The parts of a page, underlined. Too many for a phone scroll sideways, with the chosen one in sight. */
export function Tabs<T extends string>({ label, options, value, onPick, id }: Props<T> & { id?: string }) {
  const row = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const chosen = row.current?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (chosen) row.current!.scrollLeft = chosen.offsetLeft - 24;
  }, [value]);
  return (
    <div ref={row} role="group" aria-label={label} className="relative flex gap-6 overflow-x-auto border-b border-line [scrollbar-width:none]">
      {options.map(([key, text]) => (
        <button
          key={key}
          id={id && `${id}-${key}`}
          type="button"
          aria-pressed={value === key}
          onClick={(e) => (e.currentTarget.focus(), onPick(key))}
          className="min-h-11 shrink-0 whitespace-nowrap border-b-[3px] border-transparent px-1 text-base font-medium text-ink-muted -outline-offset-2 hover:text-ink aria-pressed:border-primary-ink aria-pressed:font-semibold aria-pressed:text-ink"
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
    <div role="group" aria-label={label} className={`grid auto-cols-fr grid-flow-col rounded-full bg-ink/5 p-1 ${className}`}>
      {options.map(([key, text]) => (
        <button
          key={key}
          id={id && `${id}-${key}`}
          type="button"
          aria-pressed={value === key}
          onClick={(e) => (e.currentTarget.focus(), onPick(key))}
          className="min-h-11 rounded-full px-3 text-[15px] font-medium text-ink-muted hover:text-ink aria-pressed:bg-panel aria-pressed:font-semibold aria-pressed:text-ink aria-pressed:shadow-sm"
        >
          {text}
        </button>
      ))}
    </div>
  );
}
