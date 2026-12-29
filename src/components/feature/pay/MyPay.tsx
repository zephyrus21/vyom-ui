"use client";

// "My attendance and pay": one's own month and what one holds, read only. "What I have" where the shop hides pay.
import { useEffect, useState, type ReactNode } from "react";
import type { z } from "zod";
import { MonthStepper } from "@/components/feature/attendance/MonthStepper.tsx";
import { HereLoading } from "@/components/feature/cashbook/MoneyDialog.tsx";
import { Calendar } from "@/components/feature/people/PersonAttendance.tsx";
import { labelClass } from "@/components/feature/settings/Field.tsx";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { Modal } from "@/components/ui/Modal.tsx";
import { Page, Sheet } from "@/components/ui/Page.tsx";
import { CONDITION_TEXT } from "@/components/feature/assets/words.ts";
import { RetryNotice } from "@/components/feature/stock/RetryNotice.tsx";
import { api, ApiError, messageOf } from "@/lib/api.ts";
import { WAY_TEXT } from "@/lib/expense-form.ts";
import { dayText, money } from "@/lib/receipt-text.ts";
import { assetNo } from "@/shared/asset-rules.ts";
import type { myAssetsResponse } from "@/shared/asset-schemas.ts";
import type { ExpenseWay } from "@/shared/expense-schemas.ts";
import type { myPayResponse } from "@/shared/staff-schemas.ts";
import { todayIn } from "@/shared/stock-rules.ts";
import { PayslipPaper, PayslipPrint } from "./PayslipSlip.tsx";
import type { Slip } from "./slip-text.ts";
import { halfText, periodText, wrap } from "./words.tsx";

type Read = z.infer<typeof myPayResponse>;
const PAYMENT_TEXT = { pay: "Payment", advance: "Advance given", back: "Advance paid back" } as const;
const row = "flex w-full flex-wrap items-baseline justify-between gap-x-3 py-2";

function MyPayslip({ id, onClose }: { id: string; onClose: () => void }) {
  const [slip, setSlip] = useState<Slip | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let newest = true;
    api<Slip>("GET", `/me/payslips/${id}`).then(
      (found) => newest && (setSlip(found), setError(null)),
      (failed: unknown) => newest && setError(messageOf(failed)),
    );
    return () => {
      newest = false;
    };
  }, [id, attempt]);
  return (
    <Modal title={slip ? slip.number : "Payslip"} onClose={onClose}>
      {slip === null ? (
        <HereLoading error={error} onRetry={() => setAttempt((n) => n + 1)} />
      ) : (
        <div className="space-y-4">
          <div className="overflow-x-auto rounded-[18px] bg-white">
            <PayslipPaper slip={slip} paper={80} />
          </div>
          <PayslipPrint slip={slip} />
        </div>
      )}
    </Modal>
  );
}

// The assets one holds. Apart from the pay: a shop that hides pay from its staff still shows these.
// `alone`: the whole page, which says so when there is nothing and why when it may not be read.
function WhatIHave({ alone = false }: { alone?: boolean }) {
  const [held, setHeld] = useState<z.infer<typeof myAssetsResponse>["assets"] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let newest = true;
    api<z.infer<typeof myAssetsResponse>>("GET", "/me/assets").then(
      (answer) => newest && (setHeld(answer.assets), setError(null)),
      // Beside the pay, a refusal is for the Owner and a login that is no one on the staff: the pay says why.
      (failed: unknown) => newest && setError(!alone && failed instanceof ApiError && failed.status === 403 ? null : messageOf(failed)),
    );
    return () => {
      newest = false;
    };
  }, [alone, attempt]);
  const retry = () => (setError(null), setAttempt((n) => n + 1));
  if (alone && held === null) return <HereLoading error={error} onRetry={retry} />;
  if (error === null && !held?.length) return alone ? <p className="text-[14px] text-ink-muted">Nothing is with you at the moment.</p> : null;
  return (
    <section aria-label="What I have" className={`text-[14px] ${alone ? "" : "border-t border-line pt-3"}`}>
      {!alone && <h2 className={labelClass}>What I have</h2>}
      {error !== null && <RetryNotice message={error} onRetry={retry} />}
      <ul className="divide-y divide-line-soft">
        {held?.map((a) => (
          <li key={a.no} className="py-2">
            <span className={`block font-medium text-ink ${wrap}`}>{`${assetNo(a.no)} ${a.name}`}</span>
            <span className="block text-ink-muted">{[a.since && `Since ${dayText(a.since)}`, a.condition && CONDITION_TEXT[a.condition]].filter(Boolean).join(" · ")}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function MyPay() {
  const { me } = useSession();
  if (!me.linked || me.ownPay) return <PayPage />;
  return (
    <Page title="What I have">
      <Sheet>
        <div className="max-w-3xl">
          <WhatIHave alone />
        </div>
      </Sheet>
    </Page>
  );
}

function PayPage() {
  const { me } = useSession();
  const { currency, timezone } = me.shop;
  const today = todayIn(timezone);
  const [month, setMonth] = useState(today.slice(0, 7));
  const [read, setRead] = useState<(Read & { month: string }) | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => {
    let newest = true;
    api<Read>("GET", `/me/pay?month=${month}`).then(
      (answer) => newest && (setRead({ ...answer, month }), setError(null)),
      // Nothing old stays beside a refusal: the shop may have switched this off.
      (failed: unknown) => newest && (setRead(null), setError(messageOf(failed))),
    );
    return () => {
      newest = false;
    };
  }, [month, attempt]);

  const m = (amount: string) => money(amount, currency);
  const p = read?.month === month ? read : null;
  // The month they started. From the answer before, while the next one is on its way.
  const first = read?.stretches[0]?.from.slice(0, 7);
  const figure = (label: string, amount: string) => (
    <div className="min-w-0 flex-1 basis-36">
      <p className="text-[13px] font-medium text-ink-muted">{label}</p>
      <p className={`num text-[26px] leading-tight font-bold text-ink ${wrap}`}>{m(amount)}</p>
    </div>
  );
  const section = (title: string, children: ReactNode) => (
    <section aria-label={title} className="border-t border-line pt-3 text-[14px]">
      <h2 className={labelClass}>{title}</h2>
      {children}
    </section>
  );
  const count = (mark: string) => Object.values(p?.marks ?? {}).filter((x) => x === mark).length;

  return (
    <Page title="My attendance and pay">
      <Sheet>
        <div className="max-w-3xl space-y-4">
          {p && (
            <>
              <div className="flex flex-wrap gap-x-5 gap-y-2">
                {figure("Still to be paid to you", p.due)}
                {figure("Advance to pay back", p.advance)}
                {p.earnedSoFar !== undefined && figure("Earned, not confirmed yet", p.earnedSoFar)}
              </div>
            </>
          )}
          <MonthStepper month={month} first={first} last={today.slice(0, 7)} onPick={(next) => (setError(null), setMonth(next))} />
          {p === null ? (
            <HereLoading error={error} onRetry={() => (setError(null), setAttempt((n) => n + 1))} />
          ) : (
            <>
              {section(
                "Attendance",
                <>
                  <p className="num text-ink">{`Present ${count("present")} · Half days ${count("half")} · Days off ${count("off")} · Holidays ${count("holiday")}`}</p>
                  {p.daysOff && (
                    <p className="num text-ink-muted">{`Paid days off: ${halfText(p.daysOff.used)} used of ${halfText(p.daysOff.paid)}, ${halfText(String(Math.max(0, Number(p.daysOff.paid) - Number(p.daysOff.used))))} left`}</p>
                  )}
                  <Calendar month={month} today={today} marks={new Map(Object.entries(p.marks).map(([day, mark]) => [day, { mark }]))} stretches={p.stretches} />
                </>,
              )}
              {section(
                "Payslips",
                p.payslips.length === 0 ? (
                  <p className="text-ink-muted">No payslips in this month.</p>
                ) : (
                  <ul className="divide-y divide-line-soft">
                    {p.payslips.map((s) => (
                      <li key={s.id}>
                        <button type="button" aria-haspopup="dialog" onClick={(e) => (e.currentTarget.focus(), setOpen(s.id))} className={`${row} min-h-11 text-left hover:bg-ink/5`}>
                          <span className={`min-w-0 font-medium text-ink underline ${wrap}`}>{s.number}</span>
                          <span className={`num ml-auto font-bold whitespace-nowrap text-ink ${s.undone ? "line-through" : ""}`}>{m(s.toPay)}</span>
                          <span className="w-full text-ink-muted">
                            {[s.from && s.to ? periodText(s.from, s.to) : "Corrections", Number(s.takenBack) > 0 ? `${m(s.takenBack)} advance taken back` : "", s.undone ? "Undone" : ""].filter(Boolean).join(" · ")}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                ),
              )}
              {section(
                "Payments and advances",
                p.payments.length === 0 ? (
                  <p className="text-ink-muted">No payments in this month.</p>
                ) : (
                  <ul className="divide-y divide-line-soft">
                    {p.payments.map((x) => (
                      <li key={x.id} className={row}>
                        <span className="min-w-0 font-medium text-ink">{PAYMENT_TEXT[x.kind]}</span>
                        <span className={`num ml-auto font-bold whitespace-nowrap text-ink ${x.undone ? "line-through" : ""}`}>{m(x.amount)}</span>
                        <span className={`w-full text-ink-muted ${wrap}`}>
                          {[dayText(x.paidOn), x.number, ...x.ways.map((w) => WAY_TEXT[w as ExpenseWay] ?? w), x.kind === "pay" && Number(x.toAdvance) > 0 ? `${m(x.toAdvance)} of it as advance` : "", x.undone ? "Undone" : ""]
                            .filter(Boolean)
                            .join(" · ")}
                        </span>
                      </li>
                    ))}
                  </ul>
                ),
              )}
            </>
          )}
          <WhatIHave />
        </div>
      </Sheet>
      {open !== null && <MyPayslip id={open} onClose={() => setOpen(null)} />}
    </Page>
  );
}
