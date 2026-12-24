"use client";

import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { ActionDialog } from "@/components/feature/customers/PaymentForm.tsx";
import { labelClass, secondaryButton, textareaClass, fieldAria, FieldNotes } from "@/components/feature/settings/Field.tsx";
import { onRefused } from "@/components/feature/settings/form.ts";
import { RetryNotice } from "@/components/feature/stock/RetryNotice.tsx";
import { TextBox } from "@/components/feature/stock/TextBox.tsx";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { Modal } from "@/components/ui/Modal.tsx";
import { api, messageOf } from "@/lib/api.ts";
import { dayText, money } from "@/lib/receipt-text.ts";
import { billPointsOf, chosenOf, figuresOf, worthOf, type Picked } from "@/lib/return-form.ts";
import { returnPoints } from "@/shared/loyalty.ts";
import type { BillDetail } from "@/shared/billing-schemas.ts";
import { phoneInput } from "@/shared/customer-schemas.ts";
import { formatMoney } from "@/shared/decimal.ts";
import { hasPermission } from "@/shared/permissions.ts";
import type { ReturnBody, ReturnDetail, ReturnState } from "@/shared/return-schemas.ts";
import { ReturnLines } from "./ReturnLines.tsx";

type Way = "cash" | "upi" | "card";
type Give = "money" | "credit";
type Errors = { give?: string; method?: string; phone?: string; reason?: string; outside?: string; lines?: string };
export type ExchangeLines = { lineNo: number; qty: string; sellable: boolean }[];

const WAYS: [Way, string, string][] = [
  ["cash", "Cash", "in cash"],
  ["upi", "UPI", "by UPI"],
  ["card", "Card", "by card"],
];
const card = "space-y-1.5 rounded-xl border border-line bg-surface px-3.5 py-2.5 text-[14px] text-ink [overflow-wrap:anywhere]";
const radioRow = "flex min-h-11 cursor-pointer items-center gap-3 rounded-xl border border-line bg-panel px-3.5 py-2";
const radio = "!h-5 !w-5 shrink-0 accent-primary";

// Taking goods back from a bill. It shows the figures returnFigures and settle give for the state the API sent; the
// return is compared with them, so changed figures come back to be read again.
export function ReturnDialog({
  bill,
  onClose,
  onDone,
  onExchange,
}: {
  bill: BillDetail;
  onClose: () => void;
  onDone: (made: ReturnDetail) => void;
  // Opens the exchange with what was chosen, or says why it can't. Without it there is no Exchange button.
  onExchange?: (state: ReturnState, lines: ExchangeLines, reason: string, outsideRules: boolean) => string | null | void;
}) {
  const { me, refresh } = useSession();
  const currency = bill.seller.currency;
  const [state, setState] = useState<ReturnState | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [picked, setPicked] = useState<Picked>({});
  const [reason, setReason] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [wanted, setWanted] = useState<Give | null>(null);
  // A bill paid in one way only starts on that way.
  const [method, setMethod] = useState<Way | null>(() => (bill.payments.length === 1 ? (WAYS.find(([w]) => w === bill.payments[0]!.method)?.[0] ?? null) : null));
  const [phone, setPhone] = useState<string | null>(null);
  const [name, setName] = useState<string | null>(null);
  const [errors, setErrors] = useState<Errors>({});
  const [noExchange, setNoExchange] = useState<string | null>(null);

  useEffect(() => {
    let newest = true;
    api<ReturnState>("GET", `/bills/${bill.id}/return`).then(
      (read) => {
        if (!newest) return;
        setState(read);
        setLoadError(null);
      },
      (failed: unknown) => newest && setLoadError(messageOf(failed)),
    );
    return () => {
      newest = false;
    };
  }, [bill.id, attempt]);

  const title = `Return from ${bill.number}`;
  if (state === null) {
    return (
      <Modal title={title} onClose={onClose}>
        {loadError !== null ? (
          <RetryNotice
            message={loadError}
            onRetry={() => {
              setLoadError(null);
              setAttempt((n) => n + 1);
            }}
          />
        ) : (
          <p className="flex items-center gap-2 text-[14px] text-ink-muted">
            <Loader2 size={16} className="animate-spin" aria-hidden /> Loading…
          </p>
        )}
      </Modal>
    );
  }

  const { lines, problems } = chosenOf(state, picked);
  const worth = lines.length > 0 ? worthOf(state, lines) : null;
  // What this return does to the customer's points, said before it is saved.
  const points =
    state.loyalty && lines.length > 0
      ? returnPoints(figuresOf(state, []).bill, billPointsOf(state.loyalty), lines.map((l) => ({ index: state.lines.findIndex((x) => x.lineNo === l.lineNo), qty: l.thousandths })))
      : null;
  const { ways } = state;
  const sells = hasPermission(me.user, "bill.create");
  const marked = lines.filter((l) => !l.line.returnable).map((l) => l.line.name);
  const why = state.late
    ? `The time to return this ended on ${dayText(state.lastDay!)}.`
    : marked.length > 0
      ? `${marked.join(", ")} ${marked.length === 1 ? "is" : "are"} marked "Can't be returned".`
      : null;
  const mayPass = hasPermission(me.user, "bill.return_any");
  const barred = why !== null && !mayPass;
  const nothing = !ways.money && !ways.credit && !ways.exchange;
  const blocked = barred || (!ways.money && !ways.credit);
  const exchanges = ways.exchange && sells && onExchange !== undefined && !barred;

  const toGive = worth?.give ?? 0n;
  const amount = money(formatMoney(toGive), currency);
  const allowed: Give[] = [...(ways.money ? (["money"] as const) : []), ...(ways.credit ? (["credit"] as const) : [])];
  // With one possibility there is nothing to choose; with two, nothing is chosen beforehand.
  const give: Give | null = toGive === 0n ? null : allowed.length === 1 ? allowed[0]! : wanted !== null && allowed.includes(wanted) ? wanted : null;
  const needsPhone = give === "credit" && state.account !== "live";
  // A walk-in's typed name and number are on the bill. A deleted customer's are not offered again.
  const typedPhone = phone ?? (state.account === null ? state.customerPhone : "");
  const typedName = name ?? (state.account === null ? state.customerName : "");
  const way = WAYS.find(([w]) => w === method);

  const label =
    toGive > 0n
      ? give === "money"
        ? `Take back and give ${amount}${way ? ` ${way[2]}` : ""}`
        : give === "credit"
          ? `Take back and keep ${amount} as credit`
          : "Save return"
      : worth === null
        ? "Save return"
        : worth.lowered > 0n
          ? `Take back and lower udhaar by ${money(formatMoney(worth.lowered), currency)}`
          : "Take back";

  // What both a return and an exchange need: something chosen, and outside the rules a tick and a reason.
  const common = (): Errors => {
    const found: Errors = {};
    if (lines.length === 0 && Object.keys(problems).length === 0) found.lines = "Choose what comes back.";
    if (why !== null && !confirmed) found.outside = "Tick this to take it anyway.";
    if (why !== null && reason.trim() === "") found.reason = "Please give a reason.";
    return found;
  };
  // Shows what is wrong and goes to the first of it; true when there is nothing.
  const passes = (found: Errors) => {
    setErrors(found);
    const bad = Object.keys(problems)[0];
    const first =
      bad !== undefined
        ? `return-qty-${bad}`
        : found.lines
          ? `return-qty-${state.lines.find((l) => l.left !== "0")?.lineNo}`
          : found.give
            ? "return-give-money"
            : found.method
              ? "return-way-cash"
              : found.phone
                ? "return-phone"
                : found.outside
                  ? "return-outside"
                  : found.reason
                    ? "return-reason"
                    : null;
    if (first === null) return true;
    document.getElementById(first)?.focus();
    return false;
  };

  const sent = () => lines.map(({ lineNo, qty, sellable }) => ({ lineNo, qty, sellable }));
  const draft = (): Omit<ReturnBody, "requestKey"> | null => {
    const found = common();
    const number = needsPhone ? phoneInput.safeParse(typedPhone) : null;
    if (toGive > 0n && give === null) found.give = "Choose what happens to the money.";
    if (give === "money" && method === null) found.method = "Choose how you give the money back: cash, UPI or card.";
    if (number && !number.success) found.phone = typedPhone.trim() === "" ? "Type the phone number of the customer who keeps the credit." : number.error.issues[0]!.message;
    if (!passes(found) || worth === null) return null;
    return {
      lines: sent(),
      reason: reason.trim(),
      give,
      ...(give === "money" && { method: method! }),
      ...(number && { customer: { phone: number.data!, name: typedName.trim() } }),
      outsideRules: why !== null,
      seen: { value: formatMoney(worth.value), lowered: formatMoney(worth.lowered), give: formatMoney(worth.give), returns: state.returns.length },
    };
  };

  const clear = (key: keyof Errors) => setErrors((e) => ({ ...e, [key]: undefined }));
  const rupees = (paise: bigint) => money(formatMoney(paise), currency);

  return (
    <ActionDialog<ReturnDetail>
      title={title}
      path={`/bills/${bill.id}/returns`}
      keyed
      check="the bill"
      submit={blocked ? null : label}
      dirty={lines.length > 0 || reason !== ""}
      draft={draft}
      onClose={onClose}
      onSaved={(made) => {
        // Without its number it is not known what was saved: the form freezes, and Try again asks again.
        if (!made?.number) throw new Error("no return");
        onDone(made);
      }}
      onRefused={(failure) => {
        if ((failure.code === "RETURN_CHANGED" || failure.code === "RETURN_NOT_ALLOWED") && failure.details) setState(failure.details as unknown as ReturnState);
        else if (failure.code === "VALIDATION") setAttempt((n) => n + 1);
        else onRefused(failure, refresh);
      }}
    >
      {nothing && <p className={card}>{"This shop doesn't take returns."}</p>}
      {!nothing && !ways.money && !ways.credit && (
        <p className={card}>{`This shop takes goods back only in exchange for other goods.${sells ? "" : " Someone who makes bills can do the exchange."}`}</p>
      )}
      {state.lateForGst && (
        <p className="rounded-xl border border-line bg-warn-bg px-3.5 py-2.5 text-[14px] font-semibold text-ink">
          This invoice is too old for its tax to be lowered. Check with your accountant.
        </p>
      )}
      <ReturnLines
        lines={state.lines}
        picked={picked}
        onPick={(lineNo, pick) => {
          setPicked((all) => ({ ...all, [lineNo]: pick }));
          clear("lines");
        }}
      />
      {errors.lines && (
        <p role="alert" className="text-[14px] font-semibold text-danger">
          {errors.lines}
        </p>
      )}

      {worth !== null && (
        <div className={card} aria-live="polite">
          <p className="num text-[17px] font-extrabold">{`Worth ${rupees(worth.value)}`}</p>
          {worth.cut > 0n && <p>{`${rupees(worth.cut)} was let go when these goods were sold, so it is not part of that.`}</p>}
          {worth.lowered > 0n && <p className="font-semibold">{`Udhaar lowered by ${rupees(worth.lowered)}.`}</p>}
          {worth.lost > 0n && <p>{`${rupees(worth.lost)} was written off, so it is not given back. After this return that write-off can't be undone.`}</p>}
          {worth.covered > 0n && <p>{`${rupees(worth.covered)} pays off what the customer owes on other bills.`}</p>}
          {toGive === 0n && <p className="font-semibold">Nothing is handed out.</p>}
          {points !== null && points.back !== 0 && <p>{`Points used on the bill, given back: ${points.back}`}</p>}
          {points !== null && points.taken !== 0 && <p>{`Points taken back: ${points.taken}`}</p>}
        </div>
      )}

      {barred && (
        <p role="alert" className="rounded-xl border border-danger bg-danger-bg px-3.5 py-2.5 text-[14px] font-semibold text-ink [overflow-wrap:anywhere]">
          {`${why} Only someone who may return outside the rules can take it. Ask the owner.`}
        </p>
      )}
      {why !== null && !barred && (!blocked || exchanges) && (
        <div className="space-y-2 rounded-xl border border-line bg-warn-bg px-3.5 py-2.5 text-[14px] font-semibold text-ink [overflow-wrap:anywhere]">
          <p>{why}</p>
          <label className="flex min-h-11 cursor-pointer items-center gap-3">
            <input
              id="return-outside"
              type="checkbox"
              checked={confirmed}
              onChange={(event) => {
                setConfirmed(event.target.checked);
                clear("outside");
              }}
              className={radio}
              {...fieldAria("return-outside", { error: errors.outside })}
            />
            Take it back anyway
          </label>
          <FieldNotes id="return-outside" error={errors.outside} />
        </div>
      )}

      {exchanges && (
        <div className="space-y-2">
          <button
            type="button"
            onClick={() => {
              setNoExchange(null);
              if (passes(common())) setNoExchange(onExchange!(state, sent(), reason.trim(), why !== null) || null);
            }}
            className={`${secondaryButton} w-full`}
          >
            Exchange
          </button>
          {noExchange !== null && (
            <p role="alert" className="rounded-xl border border-danger bg-danger-bg px-3.5 py-2.5 text-[14px] font-semibold text-ink">
              {noExchange}
            </p>
          )}
        </div>
      )}

      {toGive > 0n && !blocked && (
        <fieldset className="space-y-2" aria-describedby={errors.give ? "return-give-error" : undefined}>
          <legend className={labelClass}>What happens to the money?</legend>
          {allowed.map((g) => (
            <label key={g} className={radioRow}>
              <input
                id={`return-give-${g}`}
                type="radio"
                name="give"
                className={radio}
                checked={give === g}
                onChange={() => {
                  setWanted(g);
                  clear("give");
                }}
              />
              <span className="min-w-0 text-[15px] font-bold text-ink [overflow-wrap:anywhere]">{g === "money" ? `Give ${amount} back` : `Keep ${amount} as credit`}</span>
            </label>
          ))}
          <FieldNotes id="return-give" error={errors.give} />
        </fieldset>
      )}
      {give === "money" && !blocked && (
        <fieldset className="space-y-1.5" aria-describedby={errors.method ? "return-way-error" : undefined}>
          <legend className={labelClass}>Give it back by</legend>
          <div className="grid grid-cols-3 gap-2">
            {WAYS.map(([value, text]) => (
              <label key={value} className="flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-xl border border-line bg-panel px-2 text-[14px] font-bold text-ink">
                <input
                  id={`return-way-${value}`}
                  type="radio"
                  name="way"
                  className={radio}
                  checked={method === value}
                  onChange={() => {
                    setMethod(value);
                    clear("method");
                  }}
                />
                {text}
              </label>
            ))}
          </div>
          <FieldNotes id="return-way" error={errors.method} />
        </fieldset>
      )}
      {needsPhone && !blocked && (
        <div className="space-y-3">
          <TextBox
            id="return-phone"
            label="Phone number"
            inputMode="tel"
            autoComplete="off"
            maxLength={20}
            value={typedPhone}
            frozen={false}
            onChange={(text) => {
              setPhone(text);
              clear("phone");
            }}
            error={errors.phone}
          />
          <TextBox id="return-name" label="Name (optional)" autoComplete="off" maxLength={80} value={typedName} frozen={false} onChange={setName} />
        </div>
      )}

      {!blocked || exchanges ? (
        <div className="min-w-0">
          <label htmlFor="return-reason" className={labelClass}>
            {why === null ? "Reason (optional)" : "Reason"}
          </label>
          <textarea
            id="return-reason"
            rows={2}
            maxLength={200}
            value={reason}
            onChange={(event) => {
              setReason(event.target.value);
              clear("reason");
            }}
            className={textareaClass}
            {...fieldAria("return-reason", { error: errors.reason })}
          />
          <FieldNotes id="return-reason" error={errors.reason} />
        </div>
      ) : null}
    </ActionDialog>
  );
}
