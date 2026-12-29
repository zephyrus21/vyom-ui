"use client";

import Link from "next/link";
import { useRef, type ReactNode } from "react";
import { Loader2 } from "lucide-react";
import { secondaryButton } from "@/components/feature/settings/Field.tsx";
import type { Card, DashboardResponse } from "@/shared/dashboard-schemas.ts";
import type { useCard } from "./useCard.ts";

/** A card's frame: its heading, and its answer, its loading or its failure with a way to try again. */
export function Frame<C extends Card>({ name, title, link, plain = false, quiet = false, answer, children }: {
  name: C;
  title: string;
  link?: { href: string; label: string };
  /** No border: what is inside has its own tiles. */
  plain?: boolean;
  /** Only for screen readers: the title is said, not drawn. */
  quiet?: boolean;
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
      className={`min-w-0 ${plain ? "" : "rounded-[18px] border border-line px-4 pt-2 pb-4 lg:border-0 lg:p-0"}`}
    >
      {quiet ? (
        <h2 className="sr-only">{title}</h2>
      ) : (
      <div className="mb-2 flex min-h-11 max-lg:mb-1 flex-wrap items-center justify-between gap-x-3">
        <h2 className="min-w-0 text-lg font-semibold text-ink [overflow-wrap:anywhere]">{title}</h2>
        {link && (
          <Link href={link.href} className="-my-1 inline-flex min-h-11 items-center text-[15px] font-semibold text-primary-ink underline underline-offset-4">
            {link.label}
          </Link>
        )}
      </div>
      )}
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
