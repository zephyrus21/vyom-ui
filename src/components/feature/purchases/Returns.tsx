"use client";

import { secondaryButton } from "@/components/feature/settings/Field.tsx";
import { useSession } from "@/components/system/SessionProvider.tsx";
import type { PurchaseDetail } from "@/lib/purchase-form.ts";
import { dayText, money } from "@/lib/receipt-text.ts";
import { lineOf, piecesOf, piecesText, restOf, SETTLE_TEXT, type ReturnRow } from "@/lib/supplier-return.ts";
import { parseQty } from "@/shared/decimal.ts";

export type ReturnAct = "slip" | "arrived" | "givenUp" | "undo";

// A purchase's returns, what each stands at, and what may still be done. `may`: the person may act on them here.
export function Returns({ purchase: p, may, onAct }: { purchase: PurchaseDetail; may: boolean; onAct: (button: HTMLElement, act: ReturnAct, row: ReturnRow) => void }) {
  const { me } = useSession();
  const goods = (r: ReturnRow, qty: (l: ReturnRow["lines"][number]) => bigint) =>
    r.lines
      .filter((l) => qty(l) > 0n)
      .map((l) => {
        const line = lineOf(p, l.lineNo);
        return `${piecesText(line, piecesOf(line, qty(l), l.inPieces))} of ${line.name}`;
      })
      .join(", ");
  return (
    <section aria-label="Returns" className="border-t border-line pt-2 text-[14px]">
      <h3 className="text-sm font-medium text-ink-muted">Returns</h3>
      <ul className="divide-y divide-line-soft">
        {p.returns.map((r) => {
          const replacing = r.settle === "replacement";
          const rest = replacing ? goods(r, restOf) : "";
          const came = goods(r, (l) => parseQty(l.arrived));
          const gaveUp = goods(r, (l) => parseQty(l.givenUp));
          // Said where it is not the value shown above: less for goods kept off the value, or only for what won't come.
          const given = !r.undone && r.less !== undefined && (replacing ? gaveUp !== "" : r.less !== r.value) ? money(r.less, me.shop.currency) : null;
          const button = (act: ReturnAct, label: string) => (
            <button type="button" aria-haspopup="dialog" onClick={(e) => onAct(e.currentTarget, act, r)} className={secondaryButton}>
              {label}
            </button>
          );
          return (
            <li key={r.id} className="space-y-1 py-2 [overflow-wrap:anywhere]">
              <div className="flex flex-wrap justify-between gap-x-3">
                <span className={`min-w-0 font-semibold text-ink ${r.undone ? "line-through" : ""}`}>{`${r.number} · ${dayText(r.onDate)} · ${r.branchName}`}</span>
                {r.value !== undefined && <span className={`num ml-auto font-bold whitespace-nowrap text-ink ${r.undone ? "line-through" : ""}`}>{money(r.value, me.shop.currency)}</span>}
              </div>
              <p className="text-ink-muted">{`${goods(r, (l) => parseQty(l.qty))} · ${SETTLE_TEXT[r.settle]}`}</p>
              {r.undone && <p className="font-semibold text-ink">{r.undoneReason ? `Undone: ${r.undoneReason}` : "Undone"}</p>}
              {given !== null && <p className="num text-ink">{replacing ? `They give ${given} for what won't come` : `They give ${given}`}</p>}
              {!r.undone && rest !== "" && <p className="font-semibold text-warn">{`Still to come: ${rest}`}</p>}
              {!r.undone && came !== "" && <p className="text-ink">{`Arrived: ${came}`}</p>}
              {!r.undone && gaveUp !== "" && <p className="text-ink">{`Won't come: ${gaveUp}`}</p>}
              <div className="flex flex-wrap gap-2">
                {button("slip", "Slip")}
                {may && !r.undone && rest !== "" && (
                  <>
                    {button("arrived", "It arrived")}
                    {!p.pricesMissing && button("givenUp", "It won't come")}
                  </>
                )}
                {may && r.undoes && button("undo", r.undoes === "wontCome" ? "Undo “It won't come”" : "Undo return")}
              </div>
              {may && !r.undone && rest !== "" && p.pricesMissing && <p className="text-ink-muted">{"Enter the missing prices to record that it won't come."}</p>}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
