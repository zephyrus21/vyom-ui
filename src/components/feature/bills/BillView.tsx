"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import type { z } from "zod";
import { ReturnDialog } from "@/components/feature/returns/ReturnDialog.tsx";
import { ReturnView } from "@/components/feature/returns/ReturnView.tsx";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { secondaryButton } from "@/components/feature/settings/Field.tsx";
import { RetryNotice } from "@/components/feature/stock/RetryNotice.tsx";
import { Modal } from "@/components/ui/Modal.tsx";
import { api, messageOf } from "@/lib/api.ts";
import { useBranch } from "@/lib/branch-store.ts";
import { startExchange } from "@/lib/held-bills.ts";
import { NO_CASH, dayOf, dayText, keptText, money, timeText } from "@/lib/receipt-text.ts";
import type { BillDetail, CancelPreview } from "@/shared/billing-schemas.ts";
import { parseQty } from "@/shared/decimal.ts";
import { ERROR_MESSAGES } from "@/shared/errors.ts";
import { hasPermission } from "@/shared/permissions.ts";
import type { settingsResponse } from "@/shared/product-schemas.ts";
import type { ReturnDetail } from "@/shared/return-schemas.ts";
import { CancelDialog, type Cancelled } from "./CancelDialog.tsx";
import { PrintBar } from "./PrintBar.tsx";
import { Receipt } from "./Receipt.tsx";

const NO_EXCHANGE = {
  full: "20 bills are already held, so the bill you are making can't be held. Take one back or delete one on Billing first.",
  open: "An exchange is already open on Billing. Finish or leave it first.",
  pending: "What was last sent from Billing got no answer. Open Billing and settle it first.",
  failed: "The bill you are making couldn't be held on this device, so the exchange was not started.",
} as const;

const BY = { cash: "in cash", upi: "by UPI", card: "by card" } as const;
const note = "rounded-xl bg-ink/5 px-3.5 py-2.5 text-sm text-ink [overflow-wrap:anywhere]";

// What a cancel just did, and what is left to do by hand.
type Outcome = { result: Cancelled; preview: CancelPreview; choice: "give_back" | "keep" };

function DoneNotice({ result, preview, choice }: Outcome) {
  const currency = result.seller.currency;
  const c = result.cancelled;
  return (
    <div data-testid="cancel-done" data-modal-initial role="status" tabIndex={-1} className="space-y-1.5 rounded-xl border border-success bg-success-bg px-3.5 py-2.5 text-[14px] font-medium text-ink [overflow-wrap:anywhere]">
      <p className="text-[15px] font-semibold">Bill cancelled.</p>
      {c?.noCash ? <p>{NO_CASH}</p> : c?.returnedMethod && /[1-9]/.test(c.returnedAmount) && <p>{`Give the customer ${money(c.returnedAmount, currency)} ${BY[c.returnedMethod]}.`}</p>}
      {/* Kept: all of it by choice, otherwise what an exchange had to keep. */}
      {/[1-9]/.test(choice === "keep" ? preview.giveBack : preview.mustKeep) && <p>{`${money(choice === "keep" ? preview.giveBack : preview.mustKeep, currency)} is kept as credit on the customer's account.`}</p>}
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

// What a return just did: what to hand over, after its slip was looked at.
function ReturnedNotice({ made, currency }: { made: ReturnDetail; currency: string }) {
  return (
    <div data-modal-initial role="status" tabIndex={-1} className="space-y-1.5 rounded-xl border border-success bg-success-bg px-3.5 py-2.5 text-[14px] font-medium text-ink [overflow-wrap:anywhere]">
      <p className="text-[15px] font-semibold">{`Return ${made.number} saved.`}</p>
      {made.givenMethod && /[1-9]/.test(made.given) && <p>{`Give the customer ${money(made.given, currency)} ${BY[made.givenMethod]}.`}</p>}
      {/[1-9]/.test(made.kept) && <p>{keptText(made)}</p>}
      {/[1-9]/.test(made.lowered) && <p>{`${money(made.lowered, currency)} came off udhaar.`}</p>}
    </div>
  );
}

// One bill: its slip, printing, returns, and cancelling it from the active branch. In a window the cancel and return
// dialogs take this dialog's place, so there is never one dialog over another. Beside a list the bill stays and they
// open over the page.
export function BillView({
  billId: opened,
  place = "window",
  onClose,
  onChanged,
  onExchange,
  onOpenBill,
}: {
  billId: string;
  // "beside" from the Bills page: the bill lies beside its list on a wide screen.
  place?: "window" | "beside";
  onClose: () => void;
  onChanged?: (bill: BillDetail) => void;
  // An exchange was put on the Billing screen.
  onExchange?: () => void;
  // The list beside takes over another bill reached from a slip, so that its mark follows.
  onOpenBill?: (billId: string) => void;
}) {
  const { me } = useSession();
  const router = useRouter();
  const activeBranchId = useBranch((state) => state.activeBranchId);
  const [bill, setBill] = useState<BillDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  // Another bill than the one opened, reached from a return's slip.
  const [billId, setBillId] = useState(opened);
  const [cancelling, setCancelling] = useState(false);
  const [returning, setReturning] = useState(false);
  const [slip, setSlip] = useState<string | null>(null);
  const [made, setMade] = useState<ReturnDetail | null>(null);
  // The button that opened the dialog just closed: the focus goes back to it.
  const [from, setFrom] = useState<string | null>(null);
  // Whether the shop takes anything back; null until it is known.
  const [takes, setTakes] = useState<boolean | null>(null);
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
        if (tell.current && (read.cancelled || read.returns.length > 0)) onChanged?.(read);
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

  // Beside a list the bill stays while another dialog is over it: what that one did takes the focus here.
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (place === "beside" && (done || said || made || from)) root.current?.querySelector<HTMLElement>("[data-modal-initial]")?.focus();
    // Not on `from` alone: it is set as a dialog opens, which keeps the focus.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [place, done, said, made, slip]);

  // The bill on screen may be out of date: read it again, keeping it in view meanwhile.
  const readAgain = () => {
    tell.current = true;
    setError(null);
    setAttempt((n) => n + 1);
  };

  const left = bill !== null && bill.lines.some((l) => parseQty(l.qty) > parseQty(l.returned));
  const returnable = bill !== null && !bill.cancelled && left && hasPermission(me.user, "bill.return");
  useEffect(() => {
    if (!returnable) return;
    let newest = true;
    api<z.infer<typeof settingsResponse>>("GET", "/shop/settings").then(
      (s) => newest && setTakes(s.returnMoney || s.returnExchange || s.returnCredit),
      // Not known: the form itself says what the shop takes back.
      () => newest && setTakes(true),
    );
    return () => {
      newest = false;
    };
  }, [returnable]);

  const history = hasPermission(me.user, "bill.history");
  const openBill = (id: string) => {
    setSlip(null);
    if (id === billId) return;
    if (onOpenBill) return onOpenBill(id);
    setBill(null);
    setMade(null);
    setDone(null);
    setSaid(null);
    setFrom(null);
    setBillId(id);
  };

  if (slip !== null) {
    return (
      <ReturnView
        returnId={slip}
        place={place}
        onClose={() => setSlip(null)}
        onOpenBill={history ? openBill : undefined}
      />
    );
  }

  const over =
    returning && bill !== null ? (
      <ReturnDialog
        bill={bill}
        onExchange={(state, back, reason, outsideRules) => {
          const started = startExchange({ shopId: me.shop.id, branchId: bill.branchId }, { state, back, reason, outsideRules });
          if (started !== "ok") return NO_EXCHANGE[started];
          onExchange?.();
          onClose();
          router.push("/billing");
          return null;
        }}
        onClose={() => {
          setReturning(false);
          // A lost answer may have saved it, and a refusal means the bill is not as shown.
          readAgain();
        }}
        onDone={(saved) => {
          setReturning(false);
          setMade(saved);
          setFrom(null);
          setSlip(saved.id);
          readAgain();
        }}
      />
    ) : cancelling && bill !== null ? (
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
        onAlready={(why) => {
          setCancelling(false);
          // The bill below already says who cancelled it and why.
          setSaid(why ?? "This bill is already cancelled.");
          readAgain();
        }}
      />
    ) : null;
  if (over !== null && place === "window") return over;

  const branch = me.branches.find((b) => b.id === bill?.branchId);
  const canCancel = bill !== null && !bill.cancelled && hasPermission(me.user, "bill.cancel");
  const mayCancel = canCancel && bill.returns.length === 0;
  const mayReturn = returnable && takes === true;
  const here = bill?.branchId === activeBranchId;
  const closed = branch !== undefined && !branch.isOpen && me.user.role !== "Owner";
  const c = bill?.cancelled;
  const either = (cancel: string, take: string) => [mayCancel && cancel, mayReturn && take].filter(Boolean).join(" or ");
  // Which button the focus starts on.
  const start = from ?? (done === null && said === null && made === null ? "cancel" : null);
  // With bill.history a return of any branch can be opened; without it one of the active branch.
  const slipButton = (id: string, number: string) =>
    history || (here && hasPermission(me.user, "bill.return")) ? (
      <button
        type="button"
        data-modal-initial={from === id ? true : undefined}
        onClick={() => {
          setFrom(id);
          setSlip(id);
        }}
        className="min-h-11 text-left font-medium text-primary-ink underline [overflow-wrap:anywhere]"
      >
        {number}
      </button>
    ) : (
      <span className="font-medium [overflow-wrap:anywhere]">{number}</span>
    );

  const panel = (
    <Modal title={bill ? `Bill ${bill.number}` : "Bill"} onClose={onClose} place={place}>
      <div ref={root} className="space-y-4">
        {said !== null && (
          <p data-modal-initial tabIndex={-1} role="alert" className={note}>
            {said}
          </p>
        )}
        {done !== null && <DoneNotice {...done} />}
        {made !== null && bill !== null && <ReturnedNotice made={made} currency={bill.seller.currency} />}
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
            {bill.exchangeOf && (
              <div className={`${note} flex flex-wrap items-center gap-x-2`}>
                <span>Exchange for return</span>
                {slipButton(bill.exchangeOf.returnId, bill.exchangeOf.number)}
              </div>
            )}
            {bill.returns.length > 0 && (
              <div className={note}>
                <h3 className="font-semibold">Returns</h3>
                <ul>
                  {bill.returns.map((r) => (
                    <li key={r.id} className="flex flex-wrap items-center justify-between gap-x-3">
                      {slipButton(r.id, r.number)}
                      <span className="font-normal">{`${dayText(r.date)} · ${money(r.value, bill.seller.currency)}`}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <div className="overflow-x-auto rounded-[18px] bg-white">
              <Receipt bill={bill} width={80} />
            </div>
            {canCancel && !mayCancel && said !== ERROR_MESSAGES.HAS_RETURN && <p className={note}>{ERROR_MESSAGES.HAS_RETURN}</p>}
            {/* Where a person could look for Return items, why it is not there. */}
            {!c && left && !hasPermission(me.user, "bill.return") && <p className={note}>{"You can't take returns. Ask someone who can."}</p>}
            {returnable && takes === false && <p className={note}>{"This shop doesn't take goods back."}</p>}
            {(mayCancel || mayReturn) && !here && <p className={note}>{`This bill is from ${branch?.name ?? bill.seller.branchName}. Switch to that branch to ${either("cancel it", "take a return")}.`}</p>}
            {(mayCancel || mayReturn) && here && closed && <p className={note}>{`This branch is closed. Ask the owner to ${either("cancel the bill", "take the return")}, or to open the branch.`}</p>}
            <PrintBar bill={bill} duplicate foot={place === "beside"}>
              <div className="flex flex-wrap gap-2 empty:hidden">
                {mayReturn && here && !closed && (
                  <button
                    type="button"
                    data-modal-initial={start === "return" ? true : undefined}
                    onClick={() => {
                      setSaid(null);
                      setMade(null);
                      setFrom("return");
                      setReturning(true);
                    }}
                    className={`${secondaryButton} min-w-0 flex-1`}
                  >
                    Return items
                  </button>
                )}
                {mayCancel && here && !closed && (
                  <button
                    type="button"
                    data-modal-initial={start === "cancel" ? true : undefined}
                    onClick={() => {
                      setSaid(null);
                      setMade(null);
                      setFrom("cancel");
                      setCancelling(true);
                    }}
                    className={`${secondaryButton} min-w-0 flex-1 !text-danger`}
                  >
                    Cancel bill
                  </button>
                )}
              </div>
            </PrintBar>
          </>
        )}
      </div>
    </Modal>
  );
  // Siblings, not one inside the other: the panel's look (data-beside) is not the dialog's.
  return place === "window" ? (
    panel
  ) : (
    <>
      {panel}
      {over}
    </>
  );
}
