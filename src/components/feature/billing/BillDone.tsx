"use client";

import { PrintBar } from "@/components/feature/bills/PrintBar.tsx";
import { primaryButton } from "@/components/feature/settings/Field.tsx";
import { Modal } from "@/components/ui/Modal.tsx";
import { money } from "@/lib/payment.ts";
import type { BillDetail } from "@/shared/billing-schemas.ts";
import { parseMoney } from "@/shared/decimal.ts";

// The saved bill: what to hand back, what went on udhaar, printing, and the way to the next bill.
export function BillDone({ bill, stays, onClose }: { bill: BillDetail; stays?: boolean; onClose: () => void }) {
  const cur = bill.seller.currency;
  const change = bill.change === null ? 0n : parseMoney(bill.change);
  const udhaar = parseMoney(bill.udhaar);
  const balance = bill.balanceAfter;
  return (
    <Modal title="Bill saved" onClose={onClose}>
      <div className="space-y-4 text-center [overflow-wrap:anywhere]">
        <p className="num text-[15px] font-bold text-ink-muted">{bill.number}</p>
        <p className="num text-2xl font-extrabold text-ink">{`Total ${money(parseMoney(bill.total), cur)}`}</p>
        {change > 0n && (
          <p className="num rounded-xl border border-line bg-surface px-3 py-3 text-4xl font-extrabold text-ink">
            <span className="block text-[14px] font-bold text-ink-muted">Change to give</span>
            {money(change, cur)}
          </p>
        )}
        {udhaar > 0n && (
          <p className="num text-[16px] font-bold text-ink">
            {`Put on udhaar: ${money(udhaar, cur)}`}
            {balance !== null && !balance.startsWith("-") && <span className="block text-[14px] text-ink-muted">{`Owes ${money(parseMoney(balance), cur)} now`}</span>}
          </p>
        )}
        {stays && (
          <p role="alert" className="rounded-xl border border-danger bg-danger-bg px-3 py-2 text-[14px] font-semibold text-ink">
            {"This device couldn't remove this bill from its storage. If it comes back after a reload, don't take payment for it again."}
          </p>
        )}
        <div className="flex justify-center empty:hidden">
          <PrintBar bill={bill} />
        </div>
        <button type="button" data-modal-initial onClick={onClose} className={`${primaryButton} w-full`}>
          New bill
        </button>
      </div>
    </Modal>
  );
}
