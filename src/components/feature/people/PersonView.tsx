"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import type { z } from "zod";
import { HereLoading } from "@/components/feature/cashbook/MoneyDialog.tsx";
import { PaymentView } from "@/components/feature/pay/PaymentView.tsx";
import { PayslipView } from "@/components/feature/pay/PayslipView.tsx";
import { ReasonDialog } from "@/components/feature/pay/ReasonDialog.tsx";
import { StaffPayForm } from "@/components/feature/pay/StaffPayForm.tsx";
import { periodText } from "@/components/feature/pay/words.tsx";
import { useFocusAfterDialog } from "@/components/feature/settings/focus.ts";
import { partTitle, dangerButton, primaryButton, secondaryButton } from "@/components/feature/settings/Field.tsx";
import { RetryNotice } from "@/components/feature/stock/RetryNotice.tsx";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { Modal } from "@/components/ui/Modal.tsx";
import { lineHover } from "@/components/ui/Row.tsx";
import { api, messageOf } from "@/lib/api.ts";
import { useGet } from "@/lib/cashbook.ts";
import { WAY_TEXT } from "@/lib/expense-form.ts";
import { dayText, money } from "@/lib/receipt-text.ts";
import { mayGiveAdvance, mayPay, maySetPay, payText, type PersonDetail, type Payslip } from "@/lib/staff.ts";
import { assetNo } from "@/shared/asset-rules.ts";
import type { assetListResponse } from "@/shared/asset-schemas.ts";
import type { ExpenseWay } from "@/shared/expense-schemas.ts";
import { hasPermission } from "@/shared/permissions.ts";
import { PersonAttendance } from "./PersonAttendance.tsx";
import { BackForm, LeftForm, OpeningForm, RateForm, RemoveDialog } from "./PersonDialogs.tsx";
import { PersonForm } from "./PersonForm.tsx";

type Doing =
  | { kind: "pay" | "advance" | "back" | "edit" | "rate" | "opening" | "left" | "return" | "delete" }
  | { kind: "payslip" | "payment" | "unletgo"; id: string }
  | { kind: "letgo" }
  | { kind: "unrate"; from: string };

const wrap = "[overflow-wrap:anywhere]";
const PAYMENT_TEXT = { pay: "Payment", advance: "Advance given", back: "Advance paid back" } as const;
const periodOf = (s: Payslip) => (s.kind === "correction" || s.from === null || s.to === null ? "Correction" : periodText(s.from, s.to));

const held = "inline-flex min-h-11 items-center text-link [overflow-wrap:anywhere]";

// The assets this person has now. Nothing is shown for someone who has none.
function HasNow({ personId, stamp }: { personId: string; stamp: number }) {
  const { data, error, reload } = useGet<z.infer<typeof assetListResponse>>(`/assets?person=${personId}`, stamp);
  if (error === null && !data?.assets.length) return null;
  return (
    <section aria-label="Has now" className="border-t border-line pt-3 text-[14px]">
      <h3 className={`mb-2 ${partTitle}`}>Has now</h3>
      {error !== null && <RetryNotice message={error} onRetry={reload} />}
      <ul className="divide-y divide-line-soft">
        {data?.assets.map((a) => (
          <li key={a.id}>
            <Link href={`/assets?search=${assetNo(a.no)}`} className={held}>{`${assetNo(a.no)} ${a.name}`}</Link>
          </li>
        ))}
      </ul>
      {data?.next != null && (
        <Link href={`/assets?person=${personId}`} className={held}>
          All of them, in Assets
        </Link>
      )}
    </section>
  );
}

// One person: what is still open, payslips, payments, attendance, pay over time and the details.
export function PersonView({
  id,
  place = "window",
  notice,
  onClose,
  onChanged,
  onDeleted,
}: {
  id: string;
  place?: "window" | "beside";
  notice?: string;
  onClose: () => void;
  onChanged: () => void;
  onDeleted: () => void;
}) {
  const { me } = useSession();
  const { currency } = me.shop;
  const [person, setPerson] = useState<PersonDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [stamp, setStamp] = useState(0);
  const [all, setAll] = useState(false);
  const [doing, setDoing] = useState<Doing | null>(null);
  const [warning, setWarning] = useState(notice);
  const topRef = useRef<HTMLDivElement>(null);
  const warningRef = useRef<HTMLParagraphElement>(null);
  const reload = useCallback(() => setStamp((n) => n + 1), []);
  const close = useCallback(() => setDoing(null), []);
  const changed = () => {
    reload();
    onChanged();
  };
  // Also the way out without saving: an answer that was lost may have been saved.
  const done = () => {
    setDoing(null);
    changed();
  };

  useEffect(() => {
    let newest = true;
    api<PersonDetail>("GET", `/people/${id}${all ? "?all=true" : ""}`).then(
      (read) => newest && (setPerson(read), setError(null)),
      (failed: unknown) => newest && setError(messageOf(failed)),
    );
    return () => {
      newest = false;
    };
  }, [id, all, stamp]);

  useFocusAfterDialog(doing !== null, topRef);
  // A button can go with what was saved ("Mark as left" after it): the focus stays in the view.
  useEffect(() => {
    if (person !== null && document.activeElement === document.body) topRef.current?.focus();
  }, [person]);
  const loaded = person !== null;
  useEffect(() => {
    if (loaded && warning) warningRef.current?.focus();
  }, [loaded, warning]);

  const p = person;
  const m = (amount: string) => money(amount, currency);
  const manages = hasPermission(me.user, "staff.manage");
  const setsPay = p !== null && maySetPay(me.user, p);
  const pays = p !== null && mayPay(me.user, p) && Number(p.due ?? 0) > 0;
  const ask = (button: HTMLElement, next: Doing) => {
    button.focus();
    setDoing(next);
  };
  const act = (next: Doing, label: string, primary = false) => (
    <button key={label} type="button" aria-haspopup="dialog" onClick={(e) => ask(e.currentTarget, next)} className={`${primary ? primaryButton : next.kind === "delete" ? dangerButton : secondaryButton} grow basis-[45%]`}>
      {label}
    </button>
  );
  const section = (title: string, children: ReactNode) => (
    <section aria-label={title} className="border-t border-line pt-3 text-[14px]">
      <h3 className={`mb-2 ${partTitle}`}>{title}</h3>
      {children}
    </section>
  );

  let asked: ReactNode = null;
  if (p !== null && doing !== null) {
    const form = { person: p, onClose: done, onSaved: done, onStale: changed };
    if (doing.kind === "pay" || doing.kind === "advance" || doing.kind === "back") asked = <StaffPayForm person={p} kind={doing.kind} onClose={close} onDone={changed} />;
    else if (doing.kind === "payslip") asked = <PayslipView id={doing.id} onClose={close} onChanged={changed} />;
    else if (doing.kind === "payment") asked = <PaymentView id={doing.id} person={p} onClose={close} onChanged={changed} />;
    else if (doing.kind === "letgo")
      asked = (
        <ReasonDialog title={`Let an advance of ${p.name} go`} path={`/pay/people/${p.id}/let-go`} submit="Let it go" check="the person" amount={p.advance} onClose={close} onDone={changed} onStale={changed}>
          <p className="text-[14px] text-ink-muted">For an advance that won&apos;t come back. No money moves.</p>
        </ReasonDialog>
      );
    else if (doing.kind === "unletgo")
      asked = <ReasonDialog title="Undo letting go" path={`/pay/entries/${doing.id}/undo`} submit="Undo" check="the person" onClose={close} onDone={changed} onStale={changed} />;
    else if (doing.kind === "edit")
      asked = (
        <PersonForm
          editing={p}
          onClose={done}
          onStale={changed}
          onSaved={(_id, said) => {
            setWarning(said);
            done();
          }}
        />
      );
    else if (doing.kind === "rate") asked = <RateForm {...form} />;
    else if (doing.kind === "unrate") asked = <RemoveDialog {...form} from={doing.from} />;
    else if (doing.kind === "opening") asked = <OpeningForm {...form} />;
    else if (doing.kind === "left")
      asked = (
        <LeftForm
          {...form}
          onSaved={(said) => {
            setWarning(said);
            done();
          }}
        />
      );
    else if (doing.kind === "return") asked = <BackForm {...form} />;
    else asked = <RemoveDialog {...form} onSaved={onDeleted} />;
  }

  // Payments and advances let go, as one list, newest first.
  const moneyRows = p
    ? [
        ...(p.payments ?? []).map((x) => ({
          key: x.id,
          on: x.paidOn,
          what: PAYMENT_TEXT[x.kind],
          amount: x.amount,
          undone: x.undone,
          opens: true,
          more: [x.number, ...x.ways.map((w) => WAY_TEXT[w as ExpenseWay] ?? w), x.kind === "pay" && x.toAdvance && Number(x.toAdvance) > 0 ? `${m(x.toAdvance)} of it as advance` : "", x.note],
        })),
        ...(p.advancesLetGo ?? []).map((x) => ({ key: x.id, on: x.onDate, what: "Advance let go", amount: x.amount, undone: x.undone, opens: false, more: [x.note] })),
      ].sort((a, b) => b.on.localeCompare(a.on))
    : [];

  const facts: [string, string][] = p
    ? [
        ["Phone", p.phone],
        ["Branch", p.branchName],
        ["Login", p.login ? p.login.userId : "No login"],
        ["First day", dayText(p.firstDay)],
        ["Last day", p.lastDay ? dayText(p.lastDay) : ""],
        ["Note", p.note],
        [
          "Open from before Vyom",
          p.opening ? [Number(p.opening.due) > 0 ? `${m(p.opening.due)} pay due` : "", Number(p.opening.advance) > 0 ? `${m(p.opening.advance)} advance` : ""].filter(Boolean).join(", ") : "",
        ],
      ]
    : [];

  const figure = (label: string, amount: string | undefined) =>
    amount !== undefined && (
      <div className="min-w-0 flex-1 basis-32">
        <p className="text-[13px] font-medium text-ink-muted">{label}</p>
        <p className={`num text-[26px] leading-tight font-bold text-ink ${wrap}`}>{m(amount)}</p>
      </div>
    );

  return (
    <>
      <Modal title={p ? p.name : "Person"} onClose={onClose} place={place}>
        <div ref={topRef} tabIndex={-1} className="space-y-4 outline-none">
          {error !== null && p !== null && <RetryNotice message={error} onRetry={reload} />}
          {p === null ? (
            <HereLoading error={error} onRetry={reload} />
          ) : (
            <>
              {warning && (
                <p ref={warningRef} role="status" tabIndex={-1} className={`rounded-xl border border-line bg-surface px-3.5 py-2.5 text-[14px] font-semibold text-ink ${wrap}`}>
                  {warning}
                </p>
              )}
              {p.lastDay && <p className="text-[14px] font-semibold text-ink">{`Left. Last day ${dayText(p.lastDay)}.`}</p>}
              {!p.mayTouchPay && <p className="text-[14px] text-ink-muted">This is your own record: only the Owner changes its pay, days and login.</p>}
              {(p.due !== undefined || p.advance !== undefined) && (
                <div className="flex flex-wrap gap-x-5 gap-y-2">
                  {figure("Still to pay", p.due)}
                  {figure("Advance to get back", p.advance)}
                </div>
              )}
              {(pays || mayGiveAdvance(me.user, p) || (setsPay && Number(p.advance ?? 0) > 0)) && (
                <div className="flex flex-wrap gap-2.5">
                  {pays && act({ kind: "pay" }, "Pay", true)}
                  {mayGiveAdvance(me.user, p) && act({ kind: "advance" }, "Give advance")}
                  {mayGiveAdvance(me.user, p) && Number(p.advance ?? 0) > 0 && act({ kind: "back" }, "Advance paid back")}
                  {setsPay && Number(p.advance ?? 0) > 0 && act({ kind: "letgo" }, "Let advance go")}
                </div>
              )}

              {p.payslips &&
                p.payslips.length > 0 &&
                section(
                  "Payslips",
                  <ul className="divide-y divide-line-soft">
                    {p.payslips.map((s) => (
                      <li key={s.id}>
                        <button type="button" aria-haspopup="dialog" onClick={(e) => ask(e.currentTarget, { kind: "payslip", id: s.id })} className={`flex min-h-11 flex-wrap items-baseline justify-between gap-x-3 py-2 text-left ${lineHover}`}>
                          <span className={`min-w-0 text-link ${wrap}`}>{s.number}</span>
                          <span className={`num ml-auto font-bold whitespace-nowrap text-ink ${s.undone ? "line-through" : ""}`}>{m(s.toPay)}</span>
                          <span className={`w-full text-ink-muted ${wrap}`}>
                            {[periodOf(s), Number(s.takenBack) > 0 ? `${m(s.takenBack)} advance taken back` : "", s.undone ? "Undone" : ""].filter(Boolean).join(" · ")}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>,
                )}

              {moneyRows.length > 0 &&
                section(
                  "Payments and advances",
                  <ul className="divide-y divide-line-soft">
                    {moneyRows.map((x) => {
                      const inside = (
                        <>
                          <span className={`min-w-0 font-medium text-ink ${x.opens ? "underline" : ""}`}>{x.what}</span>
                          <span className={`num ml-auto font-bold whitespace-nowrap text-ink ${x.undone ? "line-through" : ""}`}>{m(x.amount)}</span>
                          <span className={`w-full text-ink-muted ${wrap}`}>{[dayText(x.on), ...x.more, x.undone ? "Undone" : ""].filter(Boolean).join(" · ")}</span>
                        </>
                      );
                      const line = "flex flex-wrap items-baseline justify-between gap-x-3 py-2";
                      return (
                        <li key={x.key}>
                          {x.opens ? (
                            <button type="button" aria-haspopup="dialog" onClick={(e) => ask(e.currentTarget, { kind: "payment", id: x.key })} className={`${line} min-h-11 text-left ${lineHover}`}>
                              {inside}
                            </button>
                          ) : (
                            <div className={line}>{inside}</div>
                          )}
                          {!x.opens && !x.undone && setsPay && (
                            <button type="button" aria-haspopup="dialog" onClick={(e) => ask(e.currentTarget, { kind: "unletgo", id: x.key })} className="min-h-11 text-link">
                              Undo
                            </button>
                          )}
                        </li>
                      );
                    })}
                  </ul>,
                )}

              {p.older && !all && (
                <button type="button" onClick={() => setAll(true)} className={`${secondaryButton} w-full`}>
                  Show all
                </button>
              )}

              {hasPermission(me.user, "assets.view") && <HasNow personId={p.id} stamp={stamp} />}

              {hasPermission(me.user, "attendance.view") && <PersonAttendance id={p.id} stamp={stamp} />}

              {p.rates &&
                section(
                  "Pay over time",
                  <>
                    {p.rates.length === 0 && <p className="text-ink-muted">No pay set.</p>}
                    <ul className="divide-y divide-line-soft">
                      {[...p.rates].reverse().map((r) => (
                        <li key={r.from} className="flex flex-wrap items-center justify-between gap-x-3 py-2">
                          <span className={`min-w-0 ${wrap}`}>
                            <span className="block font-medium text-ink">{payText(r, currency)}</span>
                            <span className="block text-ink-muted">{`From ${dayText(r.from)}`}</span>
                          </span>
                          {setsPay && (
                            <button type="button" aria-haspopup="dialog" aria-label={`Remove the pay from ${dayText(r.from)}`} onClick={(e) => ask(e.currentTarget, { kind: "unrate", from: r.from })} className="min-h-11 font-medium text-danger underline underline-offset-4">
                              Remove
                            </button>
                          )}
                        </li>
                      ))}
                    </ul>
                    {setsPay && <div className="mt-2 flex">{act({ kind: "rate" }, p.rates.length === 0 ? "Set pay" : "Change pay")}</div>}
                  </>,
                )}

              <section aria-label="Details" className="space-y-3 border-t border-line pt-3">
                <dl className="space-y-1 text-[15px]">
                  {facts
                    .filter(([, value]) => value !== "")
                    .map(([label, value]) => (
                      <div key={label} className="flex flex-wrap justify-between gap-x-3">
                        <dt className="text-ink-muted">{label}</dt>
                        <dd className={`ml-auto min-w-0 text-right font-semibold text-ink ${wrap}`}>{value}</dd>
                      </div>
                    ))}
                </dl>
                <div className="flex flex-wrap gap-2.5">
                  {manages && act({ kind: "edit" }, "Edit")}
                  {setsPay && act({ kind: "opening" }, "Open from before Vyom")}
                  {manages && p.mayTouchPay && act({ kind: "left" }, p.lastDay ? "Change last day" : "Mark as left")}
                  {manages && p.mayTouchPay && p.lastDay && act({ kind: "return" }, "Came back")}
                  {manages && p.mayTouchPay && act({ kind: "delete" }, "Delete")}
                </div>
              </section>
            </>
          )}
        </div>
      </Modal>
      {asked}
    </>
  );
}
