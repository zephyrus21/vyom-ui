"use client";

import { useState, type ReactNode } from "react";
import { SlidersHorizontal } from "lucide-react";
import { secondaryButton } from "@/components/feature/settings/Field.tsx";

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
      <div className="flex flex-wrap items-center gap-2">
        <div className="min-w-[160px] flex-1">{search}</div>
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
        <div id={`${id}-filters`} className={`${open ? "grid" : "hidden"} grid-cols-2 gap-x-2 gap-y-3 rounded-[18px] py-1 sm:grid-cols-3 lg:grid-cols-4`}>
          {more}
        </div>
      )}
    </div>
  );
}
