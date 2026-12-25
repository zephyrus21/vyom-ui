"use client";

import { Modal } from "@/components/ui/Modal.tsx";
import { moneyText } from "@/lib/money.ts";
import { variantLabel } from "@/lib/stock-form.ts";
import type { BillingProduct } from "@/shared/billing-schemas.ts";
import { stockText } from "@/shared/stock-rules.ts";

// Which size or colour of a tapped product.
export function OptionChooser({ row, currency, onChoose, onClose }: { row: BillingProduct; currency: string; onChoose: (variantId: string) => void; onClose: () => void }) {
  return (
    <Modal title={row.name} onClose={onClose}>
      <ul className="divide-y divide-line-soft">
        {row.variants.map((v) => {
          const label = variantLabel(v.optionValues);
          const price = row.asksPrice ? null : moneyText(v.price, currency);
          return (
            <li key={v.id}>
              <button
                type="button"
                aria-label={price === null ? label : `${label}, ${price}`}
                onClick={() => onChoose(v.id)}
                className="flex min-h-14 w-full flex-wrap items-center justify-between gap-x-3 rounded-xl px-2 py-2 text-left text-base font-medium text-ink hover:bg-ink/5"
              >
                <span className="min-w-0 [overflow-wrap:anywhere]">{label}</span>
                <span className="num min-w-0 text-right font-bold [overflow-wrap:anywhere]">
                  {price}
                  {row.countsStock && <span className="block text-[13px] font-normal text-ink-muted">{`${stockText(v, row.unitName, row.pieceUnitName)} in stock`}</span>}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </Modal>
  );
}
