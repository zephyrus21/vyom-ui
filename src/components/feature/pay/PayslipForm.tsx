"use client";

import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import type { z } from "zod";
import { HereLoading } from "@/components/feature/cashbook/MoneyDialog.tsx";
import { ActionDialog, paiseOf } from "@/components/feature/customers/PaymentForm.tsx";
import { BELOW_ZERO } from "@/components/feature/expenses/ExpenseForm.tsx";
import { DayField, PayFields, WhenQuestion } from "@/components/feature/expenses/PayFields.tsx";
import { secondaryButton, selectClass } from "@/components/feature/settings/Field.tsx";
import { onRefused } from "@/components/feature/settings/form.ts";
import { TextBox } from "@/components/feature/stock/TextBox.tsx";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { api, messageOf } from "@/lib/api.ts";
import { useHere, useWhen } from "@/lib/cashbook.ts";
import { blankPay, firstDay, paymentOf, type PayValues } from "@/lib/expense-form.ts";
import { dayText, money } from "@/lib/receipt-text.ts";
import { MARK_TEXT } from "@/lib/staff.ts";
import { toast } from "@/lib/ui-store.ts";
import { formatMoney, formatSignedMoney } from "@/shared/decimal.ts";
import { payslipTotal } from "@/shared/pay.ts";
import { hasPermission } from "@/shared/permissions.ts";
import { money as amountOrZero, positiveMoney } from "@/shared/product-schemas.ts";
import type { payNextResponse, payslipConfirmResponse } from "@/shared/staff-schemas.ts";
import { todayIn } from "@/shared/stock-rules.ts";
import { ReasonDialog } from "./ReasonDialog.tsx";
import { askText, beyondText, Line, periodText, plural, wrap } from "./words.tsx";

type Next = z.infer<typeof payNextResponse>;
type Correction = Next["corrections"][number];
type Own = { key: number; kind: "extra" | "deduction"; reason: string; amount: string };
type Choice = { take: "all" | "part" | "later"; part: string };

const typedPaise = (text: string, schema: typeof positiveMoney | typeof amountOrZero = positiveMoney): bigint | null => {
  const parsed = schema.safeParse(text.trim());
  return parsed.success ? paiseOf(parsed.data) : null;
};

// The next payslip of one person, counted as it will be written, and paid with it if wished.
export function PayslipForm({ personId, name, onClose, onSaved }: { personId: string; name: string; onClose: () => void; onSaved: (id: string) => void }) {
  const { me, refresh } = useSession();
  const { currency, timezone } = me.shop;
  const today = todayIn(timezone);
  const mayPay = hasPermission(me.user, "salary.pay");
  const [next, setNext] = useState<Next | null>(null);
  const [error, setError] = useState<string | null>(null);
  // The last day asked for, of daily pay. null: the latest there is.
  const [to, setTo] = useState<string | null>(null);
  const [stamp, setStamp] = useState(0);
  const [own, setOwn] = useState<Own[]>([]);
  const lastKey = useRef(0);
  const [choices, setChoices] = useState<Record<string, Choice>>({});
  const [onlyTicked, setOnly] = useState(false);
  // null: not typed, so each follows the total.
  const [takeTyped, setTakeTyped] = useState<string | null>(null);
  const [payTyped, setPayTyped] = useState<string | null>(null);
  const [values, setValues] = useState<PayValues>(blankPay);
  const [problem, setProblem] = useState<Record<string, string | undefined>>({});
  // What the API asked and was answered yes to, each for what it was asked about.
  const [asked, setAsked] = useState<{ early?: string; anyway?: string; bigAdvance?: string }>({});
  const [settling, setSettling] = useState<{ as: "advance" | "let_go"; of: Correction } | null>(null);
  const [said, setSaid] = useState<string | null>(null);
  const saidRef = useRef<HTMLParagraphElement>(null);
  const withoutPay = useRef(false);
  const { here, error: hereError, reload } = useHere(mayPay);
  const when = useWhen(reload);

  useEffect(() => {
    let newest = true;
    api<Next>("GET", `/pay/people/${personId}/next${to ? `?to=${to}` : ""}`).then(
      (read) => newest && (setNext(read), setError(null)),
      (failed: unknown) => newest && setError(messageOf(failed)),
    );
    return () => {
      newest = false;
    };
  }, [personId, to, stamp]);

  // The button that ended a difference goes with it: the words about it take the focus.
  useEffect(() => {
    if (said !== null) saidRef.current?.focus();
  }, [said, next]);

  const m = (amount: string) => money(amount, currency);
  const paise = (x: bigint) => m(formatSignedMoney(x));
  const period = next?.period ?? null;
  const corrections = next?.corrections ?? [];
  // The tick goes with its box, which is there only while a correction is in the person's favour.
  const only = onlyTicked && corrections.some((c) => !c.amount.startsWith("-"));
  const correctionOnly = period === null || only;
  const facts = correctionOnly ? null : (next?.facts ?? null);
  // A difference against the person can't be taken in where there is no pay to take it from.
  const choiceOf = (c: Correction): Choice => choices[c.payslipId] ?? { take: period === null && c.amount.startsWith("-") ? "later" : "all", part: "" };
  // What a correction adds to this payslip; null while a part is not an amount within the difference.
  const taken = (c: Correction): bigint | null => {
    const { take, part } = choiceOf(c);
    const whole = paiseOf(c.amount);
    if (take !== "part") return take === "all" ? whole : 0n;
    const typed = typedPaise(part);
    const most = whole < 0n ? -whole : whole;
    return typed === null || typed > most ? null : whole < 0n ? -typed : typed;
  };
  const ownPaise = (l: Own) => {
    const typed = typedPaise(l.amount) ?? 0n;
    return l.kind === "extra" ? typed : -typed;
  };
  const counted = payslipTotal(facts ? paiseOf(facts.earned) : 0n, [...own.map(ownPaise), ...corrections.map((c) => taken(c) ?? 0n)]);
  const { rounding, total } = counted;
  const advance = next ? paiseOf(next.advance) : 0n;
  const most = total < 0n ? 0n : advance < total ? advance : total;
  const takeText = takeTyped ?? formatMoney(most);
  const takeBack = typedPaise(takeText, amountOrZero);
  const takeProblem = takeBack === null ? "Enter an amount, or 0." : takeBack > most ? `At most ${paise(most)} can be taken back on this payslip.` : undefined;
  const toPay = total - (takeProblem ? 0n : takeBack!);
  const payable = mayPay && toPay > 0n;
  const payText = payTyped ?? formatMoney(payable ? toPay : 0n);
  const date = values.date ?? today;
  const askedFor = `${payText} ${takeText} ${total}`;
  const early = period !== null && asked.early === period.from;
  const anyway = asked.anyway === askedFor;
  const big = asked.bigAdvance === askedFor;
  const again = early || anyway || big ? " anyway" : "";
  const forget = () => setProblem({});
  const set = (patch: Partial<PayValues>) => {
    setValues((v) => ({ ...v, ...patch }));
    forget();
  };
  const edit = (key: number, patch: Partial<Own>) => {
    setOwn((all) => all.map((l) => (l.key === key ? { ...l, ...patch } : l)));
    forget();
  };
  const choose = (c: Correction, patch: Partial<Choice>) => {
    setChoices((all) => ({ ...all, [c.payslipId]: { ...choiceOf(c), ...patch } }));
    forget();
  };
  const nothing = next !== null && period === null && corrections.length === 0;
  // Without days there is only a payslip once a correction is taken in.
  const idle = next === null || (correctionOnly && corrections.every((c) => taken(c) === 0n));

  function draft() {
    const paying = payable && !withoutPay.current;
    withoutPay.current = false;
    if (next === null) return null;
    const found: Record<string, string | undefined> = {};
    if (to !== null && period?.kind === "daily" && to !== period.to) found.form = "Still working out the days up to then. Press again in a moment.";
    const lines: object[] = [];
    for (const l of own) {
      if (l.reason.trim() === "" && l.amount.trim() === "") continue;
      const typed = typedPaise(l.amount);
      if (l.reason.trim() === "") found[`reason-${l.key}`] = "Give a reason.";
      if (typed === null) found[`amount-${l.key}`] = "Enter an amount above 0.";
      else lines.push({ kind: l.kind, reason: l.reason.trim(), amount: formatSignedMoney(ownPaise(l)) });
    }
    for (const c of corrections) {
      const add = taken(c);
      if (add === null) found[`part-${c.payslipId}`] = `Enter an amount up to ${m(c.amount.replace(/^-/, ""))}.`;
      else if (add !== 0n) lines.push({ kind: "correction", forPayslipId: c.payslipId, amount: formatSignedMoney(add) });
    }
    if (total < 0n) found.form = `This payslip would be below zero (${paise(total)}). Make the deductions or corrections smaller.`;
    else if (period === null || only) {
      if (!corrections.some((c) => taken(c) !== 0n)) found.form = "Take in a correction first.";
    }
    found.take = takeProblem;
    let pay: object | undefined;
    if (paying) {
      const amount = positiveMoney.safeParse(payText.trim());
      if (!amount.success) found.pay = amount.error.issues[0]!.message;
      else if (here === null) found.cash = hereError === null ? "Still loading the drawer's details. Press again in a moment." : "The drawer's details could not be loaded. Press Try again above.";
      else {
        const made = paymentOf(values, amount.data, date, { today, accounts: here.accounts.filter((a) => !a.archived).length, lastCountAt: here.lastCountAt, timezone, when: when.value(date, here.lastCountAt, timezone) });
        found.parts = made.problem;
        found.cash = made.cashProblem;
        if (made.pay) pay = { amount: amount.data, ...made.pay, ...(anyway && { anyway: true }), ...(big && { bigAdvance: true }) };
      }
    }
    setProblem(found);
    if (Object.values(found).some(Boolean)) return null;
    return {
      ...(!correctionOnly && period?.kind === "daily" && { to: period.to }),
      seen: next.seen,
      ...(early && { early: true }),
      ...(correctionOnly && { correctionOnly: true }),
      lines,
      takeBack: formatMoney(takeBack!),
      ...(pay && { pay }),
    };
  }

  const title = `${name}${next === null || nothing ? "" : ` · ${correctionOnly ? "Corrections" : periodText(period!.from, period!.to)}`}`;
  const field = "text-[15px] text-ink";

  return (
    <>
      <ActionDialog<z.infer<typeof payslipConfirmResponse>>
        title={title}
        path={`/pay/people/${personId}/payslips`}
        keyed
        check="the person's payslips"
        submit={idle ? null : `${payable ? "Confirm and pay" : "Confirm"}${again}`}
        dirty={own.length > 0 || Object.keys(choices).length > 0 || only || takeTyped !== null || payTyped !== null || values !== blankPay}
        draft={draft}
        onClose={onClose}
        onSaved={(made) => {
          if (!made?.number) throw new Error("no payslip");
          if (made.payment?.belowZero) toast(BELOW_ZERO, "error");
          onSaved(made.id);
        }}
        say={(failure) => (failure.code === "MONTH_NOT_OVER" ? `${failure.message} Confirm anyway?` : askText(failure, m))}
        onRefused={(failure) => {
          if (failure.code === "MONTH_NOT_OVER") return setAsked((a) => ({ ...a, early: period?.from }));
          if (failure.code === "MORE_THAN_DUE") return setAsked((a) => ({ ...a, anyway: askedFor }));
          if (failure.code === "BIG_ADVANCE") return setAsked((a) => ({ ...a, bigAdvance: askedFor }));
          if (failure.code === "PAY_CHANGED") {
            const fresh = (failure.details as { next: Next }).next;
            // A chosen last day the new figures don't have is let go.
            if (fresh.period?.to !== to) setTo(null);
            return setNext(fresh);
          }
          if (when.refused(failure)) return;
          setTo(null);
          setStamp((n) => n + 1);
          onRefused(failure, refresh);
        }}
      >
        {error !== null || next === null ? <HereLoading error={error} onRetry={() => setStamp((n) => n + 1)} /> : null}
        {said !== null && (
          <p ref={saidRef} tabIndex={-1} role="status" className={`rounded-xl border border-line bg-surface px-3.5 py-2.5 text-[14px] font-semibold text-ink ${wrap}`}>
            {said}
          </p>
        )}
        {nothing && <p className="text-[15px] text-ink">There is nothing to confirm yet.</p>}
        {next !== null && !nothing && (
          <>
            {period?.kind === "daily" && !only && (
              <DayField id="slip-to" label={`From ${dayText(period.from)} up to`} value={to ?? period.to} today={period.lastTo} min={period.from} onChange={(day) => day && setTo(day)} />
            )}
            {facts && facts.unmarked > 0 && <p className="text-[14px] font-semibold text-ink">{`${plural(facts.unmarked, "day")} not marked: ${period!.kind === "daily" ? "not paid" : "paid"}`}</p>}
            {facts && (
              <div className={`space-y-1 ${field}`}>
                {period!.kind === "daily" ? (
                  <Line label={`Days: ${facts.present} present, ${plural(facts.half, "half day")}${facts.holiday ? `, ${plural(facts.holiday, "holiday")}` : ""}`} value={m(facts.earned)} />
                ) : (
                  <>
                    <Line label="Salary" value={m(facts.salary)} />
                    {paiseOf(facts.deduction) > 0n && <Line label={beyondText(facts.beyond, facts.paidOff)} value={m(`-${facts.deduction}`)} />}
                  </>
                )}
              </div>
            )}

            {corrections.map((c) => {
              const choice = choiceOf(c);
              const label = `Correction for ${periodText(c.from, c.to)}`;
              return (
                <div key={c.payslipId} className="space-y-2 rounded-xl border border-line p-3">
                  <div className={field}>
                    <Line label={label} value={m(c.amount)} />
                    <p className={`text-[13px] text-ink-muted ${wrap}`}>
                      {c.why.length === 0
                        ? `No mark differs from payslip ${c.number}`
                        : `Changed since payslip ${c.number}: ${c.why.map((w) => `${dayText(w.day).replace(/ \d{4}$/, "")}: ${w.was ? MARK_TEXT[w.was] : "Not marked"} → ${w.now ? MARK_TEXT[w.now] : "Not marked"}`).join(", ")}`}
                    </p>
                  </div>
                  <label htmlFor={`take-${c.payslipId}`} className="sr-only">
                    {label}
                  </label>
                  <select id={`take-${c.payslipId}`} className={selectClass} value={choice.take} onChange={(e) => choose(c, { take: e.target.value as Choice["take"] })}>
                    <option value="all">Take in</option>
                    <option value="part">Take in a part</option>
                    <option value="later">Leave for later</option>
                  </select>
                  {choice.take === "part" && (
                    <TextBox id={`part-${c.payslipId}`} label="Part to take in" inputMode="decimal" autoComplete="off" value={choice.part} frozen={false} onChange={(v) => choose(c, { part: v })} error={problem[`part-${c.payslipId}`]} />
                  )}
                  <div className="flex flex-wrap gap-2">
                    {c.amount.startsWith("-") && (
                      <button type="button" aria-haspopup="dialog" onClick={(e) => (e.currentTarget.focus(), setSettling({ as: "advance", of: c }))} className={secondaryButton}>
                        Turn into advance
                      </button>
                    )}
                    <button type="button" aria-haspopup="dialog" onClick={(e) => (e.currentTarget.focus(), setSettling({ as: "let_go", of: c }))} className={secondaryButton}>
                      Let it go
                    </button>
                  </div>
                </div>
              );
            })}
            {period !== null && corrections.some((c) => !c.amount.startsWith("-")) && (
              <label className="flex min-h-11 cursor-pointer items-center gap-3 text-[14px] text-ink">
                <input type="checkbox" className="!h-5 !w-5 shrink-0 accent-primary-ink" checked={only} onChange={(e) => (setOnly(e.target.checked), forget())} />
                <span className={`min-w-0 ${wrap}`}>{`Only the corrections now, without ${periodText(period.from, period.to)}`}</span>
              </label>
            )}

            {!idle && own.map((l) => {
              const word = l.kind === "extra" ? "Extra" : "Deduction";
              return (
                <div key={l.key} className="flex flex-wrap items-start gap-2">
                  <div className="min-w-0 flex-[2_1_180px]">
                    <TextBox id={`reason-${l.key}`} label={`${word}: reason`} maxLength={200} autoComplete="off" value={l.reason} frozen={false} onChange={(v) => edit(l.key, { reason: v })} error={problem[`reason-${l.key}`]} />
                  </div>
                  <div className="min-w-0 flex-[1_1_100px]">
                    <TextBox id={`amount-${l.key}`} label={`${word}: amount`} inputMode="decimal" autoComplete="off" value={l.amount} frozen={false} onChange={(v) => edit(l.key, { amount: v })} error={problem[`amount-${l.key}`]} />
                  </div>
                  <button type="button" aria-label={`Remove ${word.toLowerCase()}`} onClick={() => (setOwn((all) => all.filter((x) => x.key !== l.key)), forget())} className="mt-7 flex h-12 w-11 shrink-0 items-center justify-center rounded-xl border border-line text-ink">
                    <X size={18} aria-hidden />
                  </button>
                </div>
              );
            })}
            {!idle && own.length < 10 && (
              <div className="flex flex-wrap gap-2">
                {(["extra", "deduction"] as const).map((kind) => (
                  <button key={kind} type="button" onClick={() => setOwn((all) => [...all, { key: ++lastKey.current, kind, reason: "", amount: "" }])} className={secondaryButton}>
                    {`Add ${kind}`}
                  </button>
                ))}
              </div>
            )}

            {!idle && (advance > 0n || takeTyped !== null) && (
              <div className="min-w-0">
                <TextBox
                  id="slip-take"
                  label={`Take back from advance of ${paise(advance)}`}
                  inputMode="decimal"
                  autoComplete="off"
                  value={takeText}
                  frozen={false}
                  onChange={(v) => (setTakeTyped(v), forget())}
                  hint={takeProblem ? undefined : `${paise(advance - takeBack!)} stays`}
                  error={takeProblem}
                />
              </div>
            )}

            <div aria-live="polite" hidden={idle} className={`space-y-1 border-t border-line pt-3 ${field}`}>
              {rounding !== 0n && <Line label="Rounding" value={paise(rounding)} />}
              {!takeProblem && takeBack! > 0n && (
                <>
                  <Line label="Total" value={paise(total)} />
                  <Line label="Advance taken back" value={paise(-takeBack!)} />
                </>
              )}
              <Line strong label="To pay" value={paise(toPay)} />
              {paiseOf(next.due) > 0n && <Line label="Still to pay from before" value={m(next.due)} />}
            </div>

            {!idle && payable && (
              <div className="space-y-4 border-t border-line pt-3">
                <TextBox id="slip-pay" label="Pay now" inputMode="decimal" autoComplete="off" value={payText} frozen={false} onChange={(v) => (setPayTyped(v), forget())} error={problem.pay} />
                <PayFields values={values} onChange={set} here={here} amount={payText.trim()} error={problem.parts} />
                {here === null && <HereLoading error={hereError} onRetry={reload} />}
                <DayField id="slip-day" label="Day it was paid" value={date} today={today} min={firstDay(today)} onChange={(day) => set({ date: day })} />
                <WhenQuestion values={values} date={date} here={here} when={when} />
              </div>
            )}
            {[problem.cash, problem.form].map(
              (text) =>
                text && (
                  <p key={text} role="alert" className={`text-[14px] font-semibold text-ink ${wrap}`}>
                    {text}
                  </p>
                ),
            )}
            {payable && (
              <button
                type="button"
                onClick={(e) => {
                  // The fields are disabled while it saves: the focus waits on the button that stays.
                  const form = e.currentTarget.form!;
                  form.querySelector<HTMLButtonElement>('button[type="submit"]')?.focus();
                  withoutPay.current = true;
                  form.requestSubmit();
                }}
                className={`${secondaryButton} w-full`}
              >
                {`Confirm${early ? " anyway" : ""}`}
              </button>
            )}
          </>
        )}
      </ActionDialog>
      {settling !== null && (
        <ReasonDialog
          title={settling.as === "advance" ? "Turn into advance" : "Let it go"}
          path={`/pay/payslips/${settling.of.payslipId}/difference`}
          submit={settling.as === "advance" ? "Turn into advance" : "Let it go"}
          check="the person's payslips"
          optional={settling.as === "advance"}
          body={{ as: settling.as, amount: settling.of.amount }}
          onClose={() => setSettling(null)}
          onDone={() => {
            const { as, of } = settling;
            setSaid(`${m(of.amount.replace(/^-/, ""))} for ${periodText(of.from, of.to)} was ${as === "advance" ? "turned into an advance" : "let go"}.`);
            setStamp((n) => n + 1);
          }}
          onStale={() => setStamp((n) => n + 1)}
        >
          <p className={`text-[14px] text-ink ${wrap}`}>
            {settling.as === "advance"
              ? `${m(settling.of.amount.replace(/^-/, ""))} paid too much to ${name} becomes an advance to get back.`
              : `The difference of ${m(settling.of.amount)} for ${periodText(settling.of.from, settling.of.to)} is not offered again.`}
          </p>
        </ReasonDialog>
      )}
    </>
  );
}
