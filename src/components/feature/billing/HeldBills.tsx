"use client";

import { useState } from "react";
import { dangerButton, secondaryButton, primaryButton } from "@/components/feature/settings/Field.tsx";
import { Modal } from "@/components/ui/Modal.tsx";
import { cartTotals, signedMoneyText, type BillSettings } from "@/lib/cart.ts";
import type { HeldBill } from "@/lib/held-bills.ts";

// The bills set aside on this device, newest first.
export function HeldBills({
  bills,
  settings,
  currency,
  timezone,
  onTake,
  onDelete,
  onClose,
}: {
  bills: HeldBill[];
  settings: BillSettings;
  currency: string;
  timezone: string;
  onTake: (id: string) => void;
  onDelete: (id: string) => void;
  onClose: () => void;
}) {
  const [asked, setAsked] = useState<string | null>(null);
  const when = new Intl.DateTimeFormat("en-IN", { timeZone: timezone, day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

  return (
    <Modal title="Held bills" onClose={onClose}>
      {bills.length === 0 && <p className="text-[14px] text-ink-muted">No bills are held.</p>}
      <ul className="divide-y divide-line-soft">
        {bills.map((bill) => (
          <li key={bill.id} className="space-y-2 py-3">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3">
              <p className="min-w-0 text-[15px] font-semibold text-ink [overflow-wrap:anywhere]">{bill.cart.customer?.name || when.format(bill.at)}</p>
              <p className="num text-[17px] font-bold text-ink">{signedMoneyText(cartTotals(bill.cart, settings).total, currency)}</p>
            </div>
            <p className="text-[13px] text-ink-muted [overflow-wrap:anywhere]">
              {`${bill.cart.lines.length === 1 ? "1 item" : `${bill.cart.lines.length} items`}: ${bill.cart.lines
                .slice(0, 3)
                .map((l) => l.row.name)
                .join(", ")}`}
            </p>
            <div className="flex gap-2.5">
              <button type="button" onClick={() => onTake(bill.id)} className={`${primaryButton} flex-1`}>
                Take back
              </button>
              <button
                type="button"
                onClick={() => {
                  if (asked !== bill.id) return setAsked(bill.id);
                  setAsked(null);
                  onDelete(bill.id);
                }}
                className={dangerButton}
              >
                {asked === bill.id ? "Delete for good" : "Delete"}
              </button>
            </div>
          </li>
        ))}
      </ul>
    </Modal>
  );
}
