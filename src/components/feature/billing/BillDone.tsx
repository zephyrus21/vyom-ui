"use client";

import { useState } from "react";
import { Check } from "lucide-react";
import { PrintBar } from "@/components/feature/bills/PrintBar.tsx";
import { primaryButton } from "@/components/feature/settings/Field.tsx";
import { Modal } from "@/components/ui/Modal.tsx";
import { money, tooSoon } from "@/lib/payment.ts";
import { billPointsRows, keptText } from "@/lib/receipt-text.ts";
import type { BillDetail } from "@/shared/billing-schemas.ts";
import type { ReturnDetail } from "@/shared/return-schemas.ts";
import { parseMoney } from "@/shared/decimal.ts";

const BY = { cash: "in cash", upi: "by UPI", card: "by card" } as const;
const some = (amount: string) => /[1-9]/.test(amount);
// The names the way is paid by, as the bill's own buttons say them.
const PAID: Record<string, string> = { cash: "cash", upi: "UPI", card: "card" };
const strip = "num rounded-[26px] bg-ink px-4 py-4 text-panel";

// The saved bill: what to hand back, what went on udhaar, printing, and the way to the next bill. After an exchange
// also its return, whose slip is the customer's second paper.
export function BillDone({ bill, returned, held, stays, onClose }: { bill: BillDetail; returned?: ReturnDetail; held?: boolean; stays?: boolean; onClose: () => void }) {
  const cur = bill.seller.currency;
  const change = bill.change === null ? 0n : parseMoney(bill.change);
  const udhaar = parseMoney(bill.udhaar);
  const balance = bill.balanceAfter;
  // One way, in full: said under the total, so that a wrong tap is seen. A split or udhaar says its own.
  const only = bill.payments.length === 1 ? bill.payments[0]! : null;
  const paidBy = only !== null && parseMoney(only.amount) === parseMoney(bill.total) ? (PAID[only.method] ?? null) : null;
  const [openedAt] = useState(() => Date.now());
  return (
    <Modal title={returned ? "Exchange saved" : "Bill saved"} onClose={onClose} place="bill">
      <div className="flex min-h-[calc(100%-3.75rem)] flex-col gap-4 text-center [overflow-wrap:anywhere]">
        <span aria-hidden className="mx-auto mt-auto flex h-[84px] w-[84px] shrink-0 items-center justify-center rounded-full bg-primary text-on-primary ring-1 ring-inset ring-ink/10 transition-[scale] duration-200 starting:scale-75 motion-reduce:transition-none">
          <Check size={40} strokeWidth={2.4} />
        </span>
        {returned?.givenMethod && some(returned.given) && <p className={`${strip} text-2xl font-bold`}>{`Give the customer ${money(parseMoney(returned.given), cur)} ${BY[returned.givenMethod]}.`}</p>}
        {change > 0n && (
          <p className={strip}>
            <span className="block text-base font-medium">Give back</span> <span className="block text-[48px] font-bold leading-tight">{money(change, cur)}</span>
          </p>
        )}
        {stays && (
          <p role="alert" className="rounded-xl border border-danger bg-danger-bg px-3 py-2 text-[14px] font-medium text-ink">
            {"This device couldn't remove this bill from its storage. If it comes back after a reload, don't take payment for it again."}
          </p>
        )}
        <p className="num text-[15px] font-medium text-ink-muted">{bill.number}</p>
        <p className="num text-2xl font-bold text-ink">{`Total ${money(parseMoney(bill.total), cur)}`}</p>
        {paidBy !== null && !returned && <p className="text-[16px] font-medium text-ink">{`Paid by ${paidBy}`}</p>}
        {returned && some(returned.kept) && <p className="num text-[16px] font-medium text-ink">{keptText(returned)}</p>}
        {returned && some(returned.lowered) && <p className="num text-[16px] font-medium text-ink">{`${money(parseMoney(returned.lowered), cur)} came off the old bill's udhaar.`}</p>}
        {udhaar > 0n && (
          <p className="num rounded-[18px] bg-warn-bg px-3 py-2 text-[16px] font-medium text-warn">
            {`Put on udhaar: ${money(udhaar, cur)}`}
            {balance !== null && !balance.startsWith("-") && <span className="block text-[14px]">{`Owes ${money(parseMoney(balance), cur)} now`}</span>}
          </p>
        )}
        {billPointsRows(bill).map((text) => (
          <p key={text} className="num text-[16px] font-medium text-ink">
            {text}
          </p>
        ))}
        {returned ? (
          <>
            <section aria-label="Return slip" className="space-y-1.5">
              <h3 className="text-[15px] font-semibold text-ink">{`Return slip ${returned.number}`}</h3>
              <div className="flex justify-center empty:hidden">
                <PrintBar note={returned} />
              </div>
            </section>
            <section aria-label="New bill" className="space-y-1.5">
              <h3 className="text-[15px] font-semibold text-ink">{`New bill ${bill.number}`}</h3>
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
        {held && <p className="text-[14px] font-medium text-ink">The bill you were making is under Held.</p>}
        {/* At the foot and in view, so that taking the focus does not scroll what is to be handed back away. */}
        <div className="sticky -bottom-5 -mx-5 -mb-5 mt-auto bg-panel px-5 py-3 lg:bg-surface">
          <button type="button" data-modal-initial onClick={(event) => !tooSoon(event, openedAt) && onClose()} className={`${primaryButton} min-h-14 w-full text-[18.5px]`}>
            New bill
          </button>
        </div>
      </div>
    </Modal>
  );
}
