"use client";

import { useRef, useState, type ReactNode } from "react";
import { Loader2 } from "lucide-react";
import type { z } from "zod";
import { MonthStepper } from "@/components/feature/attendance/MonthStepper.tsx";
import { PersonView } from "@/components/feature/people/PersonView.tsx";
import { useFocusAfterDialog } from "@/components/feature/settings/focus.ts";
import { RetryNotice } from "@/components/feature/stock/RetryNotice.tsx";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { Page } from "@/components/ui/Page.tsx";
import { useGet } from "@/lib/cashbook.ts";
import { money } from "@/lib/receipt-text.ts";
import { hasPermission } from "@/shared/permissions.ts";
import type { payMonthResponse } from "@/shared/staff-schemas.ts";
import { todayIn } from "@/shared/stock-rules.ts";
import { PayslipForm } from "./PayslipForm.tsx";
import { PayslipView } from "./PayslipView.tsx";
import { monthText, plural, wrap } from "./words.tsx";

type Month = z.infer<typeof payMonthResponse>;
type Row = Month["people"][number];
type Doing = { kind: "form"; row: Row } | { kind: "slip"; id: string } | { kind: "person"; id: string };

const columns = "lg:grid lg:grid-cols-[minmax(0,2fr)_repeat(4,minmax(0,1fr))] lg:items-center lg:gap-x-4";
const FIGURES = [
  ["earned", "Earned"],
  ["takenBack", "Taken back"],
  ["paid", "Paid"],
  ["due", "Still to pay"],
] as const;

// A month of pay: the totals, and everyone with what needs a look.
export function PayMonth({ tabs }: { tabs?: ReactNode }) {
  const { me } = useSession();
  const { currency, timezone } = me.shop;
  const now = todayIn(timezone).slice(0, 7);
  const [month, setMonth] = useState(now);
  const [stamp, setStamp] = useState(0);
  const [doing, setDoing] = useState<Doing | null>(null);
  const mayView = hasPermission(me.user, "salary.view");
  const { data, error, reload } = useGet<Month>(mayView ? `/pay?month=${month}` : null, stamp);
  const topRef = useRef<HTMLDivElement>(null);
  useFocusAfterDialog(doing !== null, topRef);
  const m = (amount: string) => money(amount, currency);
  const close = () => setDoing(null);
  const changed = () => setStamp((n) => n + 1);
  const open = (button: HTMLElement, next: Doing) => {
    button.focus();
    setDoing(next);
  };

  // Whether what can be confirmed next belongs to the month shown, or to one before it.
  const waiting = (p: Row) => p.next !== null && (p.next.kind === "monthly" ? p.next.month <= month : p.next.from <= `${month}-31`);
  const looks = (p: Row) =>
    [
      p.left && "Left",
      p.left && Number(p.advance) > 0 && `Advance ${m(p.advance)} to get back`,
      p.unmarked > 0 && `${plural(p.unmarked, "day")} not marked`,
      p.differences > 0 && (Number(p.difference) !== 0 ? `Correction ${m(p.difference)}` : `Corrections that add up to ${m(p.difference)}`),
      waiting(p) && `${p.next!.kind === "monthly" && p.next!.month < month ? `${monthText(p.next!.month)} not` : "Not"} confirmed yet`,
    ].filter(Boolean);
  // The payslip to make, else the month's latest, else the person.
  const rowOpens = (p: Row): Doing => {
    if (hasPermission(me.user, "salary.edit") && (p.differences > 0 || waiting(p))) return { kind: "form", row: p };
    const last = p.payslips.at(-1);
    return last ? { kind: "slip", id: last.id } : { kind: "person", id: p.id };
  };

  let asked: ReactNode = null;
  if (doing?.kind === "form")
    asked = (
      <PayslipForm
        personId={doing.row.id}
        name={doing.row.name}
        // A lost answer may still have been saved.
        onClose={() => {
          close();
          changed();
        }}
        onSaved={(id) => {
          changed();
          setDoing({ kind: "slip", id });
        }}
      />
    );
  else if (doing?.kind === "slip") asked = <PayslipView id={doing.id} onClose={close} onChanged={changed} />;
  else if (doing?.kind === "person") asked = <PersonView id={doing.id} onClose={close} onChanged={changed} onDeleted={() => (close(), changed())} />;

  return (
    <Page title="Staff">
      <div ref={topRef} tabIndex={-1} className="min-w-0 space-y-4 outline-none">
        {tabs}
        <MonthStepper month={month} last={now} onPick={setMonth} />
        {error !== null && <RetryNotice message={`Pay could not be loaded. ${error}`} onRetry={reload} />}
        {mayView && data === null && error === null && (
          <p role="status" className="flex items-center gap-2 text-[14px] font-semibold text-ink-muted">
            <Loader2 size={16} className="animate-spin" aria-hidden /> Loading pay
          </p>
        )}
        {data !== null && (
          <>
            <dl aria-label="Totals" className="grid grid-cols-2 gap-3 rounded-[18px] bg-surface p-4 lg:grid-cols-4">
              {FIGURES.map(([key, label]) => (
                <div key={key} className="min-w-0">
                  <dt className="text-[13px] font-medium text-ink-muted">{label}</dt>
                  <dd className="num text-[19px] font-bold whitespace-nowrap text-ink">{m(data.totals[key])}</dd>
                </div>
              ))}
            </dl>
            <section aria-label="People">
              {data.people.length === 0 && <p className="text-[14px] text-ink-muted">No one has pay in this month.</p>}
              {data.people.length > 0 && (
                <div aria-hidden className={`hidden px-3 pb-1 text-[13px] font-medium text-ink-muted ${columns}`}>
                  <span>Name</span>
                  {FIGURES.map(([key, label]) => (
                    <span key={key} className="text-right">
                      {label}
                    </span>
                  ))}
                </div>
              )}
              <ul className="space-y-2.5 lg:space-y-0 lg:divide-y lg:divide-line-soft">
                {data.people.map((p) => {
                  const twin = data.people.some((o) => o.id !== p.id && o.name === p.name);
                  const inside = (
                    <>
                      <span className={`block min-w-0 ${wrap}`}>
                        <span className="block font-semibold text-ink">{p.name}</span>
                        {twin && <span className="block text-[13px] text-ink-muted">{[p.branchName, p.phone].filter(Boolean).join(" · ")}</span>}
                        <span className="block text-[13px] font-medium text-ink">{looks(p).join(" · ")}</span>
                      </span>
                      <span className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1.5 lg:contents">
                        {FIGURES.map(([key, label]) => (
                          <span key={key} className="block min-w-0 lg:text-right">
                            <span className="block text-[12px] text-ink-muted lg:sr-only">{key === "earned" && p.kind === "daily" && month === now ? "Earned so far" : label}</span>
                            <span className="num block text-[14px] font-semibold whitespace-nowrap text-ink">{m(p[key])}</span>
                            {key === "earned" && p.kind === "daily" && month === now && <span aria-hidden className="hidden text-[12px] text-ink-muted lg:block">so far</span>}
                          </span>
                        ))}
                      </span>
                    </>
                  );
                  const row = `block w-full rounded-[14px] px-3 py-3 text-left ${columns}`;
                  return (
                    <li key={p.id} className="rounded-[16px] border border-line lg:rounded-none lg:border-0 lg:py-0.5">
                      {p.mayTouchPay ? (
                        <button type="button" aria-haspopup="dialog" onClick={(e) => open(e.currentTarget, rowOpens(p))} className={`${row} hover:bg-ink/5`}>
                          {inside}
                        </button>
                      ) : (
                        <div className={row}>{inside}</div>
                      )}
                      {!p.mayTouchPay && <p className="px-3 pb-2 text-[13px] text-ink-muted">This is your own pay: only the Owner confirms and pays it.</p>}
                      {p.mayTouchPay && p.payslips.length > 0 && (
                        <div className="flex flex-wrap gap-x-4 px-3 pb-1">
                          {p.payslips.map((s) => (
                            <button key={s.id} type="button" aria-haspopup="dialog" onClick={(e) => open(e.currentTarget, { kind: "slip", id: s.id })} className={`min-h-11 max-w-full text-left text-[13px] font-medium text-ink underline ${wrap}`}>
                              {`Payslip ${s.number}`}
                            </button>
                          ))}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          </>
        )}
        {asked}
      </div>
    </Page>
  );
}
