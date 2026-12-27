"use client";

import { useEffect, useState } from "react";
import type { z } from "zod";
import { HereLoading } from "@/components/feature/cashbook/MoneyDialog.tsx";
import { secondaryButton } from "@/components/feature/settings/Field.tsx";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { Modal } from "@/components/ui/Modal.tsx";
import { api, messageOf } from "@/lib/api.ts";
import { useBranch } from "@/lib/branch-store.ts";
import { WAY_TEXT } from "@/lib/expense-form.ts";
import { dayOf, dayText, money, timeText } from "@/lib/receipt-text.ts";
import { mayGiveAdvance, mayPay, type PersonDetail } from "@/lib/staff.ts";
import type { staffPaymentDetail } from "@/shared/staff-schemas.ts";
import { ReasonDialog } from "./ReasonDialog.tsx";
import { wrap } from "./words.tsx";

type Payment = z.infer<typeof staffPaymentDetail>;
const TEXT = { pay: ["Payment", "Undo payment"], advance: ["Advance given", "Undo advance"], back: ["Advance paid back", "Undo repayment"] } as const;

// One payment, advance or repayment, and undoing it.
export function PaymentView({ id, person, onClose, onChanged }: { id: string; person: PersonDetail; onClose: () => void; onChanged: () => void }) {
  const { me } = useSession();
  const { currency, timezone } = me.shop;
  const branch = useBranch((s) => s.activeBranchId);
  const [payment, setPayment] = useState<Payment | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [stamp, setStamp] = useState(0);
  const [undoing, setUndoing] = useState(false);

  useEffect(() => {
    let newest = true;
    api<Payment>("GET", `/pay/payments/${id}`).then(
      (read) => newest && (setPayment(read), setError(null)),
      (failed: unknown) => newest && setError(messageOf(failed)),
    );
    return () => {
      newest = false;
    };
  }, [id, stamp]);

  const changed = () => {
    setStamp((n) => n + 1);
    onChanged();
  };
  const p = payment;
  // One of an archived branch is undone from any other. Only the Owner has every open branch, so only for them does
  // a branch that is not theirs mean an archived one.
  const gone = p !== null && me.user.role === "Owner" && !me.branches.some((b) => b.id === p.branchId);
  const may =
    p !== null &&
    p.undone === null &&
    (p.kind === "pay" ? mayPay(me.user, person) && (Number(p.toAdvance) === 0 || mayGiveAdvance(me.user, person)) : mayGiveAdvance(me.user, person));
  const line = (label: string, value: string) => (
    <div className="flex flex-wrap justify-between gap-x-3">
      <dt className={`min-w-0 text-ink-muted ${wrap}`}>{label}</dt>
      <dd className={`ml-auto min-w-0 text-right font-semibold text-ink ${wrap}`}>{value}</dd>
    </div>
  );

  return (
    <>
      <Modal title={p ? p.number : "Payment"} onClose={onClose}>
        <div className="space-y-4">
          {p === null ? (
            <HereLoading error={error} onRetry={() => setStamp((n) => n + 1)} />
          ) : (
            <>
              <p className={`num text-[40px] leading-none font-bold text-ink ${wrap} ${p.undone ? "line-through" : ""}`}>{money(p.amount, currency)}</p>
              {p.undone && <p className={`text-[14px] font-semibold text-ink ${wrap}`}>{`Undone by ${p.undone.by}, ${dayOf(p.undone.at, timezone)}: ${p.undone.reason}`}</p>}
              <dl className="space-y-1.5 border-t border-line pt-3 text-[15px]">
                {line(TEXT[p.kind][0], p.personName)}
                {line("Day", dayText(p.paidOn))}
                {line("Branch", p.branchName)}
                {p.parts.map((part, i) => (
                  <div key={i}>{line(part.accountName ? `${WAY_TEXT[part.way]} · ${part.accountName}` : WAY_TEXT[part.way], money(part.amount, currency))}</div>
                ))}
                {Number(p.toAdvance) > 0 && line("Of it as advance", money(p.toAdvance, currency))}
                {p.note !== "" && line("Note", p.note)}
                {line("Recorded by", `${p.actorName}, ${dayOf(p.at, timezone)} ${timeText(p.at, timezone)}`)}
              </dl>
              {may && (p.branchId === branch || gone) && (
                <button type="button" aria-haspopup="dialog" onClick={(e) => (e.currentTarget.focus(), setUndoing(true))} className={`${secondaryButton} w-full`}>
                  {TEXT[p.kind][1]}
                </button>
              )}
              {may && p.branchId !== branch && !gone && <p className={`text-[14px] text-ink ${wrap}`}>{`This is from ${p.branchName}. Switch to that branch to undo it.`}</p>}
            </>
          )}
        </div>
      </Modal>
      {undoing && p !== null && (
        <ReasonDialog
          title={`Undo ${p.number}`}
          path={`/pay/payments/${p.id}/undo`}
          submit={TEXT[p.kind][1]}
          check="the person's payments"
          // Money that was paid back leaves again; the others come back.
          cash={p.kind === "back" ? { legend: "Was the cash handed over now?", toward: "from" } : { legend: "Has the cash come back now?", toward: "to" }}
          onClose={() => setUndoing(false)}
          onDone={changed}
          onStale={changed}
        >
          <p className={`text-[15px] font-semibold text-ink ${wrap}`}>{`${money(p.amount, currency)} · ${p.personName}`}</p>
        </ReasonDialog>
      )}
    </>
  );
}
