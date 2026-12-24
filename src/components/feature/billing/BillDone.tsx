"use client";

import { PrintBar } from "@/components/feature/bills/PrintBar.tsx";
import { primaryButton } from "@/components/feature/settings/Field.tsx";
import { Modal } from "@/components/ui/Modal.tsx";
import { money } from "@/lib/payment.ts";
import { billPointsRows, keptText } from "@/lib/receipt-text.ts";
import type { BillDetail } from "@/shared/billing-schemas.ts";
import type { ReturnDetail } from "@/shared/return-schemas.ts";
import { parseMoney } from "@/shared/decimal.ts";

const BY = { cash: "in cash", upi: "by UPI", card: "by card" } as const;
const some = (amount: string) => /[1-9]/.test(amount);
const hand = "num rounded-xl border border-line bg-surface px-3 py-3 text-2xl font-extrabold text-ink";

// The saved bill: what to hand back, what went on udhaar, printing, and the way to the next bill. After an exchange
// also its return, whose slip is the customer's second paper.
export function BillDone({ bill, returned, held, stays, onClose }: { bill: BillDetail; returned?: ReturnDetail; held?: boolean; stays?: boolean; onClose: () => void }) {
  const cur = bill.seller.currency;
  const change = bill.change === null ? 0n : parseMoney(bill.change);
  const udhaar = parseMoney(bill.udhaar);
  const balance = bill.balanceAfter;
  return (
    <Modal title={returned ? "Exchange saved" : "Bill saved"} onClose={onClose}>
      <div className="space-y-4 text-center [overflow-wrap:anywhere]">
        <p className="num text-[15px] font-bold text-ink-muted">{bill.number}</p>
        <p className="num text-2xl font-extrabold text-ink">{`Total ${money(parseMoney(bill.total), cur)}`}</p>
        {returned?.givenMethod && some(returned.given) && <p className={hand}>{`Give the customer ${money(parseMoney(returned.given), cur)} ${BY[returned.givenMethod]}.`}</p>}
        {returned && some(returned.kept) && <p className="num text-[16px] font-bold text-ink">{keptText(returned)}</p>}
        {returned && some(returned.lowered) && <p className="num text-[16px] font-bold text-ink">{`${money(parseMoney(returned.lowered), cur)} came off the old bill's udhaar.`}</p>}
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
        {billPointsRows(bill).map((text) => (
          <p key={text} className="num text-[16px] font-bold text-ink">
            {text}
          </p>
        ))}
        {stays && (
          <p role="alert" className="rounded-xl border border-danger bg-danger-bg px-3 py-2 text-[14px] font-semibold text-ink">
            {"This device couldn't remove this bill from its storage. If it comes back after a reload, don't take payment for it again."}
          </p>
        )}
        {returned ? (
          <>
            <section aria-label="Return slip" className="space-y-1.5">
              <h3 className="text-[14px] font-bold text-ink-muted">{`Return slip ${returned.number}`}</h3>
              <div className="flex justify-center empty:hidden">
                <PrintBar note={returned} />
              </div>
            </section>
            <section aria-label="New bill" className="space-y-1.5">
              <h3 className="text-[14px] font-bold text-ink-muted">{`New bill ${bill.number}`}</h3>
              <div className="flex justify-center empty:hidden">
                <PrintBar bill={bill} />
              </div>
            </section>
          </>
        ) : (
          <div className="flex justify-center empty:hidden">
            <PrintBar bill={bill} />
          </div>
        )}
        {held && <p className="text-[14px] font-semibold text-ink">The bill you were making is under Held.</p>}
        <button type="button" data-modal-initial onClick={onClose} className={`${primaryButton} w-full`}>
          New bill
        </button>
      </div>
    </Modal>
  );
}
