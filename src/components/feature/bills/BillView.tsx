"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { secondaryButton } from "@/components/feature/settings/Field.tsx";
import { RetryNotice } from "@/components/feature/stock/RetryNotice.tsx";
import { Modal } from "@/components/ui/Modal.tsx";
import { api, messageOf } from "@/lib/api.ts";
import { useBranch } from "@/lib/branch-store.ts";
import { dayOf, money, timeText } from "@/lib/receipt-text.ts";
import type { BillDetail, CancelPreview } from "@/shared/billing-schemas.ts";
import { hasPermission } from "@/shared/permissions.ts";
import { CancelDialog, type Cancelled } from "./CancelDialog.tsx";
import { PrintBar } from "./PrintBar.tsx";
import { Receipt } from "./Receipt.tsx";

const BY = { cash: "in cash", upi: "by UPI", card: "by card" } as const;
const note = "rounded-xl border border-line bg-surface px-3.5 py-2.5 text-[14px] font-semibold text-ink [overflow-wrap:anywhere]";

// What a cancel just did, and what is left to do by hand.
type Outcome = { result: Cancelled; preview: CancelPreview; choice: "give_back" | "keep" };

function DoneNotice({ result, preview, choice }: Outcome) {
  const currency = result.seller.currency;
  const c = result.cancelled;
  return (
    <div data-testid="cancel-done" data-modal-initial role="status" tabIndex={-1} className="space-y-1.5 rounded-xl border border-success bg-success-bg px-3.5 py-2.5 text-[14px] font-semibold text-ink [overflow-wrap:anywhere]">
      <p className="text-[15px] font-extrabold">Bill cancelled.</p>
      {c?.returnedMethod && /[1-9]/.test(c.returnedAmount) && <p>{`Give the customer ${money(c.returnedAmount, currency)} ${BY[c.returnedMethod]}.`}</p>}
      {choice === "keep" && /[1-9]/.test(preview.giveBack) && <p>{`${money(preview.giveBack, currency)} is kept as credit on the customer's account.`}</p>}
      {result.notReturned.length > 0 && (
        <>
          <p>Stock did not go back for these. Check their count and enter it by hand if needed:</p>
          <ul className="list-disc pl-5">
            {result.notReturned.map((k) => {
              const line = result.lines[k.line]!;
              return <li key={k.line}>{`${k.name}, ${line.qty} ${line.unitName}: ${k.problem}`}</li>;
            })}
          </ul>
        </>
      )}
    </div>
  );
}

// One bill: its slip, printing, and cancelling it from the active branch. The cancel dialog takes this dialog's place,
// so there is never one dialog over another.
export function BillView({ billId, onClose, onChanged }: { billId: string; onClose: () => void; onChanged?: (bill: BillDetail) => void }) {
  const { me } = useSession();
  const activeBranchId = useBranch((state) => state.activeBranchId);
  const [bill, setBill] = useState<BillDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [cancelling, setCancelling] = useState(false);
  const [done, setDone] = useState<Outcome | null>(null);
  const [said, setSaid] = useState<string | null>(null);
  // The bill is being read again because it may have been cancelled.
  const tell = useRef(false);

  useEffect(() => {
    let newest = true;
    api<BillDetail>("GET", `/bills/${billId}`).then(
      (read) => {
        if (!newest) return;
        setBill(read);
        setError(null);
        if (tell.current && read.cancelled) onChanged?.(read);
        tell.current = false;
      },
      (failure: unknown) => newest && setError(messageOf(failure)),
    );
    return () => {
      newest = false;
    };
    // onChanged may be made afresh on each render; only the bill or a new attempt asks again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [billId, attempt]);

  // The bill on screen may be out of date: read it again, keeping it in view meanwhile.
  const readAgain = () => {
    tell.current = true;
    setError(null);
    setAttempt((n) => n + 1);
  };

  if (cancelling && bill !== null) {
    return (
      <CancelDialog
        bill={bill}
        onClose={(maybeSaved) => {
          setCancelling(false);
          if (maybeSaved) readAgain();
        }}
        onDone={(result, preview, choice) => {
          setCancelling(false);
          setBill(result);
          setDone({ result, preview, choice });
          onChanged?.(result);
        }}
        onAlready={() => {
          setCancelling(false);
          // The bill below already says who cancelled it and why.
          setSaid("This bill is already cancelled.");
          readAgain();
        }}
      />
    );
  }

  const branch = me.branches.find((b) => b.id === bill?.branchId);
  const mayCancel = bill !== null && !bill.cancelled && hasPermission(me.user, "bill.cancel");
  const here = bill?.branchId === activeBranchId;
  const closed = branch !== undefined && !branch.isOpen && me.user.role !== "Owner";
  const c = bill?.cancelled;

  return (
    <Modal title={bill ? `Bill ${bill.number}` : "Bill"} onClose={onClose}>
      <div className="space-y-4">
        {said !== null && (
          <p data-modal-initial tabIndex={-1} role="alert" className={note}>
            {said}
          </p>
        )}
        {done !== null && <DoneNotice {...done} />}
        {error !== null && <RetryNotice message={error} onRetry={readAgain} />}
        {bill === null && error === null && (
          <p className="flex items-center gap-2 text-[14px] text-ink-muted">
            <Loader2 size={16} className="animate-spin" aria-hidden /> Loading…
          </p>
        )}
        {bill !== null && (
          <>
            {c && (
              <div className={note}>
                <p>{`Cancelled by ${c.byName} on ${dayOf(c.at, me.shop.timezone)}, ${timeText(c.at, me.shop.timezone)}`}</p>
                <p className="whitespace-pre-wrap font-normal">{`Reason: ${c.reason}`}</p>
              </div>
            )}
            <div className="overflow-x-auto rounded-xl border border-line bg-white">
              <Receipt bill={bill} width={80} />
            </div>
            <PrintBar bill={bill} duplicate />
            {mayCancel && !here && <p className={note}>{`This bill is from ${branch?.name ?? bill.seller.branchName}. Switch to that branch to cancel it.`}</p>}
            {mayCancel && here && closed && <p className={note}>This branch is closed. Ask the owner to cancel the bill, or to open the branch.</p>}
            {mayCancel && here && !closed && (
              <button
                type="button"
                data-modal-initial={done === null && said === null ? true : undefined}
                onClick={() => {
                  setSaid(null);
                  setCancelling(true);
                }}
                className={`${secondaryButton} w-full`}
              >
                Cancel bill
              </button>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}
