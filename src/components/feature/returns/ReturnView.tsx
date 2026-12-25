"use client";

import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { PrintBar } from "@/components/feature/bills/PrintBar.tsx";
import { secondaryButton } from "@/components/feature/settings/Field.tsx";
import { RetryNotice } from "@/components/feature/stock/RetryNotice.tsx";
import { Modal } from "@/components/ui/Modal.tsx";
import { api, messageOf } from "@/lib/api.ts";
import { keeperOf, returnTitle } from "@/lib/receipt-text.ts";
import type { ReturnDetail } from "@/shared/return-schemas.ts";
import { ReturnSlip } from "./ReturnSlip.tsx";

const note = "rounded-xl bg-ink/5 px-3.5 py-2.5 text-sm text-ink [overflow-wrap:anywhere]";

// What staff need to know and the customer's paper does not say.
function staffNotes(r: ReturnDetail): string[] {
  return [
    ...(r.lateForGst ? ["This invoice is too old for its tax to be lowered in the GST return. Check with your accountant."] : []),
    ...(r.outsideRules ? ["Taken outside the return rules."] : []),
    ...(r.keptBy ? [`The credit is on the account of ${keeperOf(r)}.`] : []),
    ...(r.reason ? [`Reason: ${r.reason}`] : []),
    ...r.lines.flatMap((l) => (l.stockProblem ? [`${l.name}: nothing went back into stock. ${l.stockProblem}`] : l.sellable ? [] : [`${l.name}: can't be sold again.`])),
  ];
}

// One return: its slip and printing.
export function ReturnView({
  returnId,
  onClose,
  onOpenBill,
  place = "window",
}: {
  returnId: string;
  onClose: () => void;
  onOpenBill?: (billId: string) => void;
  // "beside" from the Bills page: the slip lies beside its list on a wide screen.
  place?: "window" | "beside";
}) {
  const [read, setRead] = useState<ReturnDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let newest = true;
    api<ReturnDetail>("GET", `/returns/${returnId}`).then(
      (found) => {
        if (!newest) return;
        setRead(found);
        setError(null);
      },
      (failure: unknown) => newest && setError(messageOf(failure)),
    );
    return () => {
      newest = false;
    };
  }, [returnId, attempt]);

  const retry = () => {
    setError(null);
    setAttempt((n) => n + 1);
  };
  const notes = read ? staffNotes(read) : [];
  const bills = read ? [{ id: read.billId, number: read.billNumber }, ...(read.exchangeBill ? [read.exchangeBill] : [])] : [];

  return (
    <Modal title={read ? `${returnTitle(read.kind)} ${read.number}` : "Return"} onClose={onClose} place={place}>
      <div className="space-y-4">
        {error !== null && <RetryNotice message={error} onRetry={retry} />}
        {read === null && error === null && (
          <p className="flex items-center gap-2 text-[14px] text-ink-muted">
            <Loader2 size={16} className="animate-spin" aria-hidden /> Loading…
          </p>
        )}
        {read !== null && (
          <>
            {notes.length > 0 && (
              <div className={`${note} space-y-1`}>
                {notes.map((text, i) => (
                  <p key={i} className="whitespace-pre-wrap">
                    {text}
                  </p>
                ))}
              </div>
            )}
            <div className="overflow-x-auto rounded-[18px] bg-white">
              <ReturnSlip note={read} paper={80} />
            </div>
            <PrintBar note={read} foot={place === "beside"}>
              {onOpenBill && (
                <div className="flex flex-wrap gap-2">
                  {bills.map((bill) => (
                    <button key={bill.id} type="button" onClick={() => onOpenBill(bill.id)} className={`${secondaryButton} min-w-0 flex-1 [overflow-wrap:anywhere]`}>
                      {`Open bill ${bill.number}`}
                    </button>
                  ))}
                </div>
              )}
            </PrintBar>
          </>
        )}
      </div>
    </Modal>
  );
}
