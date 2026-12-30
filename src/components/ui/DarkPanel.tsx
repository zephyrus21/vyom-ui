"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";

/** What a page is about, in one large figure on the dark, with what belongs to it at the right and `Block`s under it. */
export function DarkPanel({ label, value, aside, dim = false, name, children }: { label: ReactNode; value: ReactNode; aside?: ReactNode; dim?: boolean; name: string; children?: ReactNode }) {
  return (
    <section aria-label={name} className="dark-panel on-dark min-w-0 rounded-[18px] px-[18px] py-4 lg:px-[22px] lg:py-5">
      <div className={`flex flex-wrap items-end justify-between gap-x-5 gap-y-1 ${dim ? "opacity-60" : ""}`}>
        <div className="min-w-0">
          <h2 className="text-ink-muted lg:text-[17px]">{label}</h2>
          <p className="num text-[clamp(34px,11vw,44px)] leading-[1.1] font-bold [overflow-wrap:anywhere] lg:text-[56px] lg:leading-none">{value}</p>
        </div>
        {aside && <div className="text-ink-muted lg:text-right">{aside}</div>}
      </div>
      {children}
    </section>
  );
}

/** The blocks of a panel: two in a row on a phone, all in one on a computer. */
export const blocks = "mt-3 grid grid-cols-2 gap-2.5 max-lg:[&>:last-child:nth-child(odd)]:col-span-2 lg:mt-4 lg:auto-cols-fr lg:grid-flow-col lg:grid-cols-none lg:gap-3";

/** A figure on the dark: a link where one may open its page, a button where it narrows the list (`pressed` when it does). */
export function Block({ label, value, words = false, under, href, onClick, pressed, icon: Icon, className = "flex", dim = false }: {
  label: string;
  value: ReactNode;
  words?: boolean;
  under?: string;
  href?: string;
  onClick?: () => void;
  pressed?: boolean;
  icon: LucideIcon;
  className?: string;
  dim?: boolean;
}) {
  const box = `${className} min-w-0 items-center gap-[11px] rounded-[14px] px-[13px] py-[11px] text-left ${pressed ? "bg-white/25" : "bg-white/8"} ${dim ? "opacity-60" : ""}`;
  const inside = (
    <>
      <span aria-hidden className="grid size-10 shrink-0 place-items-center rounded-[13px] bg-white/10 text-glow max-[379px]:hidden">
        <Icon size={20} />
      </span>
      <span className="block min-w-0">
        <span className="block text-sm leading-tight text-ink-muted">{label}</span>
        <span className={`block leading-[1.15] font-bold [overflow-wrap:anywhere] ${words ? "text-[17px]" : "num text-[21px]"}`}>{value}</span>
        {under && <span className="block text-[13px] leading-tight text-ink-muted">{under}</span>}
      </span>
    </>
  );
  if (href) {
    return (
      <Link href={href} data-figure={label} className={`${box} hover:bg-white/15`}>
        {inside}
      </Link>
    );
  }
  if (onClick) {
    return (
      <button type="button" aria-pressed={pressed} onClick={onClick} data-figure={label} className={`${box} press hover:bg-white/15`}>
        {inside}
      </button>
    );
  }
  return (
    <div data-figure={label} className={box}>
      {inside}
    </div>
  );
}
