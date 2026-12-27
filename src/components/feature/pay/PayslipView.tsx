"use client";

import { useEffect, useState } from "react";
import type { z } from "zod";
import { HereLoading } from "@/components/feature/cashbook/MoneyDialog.tsx";
import { secondaryButton } from "@/components/feature/settings/Field.tsx";
import { RetryNotice } from "@/components/feature/stock/RetryNotice.tsx";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { Modal } from "@/components/ui/Modal.tsx";
import { api, messageOf } from "@/lib/api.ts";
import { dayOf, money } from "@/lib/receipt-text.ts";
import { mayPay, maySetPay, type PersonDetail } from "@/lib/staff.ts";
import { formatSignedMoney } from "@/shared/decimal.ts";
import { hasPermission } from "@/shared/permissions.ts";
import type { payslipResponse } from "@/shared/staff-schemas.ts";
import { paiseOf } from "@/components/feature/customers/PaymentForm.tsx";
import { PayslipPrint } from "./PayslipSlip.tsx";
import { ReasonDialog } from "./ReasonDialog.tsx";
import { StaffPayForm } from "./StaffPayForm.tsx";
import { beyondText, Line, periodText, plural, wrap } from "./words.tsx";

type Slip = z.infer<typeof payslipResponse>;
type Doing = { kind: "undo" } | { kind: "pay" } | { kind: "settled"; id: string };

// A payslip as it was confirmed, and what was done about it since.
export function PayslipView({ id, onClose, onChanged }: { id: string; onClose: () => void; onChanged: () => void }) {
  const { me } = useSession();
  const { currency, timezone } = me.shop;
  const [slip, setSlip] = useState<Slip | null>(null);
  // Whether this is one's own, and what is still to pay. Read only for someone who could act on it.
  const [person, setPerson] = useState<PersonDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [stamp, setStamp] = useState(0);
  const [doing, setDoing] = useState<Doing | null>(null);
  const acts = hasPermission(me.user, "salary.edit") || hasPermission(me.user, "salary.pay");

  useEffect(() => {
    let newest = true;
    const read = async () => {
      const found = await api<Slip>("GET", `/pay/payslips/${id}`);
      const theirs = acts ? await api<PersonDetail>("GET", `/people/${found.personId}`) : null;
      if (newest) {
        setSlip(found);
        setPerson(theirs);
        setError(null);
      }
    };
    read().catch((failed: unknown) => newest && setError(messageOf(failed)));
    return () => {
      newest = false;
    };
  }, [id, acts, stamp]);

  const changed = () => {
    setStamp((n) => n + 1);
    onChanged();
  };
  const m = (amount: string) => money(amount, currency);
  const s = slip;
  const sets = person !== null && maySetPay(me.user, person);
  const left = s ? paiseOf(s.toPay) - paiseOf(s.paid) : 0n;
  const ask = (button: HTMLElement, next: Doing) => {
    button.focus();
    setDoing(next);
  };
  const daily = s?.kind === "daily";
  const periodOf = s && s.from !== null && s.to !== null ? periodText(s.from, s.to) : "Corrections";

  return (
    <>
      <Modal title={s ? s.number : "Payslip"} onClose={onClose}>
        <div className="space-y-4 text-[15px] text-ink">
          {error !== null && s !== null && <RetryNotice message={error} onRetry={() => setStamp((n) => n + 1)} />}
          {s === null ? (
            <HereLoading error={error} onRetry={() => setStamp((n) => n + 1)} />
          ) : (
            <>
              <div className={wrap}>
                <p className="text-[17px] font-bold">{s.name}</p>
                <p>{`${periodOf} · ${s.branchName}`}</p>
                <p className="text-[13px] text-ink-muted">{`Confirmed by ${s.madeBy}, ${dayOf(s.madeAt, timezone)}`}</p>
              </div>
              {s.undone && <p className={`font-semibold ${wrap}`}>{`Undone by ${s.undone.by ?? "someone"}, ${dayOf(s.undone.at, timezone)}: ${s.undone.reason}`}</p>}
              {s.kind !== "correction" && (
                <div>
                  <p className="num">{`Present ${s.facts.present} · Half days ${s.facts.half} · Days off ${s.facts.off} · Holidays ${s.facts.holiday}`}</p>
                  {s.facts.unmarked > 0 && <p className="font-semibold">{`${plural(s.facts.unmarked, "day")} not marked: ${daily ? "not paid" : "paid"}`}</p>}
                </div>
              )}
              <div className="space-y-1 border-t border-line pt-3">
                {s.kind === "monthly" && (
                  <>
                    <Line label="Salary" value={m(s.facts.salary)} />
                    {paiseOf(s.facts.deduction) > 0n && <Line label={beyondText(s.facts.beyond, s.facts.paidOff)} value={m(`-${s.facts.deduction}`)} />}
                  </>
                )}
                {daily && <Line label="Pay for the days" value={m(s.facts.earned)} />}
                {s.lines.map((l, i) => {
                  const of = s.corrections.find((c) => c.payslipId === l.forPayslipId);
                  const label = l.kind === "correction" ? [`Correction for ${of ? periodText(of.from, of.to) : "an earlier payslip"}`, l.number, l.reason].filter(Boolean).join(" · ") : l.reason;
                  return <Line key={i} label={label} value={m(l.amount)} />;
                })}
                {paiseOf(s.rounding) !== 0n && <Line label="Rounding" value={m(s.rounding)} />}
                {paiseOf(s.takenBack) > 0n && (
                  <>
                    <Line label="Total" value={m(s.total)} />
                    <Line label="Advance taken back" value={m(`-${s.takenBack}`)} />
                  </>
                )}
                {(paiseOf(s.takenBack) > 0n || paiseOf(s.advanceLeft) > 0n) && <Line label="Advance left after it" value={m(s.advanceLeft)} />}
                <Line strong label="To pay" value={m(s.toPay)} />
                {!s.undone && (
                  <>
                    <Line label="Paid so far" value={m(s.paid)} />
                    {left > 0n && <Line label="Still to pay" value={m(formatSignedMoney(left))} />}
                  </>
                )}
              </div>
              {s.later.length > 0 && (
                <section aria-label="Corrected later" className="space-y-1 border-t border-line pt-3">
                  <h3 className="text-sm font-medium text-ink-muted">Corrected later</h3>
                  {s.later.map((l) => (
                    <Line key={l.payslipId} label={`On payslip ${l.number}`} value={m(l.amount)} />
                  ))}
                </section>
              )}
              {s.settled.length > 0 && (
                <section aria-label="Differences ended" className="space-y-2 border-t border-line pt-3">
                  <h3 className="text-sm font-medium text-ink-muted">Differences ended</h3>
                  {s.settled.map((x) => (
                    <div key={x.id}>
                      <Line label={x.kind === "advance" ? "Turned into an advance" : "Let go"} value={m(x.amount)} />
                      <p className={`text-[13px] text-ink-muted ${wrap}`}>{[x.by, dayOf(x.at, timezone), x.reason, x.undone ? "Undone" : ""].filter(Boolean).join(" · ")}</p>
                      {sets && !x.undone && (
                        <button type="button" aria-haspopup="dialog" onClick={(e) => ask(e.currentTarget, { kind: "settled", id: x.id })} className="min-h-11 font-medium underline">
                          Undo
                        </button>
                      )}
                    </div>
                  ))}
                </section>
              )}
              <PayslipPrint slip={s} phone={person?.phone ?? ""} />
              <div className="flex flex-wrap gap-2.5">
                {!s.undone && left > 0n && person !== null && mayPay(me.user, person) && Number(person.due ?? 0) > 0 && (
                  <button type="button" aria-haspopup="dialog" onClick={(e) => ask(e.currentTarget, { kind: "pay" })} className={`${secondaryButton} grow`}>
                    Pay
                  </button>
                )}
                {!s.undone && sets && (
                  <button type="button" aria-haspopup="dialog" onClick={(e) => ask(e.currentTarget, { kind: "undo" })} className={`${secondaryButton} grow`}>
                    Undo payslip
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      </Modal>
      {s !== null && doing?.kind === "pay" && person !== null && <StaffPayForm person={person} kind="pay" onClose={() => setDoing(null)} onDone={changed} />}
      {s !== null && doing?.kind === "undo" && (
        <ReasonDialog title={`Undo ${s.number}`} path={`/pay/payslips/${s.id}/undo`} submit="Undo payslip" check="the payslip" onClose={() => setDoing(null)} onDone={changed} onStale={changed}>
          <p className={`text-[14px] text-ink ${wrap}`}>{`${m(s.toPay)} · ${s.name}. The advance taken back on it is open again.`}</p>
        </ReasonDialog>
      )}
      {s !== null && doing?.kind === "settled" && (
        <ReasonDialog title="Undo" path={`/pay/settled/${doing.id}/undo`} submit="Undo" check="the payslip" onClose={() => setDoing(null)} onDone={changed} onStale={changed} />
      )}
    </>
  );
}
