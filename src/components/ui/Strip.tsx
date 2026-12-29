"use client";

// The figures of a page in one strip: label, large amount and a line under it, parted by thin lines from lg.
import Link from "next/link";
import type { ReactNode } from "react";

/** A strip of figures: two columns below lg, or `cols` the caller gives it (Assets has five counts). */
export const stripOf = (cols = "grid-cols-2") => `grid ${cols} gap-x-4 gap-y-3 lg:flex lg:gap-0`;
export const figureBox = "min-w-0 lg:flex-1 lg:border-l lg:border-line lg:px-6 lg:first:border-l-0 lg:first:pl-0";
export const figureLabel = "text-sm font-medium text-ink-muted";
const figureText = "mt-1 font-bold text-ink [overflow-wrap:anywhere]";
export const figureValue = `num ${figureText} text-2xl sm:text-[28px] sm:leading-9 xl:text-[36px]`;
// Words (not counted yet) at 20 px, so they do not outweigh the amounts beside them.
const figureWords = `${figureText} text-xl leading-7`;
const note = "text-sm text-ink-muted [overflow-wrap:anywhere]";

export function Strip({ cols, children }: { cols?: string; children: ReactNode }) {
  return <div className={stripOf(cols)}>{children}</div>;
}

/**
 * A figure of a strip. It is a link where `href` is given, a button where `onClick` is (`pressed` marks a filter
 * that is on), and plain text otherwise. Words (not counted yet) are smaller, so they do not outweigh the amounts.
 */
export function StripFigure({
  label,
  value,
  words = false,
  under = [],
  dim = false,
  href,
  onClick,
  pressed = false,
}: {
  label: string;
  value: ReactNode;
  words?: boolean;
  under?: (string | false)[];
  dim?: boolean;
  href?: string;
  onClick?: () => void;
  pressed?: boolean;
}) {
  const mark = pressed ? "underline decoration-2 decoration-primary-ink underline-offset-[6px]" : "";
  const inside = (
    <>
      <p className={figureLabel}>{label}</p>
      <p className={`${words ? figureWords : figureValue} ${mark}`}>{value}</p>
      {under.map((line) => line && (
        <p key={line} className={note}>
          {line}
        </p>
      ))}
    </>
  );
  const shape = `${figureBox} ${dim ? "opacity-60" : ""} hover:bg-ink/5`;
  if (href) {
    return (
      <Link href={href} data-figure={label} className={shape}>
        {inside}
      </Link>
    );
  }
  if (onClick) {
    return (
      <button type="button" aria-pressed={pressed} onClick={onClick} data-figure={label} className={`${shape} text-left`}>
        {inside}
      </button>
    );
  }
  return (
    <div data-figure={label} className={`${figureBox} ${dim ? "opacity-60" : ""}`}>
      {inside}
    </div>
  );
}

/** An open section of a page: no box, its heading above it; on a phone a thin line parts it from the one before. */
export const openSection = "min-w-0 max-lg:border-t max-lg:border-line-soft max-lg:pt-6 max-lg:first:border-t-0 max-lg:first:pt-0";
