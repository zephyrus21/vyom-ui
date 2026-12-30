"use client";

import Link from "next/link";
import { useRef, type ReactNode } from "react";
import { ChevronDown, Loader2 } from "lucide-react";
import { secondaryButton } from "@/components/feature/settings/Field.tsx";
import type { Card, DashboardResponse } from "@/shared/dashboard-schemas.ts";
import type { useCard } from "./useCard.ts";

/** A card's frame, white on the page's grey: its heading, and its answer, its loading or its failure with a way to try again. */
export function Frame<C extends Card>({ name, title, link, aside, fold, answer, children }: {
  name: C;
  title: string;
  link?: { href: string; label: string };
  /** At the right of the heading. */
  aside?: ReactNode;
  /** The heading is a button that folds the card, which leaves out what is in it itself. */
  fold?: { open: boolean; onToggle: () => void };
  answer: ReturnType<typeof useCard<C>>;
  children: (data: DashboardResponse<C>) => ReactNode;
}) {
  const { data, error, stale, retry } = answer;
  const section = useRef<HTMLElement>(null);
  return (
    <section
      ref={section}
      data-card={name}
      tabIndex={-1}
      aria-label={title}
      aria-busy={stale}
      className="min-w-0 rounded-[18px] bg-panel px-4 pt-2 pb-4 shadow-sm ring-1 ring-line lg:px-[18px]"
    >
      <div className="mb-1 flex min-h-11 max-lg:mb-1 flex-wrap items-center justify-between gap-x-3">
        <h2 className={`min-w-0 text-[19px] font-bold text-ink [overflow-wrap:anywhere] ${fold ? "" : "flex-1"}`}>
          {fold ? (
            <button type="button" aria-expanded={fold.open} onClick={fold.onToggle} className="flex min-h-11 items-center gap-1.5 text-left">
              {title}
              <ChevronDown size={20} aria-hidden className={`shrink-0 text-ink-muted motion-safe:transition-transform ${fold.open ? "rotate-180" : ""}`} />
            </button>
          ) : (
            title
          )}
        </h2>
        {link && (
          <Link href={link.href} className="-my-1 inline-flex min-h-11 items-center font-semibold text-primary-ink">
            {link.label}
          </Link>
        )}
        {aside}
      </div>
      {error !== null ? (
        <div className="space-y-2">
          <p role="alert" className="text-sm font-medium text-ink [overflow-wrap:anywhere]">{`This could not be loaded. ${error}`}</p>
          <button
            type="button"
            onClick={() => {
              section.current?.focus({ preventScroll: true }); // the button goes while it loads
              retry();
            }}
            className={secondaryButton}
          >
            Try again
          </button>
        </div>
      ) : data === null ? (
        <Loader2 size={20} className="animate-spin text-ink-muted" role="img" aria-label={`Loading ${title}`} />
      ) : (
        <div className={stale ? "opacity-60" : ""}>{children(data)}</div>
      )}
    </section>
  );
}
