"use client";

import { useState, type ReactNode } from "react";
import { Search, SlidersHorizontal } from "lucide-react";
import { secondaryButton } from "@/components/feature/settings/Field.tsx";
import { card } from "@/components/ui/Page.tsx";

/** One line over a list: the search box, `quick` filters, and a button that opens the others. */
export function Filters({ id, search, quick, tuck = false, more, chosen, onClear }: {
  id: string;
  search: ReactNode;
  /** The most used filters, always in view. */
  quick?: ReactNode;
  /** On a phone `quick` waits behind the button too, so the search and the button share one line. */
  tuck?: boolean;
  /** The other filters, each with its label. */
  more?: ReactNode;
  /** How many filters are in use, the search not counted. */
  chosen: number;
  onClear: () => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="space-y-2">
      {/* On the page's grey, so the fields are white here; those behind the button lie on a card. */}
      <div className="flex flex-wrap items-center gap-2 [&_input]:min-h-12 [&_input]:bg-panel! [&_input]:ring-1 [&_input]:ring-line [&_select]:bg-panel [&_select]:font-semibold [&_select]:ring-1 [&_select]:ring-line">
        <div className="relative min-w-[160px] flex-1 [&_input]:pl-[46px]! [&:has(select)>svg]:hidden">
          <Search size={20} aria-hidden className="pointer-events-none absolute top-3.5 left-4 z-[1] text-ink-muted" />
          {search}
        </div>
        {tuck ? <div className={`contents ${open ? "" : "max-sm:hidden"} max-sm:[&>*]:order-1 max-sm:[&>*]:flex-1 max-sm:[&>*]:basis-36`}>{quick}</div> : quick}
        {more && (
          <button type="button" aria-expanded={open} aria-controls={`${id}-filters`} onClick={() => setOpen((o) => !o)} className={secondaryButton}>
            <SlidersHorizontal size={18} aria-hidden />
            {chosen > 0 ? `Filters (${chosen})` : "Filters"}
          </button>
        )}
        {chosen > 0 && (
          <button type="button" onClick={onClear} className={secondaryButton}>
            Clear filters
          </button>
        )}
      </div>
      {more && (
        <div id={`${id}-filters`} className={`${open ? "grid" : "hidden"} ${card} grid-cols-2 gap-x-3 gap-y-3 sm:grid-cols-3 lg:grid-cols-4`}>
          {more}
        </div>
      )}
    </div>
  );
}
