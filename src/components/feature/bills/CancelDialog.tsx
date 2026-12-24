"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import type { z } from "zod";
import { CashQuestion } from "@/components/feature/cashbook/CashQuestion.tsx";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { labelClass, primaryButton, secondaryButton, textareaClass, fieldAria, FieldNotes } from "@/components/feature/settings/Field.tsx";
import { onRefused } from "@/components/feature/settings/form.ts";
import { FrozenLine, LOST } from "@/components/feature/stock/FrozenLine.tsx";
import { TextBox } from "@/components/feature/stock/TextBox.tsx";
import { RetryNotice } from "@/components/feature/stock/RetryNotice.tsx";
import { useNoScanForm } from "@/components/feature/stock/scanKeys.ts";
import { Modal } from "@/components/ui/Modal.tsx";
import { ApiError, api, messageOf, sessionHasEnded } from "@/lib/api.ts";
import { money } from "@/lib/receipt-text.ts";
import { lostAnswer } from "@/lib/stock-form.ts";
import { billCancelBody, type BillCancelBody, type BillDetail, type billCancelResponse, type CancelPreview } from "@/shared/billing-schemas.ts";
import { phoneInput } from "@/shared/customer-schemas.ts";
import { formatMoney, parseMoney } from "@/shared/decimal.ts";

export type Cancelled = z.infer<typeof billCancelResponse>;
type Money = "give_back" | "keep";
type Way = "cash" | "upi" | "card";
type Errors = { reason?: string; money?: string; method?: string; phone?: string; cashBack?: string };

const WAYS: [Way, string, string][] = [
  ["cash", "Cash", "in cash"],
  ["upi", "UPI", "by UPI"],
  ["card", "Card", "by card"],
];
const CLOSE_WARNING = "The bill may already be cancelled. Close, then look at it: a cancelled bill says what was given back.";
// Refusals the API gives after it has looked for the request's key: a saved first try would have answered with success.
const AFTER_KEY_CHECK = ["NOT_FOUND", "VALIDATION", "ALREADY_CANCELLED", "CANCEL_CHANGED", "HAS_RETURN", "CASH_QUESTION"];
const box = "rounded-xl border border-danger bg-danger-bg px-3.5 py-2.5 text-[14px] font-semibold text-ink [overflow-wrap:anywhere]";
const card = "space-y-1.5 rounded-xl border border-line bg-surface px-3.5 py-2.5 text-[14px] text-ink [overflow-wrap:anywhere]";
const radioRow = "flex min-h-11 cursor-pointer items-start gap-3 rounded-xl border border-line bg-panel px-3.5 py-2.5";

const isZero = (amount: string) => !/[1-9]/.test(amount);

// What the account looks like at `balance`; below zero the shop holds the customer's money.
function owes(balance: string, currency: string, future: boolean): string {
  if (balance.startsWith("-") && !isZero(balance)) return `the shop ${future ? "will hold" : "holds"} ${money(balance.slice(1), currency)} of the customer's money`;
  const amount = isZero(balance) ? "nothing" : money(balance, currency);
  return `the customer ${future ? "will owe" : "owes"} ${amount}`;
}
const sentence = (text: string) => `${text[0]!.toUpperCase()}${text.slice(1)}.`;

// What cancelling will do, and the choices it leaves. It shows the API's preview; the cancel is compared with it, so
// changed figures come back to be read again. A lost answer freezes it: Try again sends the same key and body.
export function CancelDialog({
  bill,
  onClose,
  onDone,
  onAlready,
}: {
  bill: BillDetail;
  // `maybeSaved`: an answer was lost, so the bill must be read again.
  onClose: (maybeSaved: boolean) => void;
  onDone: (result: Cancelled, preview: CancelPreview, choice: Money) => void;
  // The bill can't be cancelled any more. `why` where it isn't that it was cancelled already.
  onAlready: (why?: string) => void;
}) {
  const { refresh } = useSession();
  const currency = bill.seller.currency;
  const [preview, setPreview] = useState<CancelPreview | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [reason, setReason] = useState("");
  const [choice, setChoice] = useState<Money | null>(null);
  // A bill paid in one way only starts on that way.
  const [method, setMethod] = useState<Way | null>(() => (bill.payments.length === 1 ? (WAYS.find(([w]) => w === bill.payments[0]!.method)?.[0] ?? null) : null));
  const [errors, setErrors] = useState<Errors>({});
  // Set when the API asks what happened to the cash: a count already covered it.
  const [asked, setAsked] = useState<{ lastCountAt: string | null } | null>(null);
  const [cashBack, setCashBack] = useState<"now" | "wrong" | null>(null);
  // Who keeps the credit where the bill has no account; a walk-in's typed name and number are on the bill.
  const [phone, setPhone] = useState<string | null>(null);
  const [name, setName] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  // The message of a frozen form (a lost answer or BUSY); null while it is free.
  const [frozen, setFrozen] = useState<string | null>(null);
  const [lostAsk, setLostAsk] = useState(false);
  const [busy, setBusy] = useState(false);
  const [doubt, setDoubt] = useState(false);
  const pending = useRef<BillCancelBody | null>(null);
  const maybeSaved = useRef(false);
  const inFlight = useRef(false);
  const noteRef = useRef<HTMLParagraphElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  // Said beside a refusal, never in its place.
  const [scanned, setScanned] = useState<string | null>(null);
  const scannedRef = useRef<HTMLParagraphElement>(null);
  useNoScanForm(formRef, busy, setScanned);
  useEffect(() => {
    if (scanned !== null) scannedRef.current?.scrollIntoView?.({ block: "nearest" });
  }, [scanned]);

  useEffect(() => {
    api<CancelPreview>("GET", `/bills/${bill.id}/cancel`).then(
      (figures) => {
        setPreview(figures);
        setLoadError(null);
      },
      (failure: unknown) => {
        if (failure instanceof ApiError && failure.code === "ALREADY_CANCELLED") return onAlready();
        if (failure instanceof ApiError && failure.code === "HAS_RETURN") return onAlready(failure.message);
        setLoadError(messageOf(failure));
      },
    );
    // onAlready is made afresh on each render; only a new attempt asks again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bill.id, attempt]);

  const atRisk = busy || frozen !== null;
  useEffect(() => {
    if (!atRisk) return;
    const warn = (event: BeforeUnloadEvent) => {
      if (!sessionHasEnded()) event.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [atRisk]);

  // A message about what just happened takes the focus, which also brings it into view. No button does, so that a
  // scanner's Enter is never the next press.
  useEffect(() => {
    if (formError !== null) noteRef.current?.focus();
  }, [formError]);

  const given = preview !== null && !isZero(preview.giveBack);
  // An exchange's part that stays as credit even when the rest is handed back, and what can be handed back.
  const must = preview === null ? 0n : parseMoney(preview.mustKeep);
  const back = preview === null ? 0n : parseMoney(preview.giveBack) - must;
  const kept = money(preview?.mustKeep ?? "0", currency);
  const handed = money(formatMoney(back), currency);
  const canKeep = back > 0n && preview!.keepAllowed && (preview!.account === "live" || must > 0n);
  // With one possibility there is nothing to choose; with two, nothing is chosen beforehand.
  const picked: Money | null = !given || !canKeep ? "give_back" : choice;
  const needsWay = back > 0n && picked === "give_back";
  // Something is kept, and there is no account to keep it on.
  const needsPhone = (picked === "keep" || must > 0n) && preview !== null && preview.account !== "live";
  const walkIn = preview?.account === null ? bill.customer : null;
  const typedPhone = phone ?? walkIn?.phone ?? "";
  const typedName = name ?? walkIn?.name ?? "";
  const way = WAYS.find(([w]) => w === method);
  const asksCash = asked !== null && needsWay && method === "cash";

  const consequence = () => {
    if (preview === null) return "Cancel bill";
    if (!given) return isZero(preview.udhaar) ? "Cancel bill" : `Cancel bill and take ${money(preview.udhaar, currency)} off udhaar`;
    if (picked === "keep") return `Cancel bill and keep ${money(preview.giveBack, currency)} as credit`;
    if (picked === "give_back" && back === 0n) return `Cancel bill and keep ${kept} as credit`;
    if (picked === "give_back") return `Cancel bill and give back ${handed}${way ? ` ${way[2]}` : ""}`;
    return "Cancel bill";
  };

  const send = async (body: BillCancelBody) => {
    if (inFlight.current || preview === null) return;
    inFlight.current = true;
    setLostAsk(false);
    setBusy(true);
    setFormError(null);
    setScanned(null);
    try {
      const result = await api<Cancelled>("POST", `/bills/${bill.id}/cancel`, body);
      onDone(result, preview, body.money);
    } catch (failure) {
      const code = failure instanceof ApiError ? failure.code : null;
      if (lostAnswer(failure) || code === "BUSY") {
        maybeSaved.current = true;
        setFrozen(lostAnswer(failure) ? LOST : messageOf(failure));
        return;
      }
      // A definite answer: the form is free again, and the next press has a new key.
      pending.current = null;
      setFrozen(null);
      if (maybeSaved.current && !AFTER_KEY_CHECK.includes(code ?? "")) setDoubt(true);
      if (code === "ALREADY_CANCELLED") return onAlready();
      if (code === "HAS_RETURN") return onAlready(messageOf(failure));
      if (failure instanceof ApiError && code === "CANCEL_CHANGED") {
        const figures = failure.details as unknown as CancelPreview;
        setPreview(figures);
      } else if (code === "CASH_QUESTION") setAsked({ lastCountAt: ((failure as ApiError).details?.lastCountAt as string | undefined) ?? null });
      else if (code === "VALIDATION") setAttempt((n) => n + 1);
      else onRefused(failure, refresh);
      setFormError(messageOf(failure));
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };

  const submit = () => {
    if (inFlight.current || frozen !== null || preview === null) return;
    const problems: Errors = {};
    if (reason.trim() === "") problems.reason = "Please give a reason.";
    if (picked === null) problems.money = "Choose what happens to the money.";
    if (needsWay && method === null) problems.method = "Choose how you give the money back: cash, UPI or card.";
    const number = needsPhone ? phoneInput.safeParse(typedPhone) : null;
    if (number && !number.success) problems.phone = typedPhone.trim() === "" ? "Type the phone number of the customer who keeps the credit." : number.error.issues[0]!.message;
    if (asksCash && cashBack === null) problems.cashBack = "Say whether the cash was handed over now.";
    setErrors(problems);
    if (problems.cashBack && Object.keys(problems).length === 1) return;
    const first = problems.reason ? "cancel-reason" : problems.money ? "money-give_back" : problems.method ? "way-cash" : problems.phone ? "cancel-phone" : null;
    if (first !== null) return document.getElementById(first)?.focus();
    const body = billCancelBody.safeParse({
      requestKey: crypto.randomUUID(),
      reason,
      money: picked,
      ...(needsWay ? { method } : {}),
      ...(asksCash && { cashBack }),
      seenGiveBack: preview.giveBack,
      ...(must > 0n && { seenMustKeep: preview.mustKeep }),
      ...(number && { customer: { phone: number.data, name: typedName.trim() } }),
    });
    if (!body.success) return setFormError(body.error.issues[0]!.message);
    pending.current = body.data;
    maybeSaved.current = false;
    setDoubt(false);
    void send(body.data);
  };

  const close = () => {
    if (busy) return;
    if (frozen !== null) return setLostAsk(true);
    onClose(doubt);
  };

  const stock = preview?.lines.filter((l) => l.counted && l.problem === null) ?? [];
  const blocked = preview?.lines.filter((l) => l.counted && l.problem !== null) ?? [];
  const ways = needsWay && (
    <fieldset className="space-y-1.5" aria-describedby={errors.method ? "way-error" : undefined}>
      <legend className={labelClass}>Give it back by</legend>
      <div className="grid grid-cols-3 gap-2">
        {WAYS.map(([value, label]) => (
          <label key={value} className="flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-xl border border-line bg-panel px-2 text-[14px] font-bold text-ink">
            <input
              id={`way-${value}`}
              type="radio"
              name="way"
              className="h-5 w-5 shrink-0 accent-primary"
              style={{ width: 20 }}
              checked={method === value}
              onChange={() => {
                setMethod(value);
                setErrors((e) => ({ ...e, method: undefined }));
              }}
            />
            {label}
          </label>
        ))}
      </div>
      <FieldNotes id="way" error={errors.method} />
    </fieldset>
  );

  const option = (value: Money, title: string, after: string | null) => (
    <label className={radioRow}>
      <input
        id={`money-${value}`}
        type="radio"
        name="money"
        className="mt-0.5 h-5 w-5 shrink-0 accent-primary"
        style={{ width: 20 }}
        checked={choice === value}
        onChange={() => {
          setChoice(value);
          setErrors((e) => ({ ...e, money: undefined }));
        }}
      />
      <span className="min-w-0 [overflow-wrap:anywhere]">
        <span className="block text-[15px] font-bold text-ink">{title}</span>
        {after !== null && <span className="block text-[13px] text-ink-muted">{after}</span>}
      </span>
    </label>
  );
  const after = (balance: string | null) => (balance === null ? null : `After this ${owes(balance, currency, true)}.`);

  return (
    <Modal title={`Cancel bill ${bill.number}`} onClose={close} busy={busy}>
      {loadError !== null && (
        <RetryNotice
          message={loadError}
          onRetry={() => {
            setLoadError(null);
            setAttempt((n) => n + 1);
          }}
        />
      )}
      {preview === null && loadError === null && (
        <p className="flex items-center gap-2 text-[14px] text-ink-muted">
          <Loader2 size={16} className="animate-spin" aria-hidden /> Loading…
        </p>
      )}
      {preview !== null && (
        <form
          ref={formRef}
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
          className="space-y-4"
        >
          <fieldset disabled={frozen !== null || busy} className="min-w-0 space-y-4 border-0 p-0">
            <p className="text-[14px] font-semibold text-ink">{"A cancelled bill can't be brought back. Its number stays."}</p>
            {preview.earlierMonth && bill.seller.gstin !== "" && (
              <p className="rounded-xl border border-line bg-warn-bg px-3.5 py-2.5 text-[14px] font-semibold text-ink">
                This bill is from an earlier month. GST may already have been filed for it.
              </p>
            )}

            <div className={card}>
              <h3 className="font-extrabold">Stock</h3>
              {stock.length === 0 && blocked.length === 0 && <p>No stock goes back for this bill.</p>}
              {stock.length > 0 && (
                <>
                  <ul className="space-y-1">
                    {stock.map((l, i) => (
                      <li key={i}>{`Goes back into stock: ${l.qty} ${l.unitName} of ${l.name}${l.inPieces ? ", as loose pieces (an opened pack is not closed again)" : ""}`}</li>
                    ))}
                  </ul>
                  <p className="text-[13px] text-ink-muted">What was sold without stock is taken off that shortage first.</p>
                </>
              )}
              {blocked.length > 0 && (
                <ul className="space-y-1 rounded-lg bg-warn-bg px-2.5 py-2 font-semibold">
                  {blocked.map((l, i) => (
                    <li key={i}>{`Does not go back: ${l.qty} ${l.unitName} of ${l.name}. ${l.problem} Check its count and enter it by hand if needed.`}</li>
                  ))}
                </ul>
              )}
            </div>

            <div className={card}>
              <h3 className="font-extrabold">Money</h3>
              {preview.balance !== null && <p>{sentence(`${owes(preview.balance, currency, false)} now`)}</p>}
              {!isZero(preview.udhaar) && <p>{`${money(preview.udhaar, currency)} of udhaar from this bill comes off the account.`}</p>}
              {preview.loyalty && preview.loyalty.back !== 0 && <p>{`Points used on this bill go back to the customer: ${preview.loyalty.back}.`}</p>}
              {preview.loyalty && preview.loyalty.taken !== 0 && <p>{`Points earned on this bill are taken back: ${preview.loyalty.taken}.`}</p>}
              {!isZero(preview.reversedWriteOff) && <p>{`${money(preview.reversedWriteOff, currency)} that was written off for this bill is reversed.`}</p>}
              {given && !isZero(preview.paid) && <p>{`${money(preview.paid, currency)} was paid for this bill at the counter.`}</p>}
              {!isZero(preview.overpaid) && <p>{`${money(preview.overpaid, currency)} paid later towards its udhaar is not needed for other bills.`}</p>}
              {must > 0n && <p className="font-semibold">{`${kept} of this was paid with returned goods. This shop gives no money back for returns, so it stays as the customer's credit.`}</p>}
              {!given && <p className="font-semibold">No money is given back.</p>}
              {!given && preview.balanceIfGiven !== null && <p>{after(preview.balanceIfGiven)}</p>}
              {given && must === 0n && preview.account === "deleted" && <p>This customer was deleted, so the money can only be given back.</p>}
              {given && must === 0n && preview.account === null && <p>This bill has no customer account, so the money can only be given back.</p>}
              {back > 0n && !preview.keepAllowed && <p>This shop keeps no credit, so the money can only be given back.</p>}
            </div>

            {given && canKeep && (
              <fieldset className="space-y-2" aria-describedby={errors.money ? "money-error" : undefined}>
                <legend className={labelClass}>What happens to the money?</legend>
                {option("give_back", `Give back ${handed}`, after(preview.balanceIfGiven))}
                {option("keep", `Keep ${money(preview.giveBack, currency)} as credit`, after(preview.balanceIfKept))}
                <FieldNotes id="money" error={errors.money} />
              </fieldset>
            )}
            {back > 0n && !canKeep && (
              <p className="text-[15px] font-bold text-ink">
                {`Give back ${handed}`}
                {preview.balanceIfGiven !== null && <span className="block text-[13px] font-normal text-ink-muted">{after(preview.balanceIfGiven)}</span>}
              </p>
            )}
            {ways}
            {asksCash && (
              <div>
                <CashQuestion
                  kind="undo"
                  lastCountAt={asked.lastCountAt}
                  value={cashBack}
                  onChange={(value) => {
                    setCashBack(value);
                    setErrors((e) => ({ ...e, cashBack: undefined }));
                  }}
                />
                <FieldNotes id="cash-back" error={errors.cashBack} />
              </div>
            )}
            {needsPhone && (
              <div className="space-y-3">
                <TextBox
                  id="cancel-phone"
                  label="Phone number"
                  inputMode="tel"
                  autoComplete="off"
                  maxLength={20}
                  value={typedPhone}
                  frozen={false}
                  onChange={(text) => {
                    setPhone(text);
                    setErrors((e) => ({ ...e, phone: undefined }));
                  }}
                  error={errors.phone}
                />
                <TextBox id="cancel-name" label="Name (optional)" autoComplete="off" maxLength={80} value={typedName} frozen={false} onChange={setName} />
              </div>
            )}

            <div className="min-w-0">
              <label htmlFor="cancel-reason" className={labelClass}>
                Reason for cancelling
              </label>
              <textarea
                id="cancel-reason"
                rows={2}
                maxLength={200}
                value={reason}
                onChange={(event) => {
                  setReason(event.target.value);
                  setErrors((e) => ({ ...e, reason: undefined }));
                }}
                className={textareaClass}
                {...fieldAria("cancel-reason", { error: errors.reason })}
              />
              <FieldNotes id="cancel-reason" error={errors.reason} />
            </div>
          </fieldset>

          <FrozenLine
            frozen={frozen}
            busy={busy}
            lostAsk={lostAsk}
            close={close}
            keepOpen={() => setLostAsk(false)}
            retry={() => pending.current !== null && void send(pending.current)}
            closeAfterLost={() => onClose(true)}
            closeWarning={CLOSE_WARNING}
          />
          {formError !== null && (
            <p ref={noteRef} tabIndex={-1} role="alert" className={box}>
              {formError}
            </p>
          )}
          {scanned !== null && (
            <p ref={scannedRef} role="alert" className={box}>
              {scanned}
            </p>
          )}
          {doubt && (
            <p role="alert" className={box}>
              Your first try may have been saved. Close and look at the bill before you do anything else.
            </p>
          )}

          <div className="flex flex-col gap-2.5 sm:flex-row">
            <button type="submit" aria-disabled={busy || frozen !== null} className={`${primaryButton} min-w-0 flex-1 aria-disabled:opacity-60`}>
              {busy && <Loader2 size={16} className="animate-spin" aria-hidden />}
              {consequence()}
            </button>
            {frozen === null && (
              <button type="button" onClick={close} disabled={busy} className={secondaryButton}>
                Keep the bill
              </button>
            )}
          </div>
        </form>
      )}
    </Modal>
  );
}
