"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Loader2 } from "lucide-react";
import type { z } from "zod";
import { CashQuestion } from "@/components/feature/cashbook/CashQuestion.tsx";
import { PrintBar } from "@/components/feature/bills/PrintBar.tsx";
import { PaymentReceipt } from "@/components/feature/bills/Receipt.tsx";
import { dangerSubmit, FieldNotes, primaryButton, secondaryButton } from "@/components/feature/settings/Field.tsx";
import { withoutKeys, type Errors } from "@/components/feature/settings/form.ts";
import { FrozenLine, LOST } from "@/components/feature/stock/FrozenLine.tsx";
import { useNoScanForm } from "@/components/feature/stock/scanKeys.ts";
import { TextBox } from "@/components/feature/stock/TextBox.tsx";
import { RetryNotice } from "@/components/feature/stock/RetryNotice.tsx";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { Modal } from "@/components/ui/Modal.tsx";
import { ApiError, api, messageOf, sessionHasEnded } from "@/lib/api.ts";
import { useBranch } from "@/lib/branch-store.ts";
import { useHere, useWhen } from "@/lib/cashbook.ts";
import { METHOD_KEY, lastMethod } from "@/lib/payment.ts";
import { money, type PaymentEntry } from "@/lib/receipt-text.ts";
import { lostAnswer } from "@/lib/stock-form.ts";
import { toast } from "@/lib/ui-store.ts";
import { paymentBody, type receiptResponse } from "@/shared/customer-schemas.ts";
import { formatMoney, parseMoney } from "@/shared/decimal.ts";
import { positiveMoney } from "@/shared/product-schemas.ts";

export type Person = { id: string; name: string; phone: string; balance: string };
type Method = "cash" | "upi" | "card";
const METHODS: [Method, string][] = [
  ["cash", "Cash"],
  ["upi", "UPI"],
  ["card", "Card"],
];
const wrap = "[overflow-wrap:anywhere]";
export const alertBox = `rounded-xl border border-danger bg-danger-bg px-3.5 py-2.5 text-[14px] font-semibold text-ink ${wrap}`;

/** A balance, signed decimal text, as paise. */
export const paiseOf = (balance: string): bigint => (balance.startsWith("-") ? -parseMoney(balance.slice(1)) : parseMoney(balance));
/** Never a negative debt: below zero the shop holds the customer's money. */
export function owesText(balance: bigint, currency: string): string {
  if (balance === 0n) return "Owes nothing";
  const amount = money(formatMoney(balance < 0n ? -balance : balance), currency);
  return balance < 0n ? `Shop holds ${amount} for them` : `Owes ${amount}`;
}
export const nameOf = (c: { name: string; phone: string }) => c.name || c.phone;

/** A typed amount in paise, or what is wrong with it. */
export function typedAmount(text: string): { paise: bigint; problem?: never } | { problem: string; paise?: never } {
  const parsed = positiveMoney.safeParse(text);
  return parsed.success ? { paise: parseMoney(parsed.data) } : { problem: parsed.error.issues[0]!.message };
}

// Refusals the API gives only after it has looked for the request's key, so an earlier try was not saved.
const AFTER_KEY_CHECK = ["VALIDATION", "NOT_FOUND", "RETURN_CHANGED", "RETURN_NOT_ALLOWED", "CASH_QUESTION", "MORE_THAN_DUE", "BIG_ADVANCE", "PAY_CHANGED", "MONTH_NOT_OVER", "ASSET_CHANGED", "PURCHASE_CHANGED", "PURCHASE_SAME_BILL"];
const UNSURE = (label: string) => `The connection dropped, so this may or may not have been saved. Press ${label} again to make sure.`;
const lostClose = (check: string) => `Your last try may have gone through. Close and check ${check} before you enter it again.`;

// A dialog that changes something on the server: one press sends once.
// With `keyed` (money), a lost or BUSY answer freezes it: Try again sends the same key and body, and closing asks first.
// Without it the request is safe to repeat, so the form stays free. With `confirm`, a question comes before anything is sent.
export function ActionDialog<T>({
  title,
  method = "POST",
  path,
  request,
  keyed = false,
  submit,
  confirm,
  draft,
  dirty,
  unsaved = "Close without saving? Your changes will be lost.",
  onClose,
  onSaved,
  onRefused,
  say,
  gone = false,
  danger = gone,
  check = "the account",
  children,
}: {
  title: string;
  method?: "POST" | "PUT" | "PATCH" | "DELETE";
  path: string;
  // Sends the body itself where one call of `path` is not enough. It must be safe to run again with the same body.
  request?: (body: object | undefined) => Promise<T>;
  keyed?: boolean;
  // The button that sends. With `confirm`, the form's own button says Continue and this one sends. null: nothing can be
  // sent, and only Cancel is left.
  submit: string | null;
  confirm?: string;
  // What to send, without the key; null when the form has a problem (which the caller shows).
  draft: () => object | null | undefined;
  dirty: boolean;
  // The question before closing, where part of what is on screen is saved already.
  unsaved?: string;
  onClose: () => void;
  onSaved: (answer: T) => void;
  // The API said no: what is on screen may be out of date.
  onRefused?: (error: ApiError) => void;
  // Other words for a refusal, where the API's don't fit what is on screen. `afterLost`: an earlier answer was lost.
  say?: (error: ApiError, afterLost: boolean) => string | undefined;
  // A delete: after a lost answer, NOT_FOUND on the repeat means an earlier try went through, so it counts as saved.
  gone?: boolean;
  // Deletes or cancels something: its button is red.
  danger?: boolean;
  // What to look at when it is not known whether this was saved.
  check?: string;
  children?: ReactNode;
}) {
  const activeBranchId = useBranch((state) => state.activeBranchId);
  const [openedBranch] = useState(activeBranchId);
  const [busy, setBusy] = useState(false);
  const [frozen, setFrozen] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [doubt, setDoubt] = useState(false);
  const [asking, setAsking] = useState<null | "unsaved" | "lost">(null);
  // The body waiting for its confirmation.
  const [waiting, setWaiting] = useState<{ body: object | undefined; text: string } | null>(null);
  const pending = useRef<object | undefined>(undefined);
  const inFlight = useRef(false);
  const maybeSaved = useRef(false);
  const lostBefore = useRef(false);
  const questionRef = useRef<HTMLParagraphElement>(null);
  const errorRef = useRef<HTMLParagraphElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const [scanned, setScanned] = useState<string | null>(null);
  const scannedRef = useRef<HTMLParagraphElement>(null);
  useNoScanForm(formRef, busy, setScanned);
  useEffect(() => {
    if (scanned !== null) scannedRef.current?.scrollIntoView?.({ block: "nearest" });
  }, [scanned]);

  // What the dialog shows belongs to the branch it was opened in.
  useEffect(() => {
    if (activeBranchId === openedBranch) return;
    // A request that may have gone through must not be called unsaved.
    const unsure = inFlight.current || pending.current !== undefined && maybeSaved.current;
    toast(unsure ? `Branch changed. Check ${check} before you enter it again.` : "Branch changed. Please start again.", unsure ? "error" : "info");
    onClose();
  }, [activeBranchId, openedBranch, onClose, check]);

  const atRisk = busy || frozen !== null;
  useEffect(() => {
    if (!atRisk) return;
    const warn = (event: BeforeUnloadEvent) => {
      if (!sessionHasEnded()) event.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [atRisk]);

  // The question takes the focus, so that a second Enter or click answers nothing.
  useEffect(() => {
    if (waiting !== null) questionRef.current?.focus();
  }, [waiting]);
  useEffect(() => {
    if (error !== null) errorRef.current?.scrollIntoView?.({ block: "nearest" });
  }, [error]);

  const send = async (body: object | undefined) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    setScanned(null);
    setAsking(null);
    try {
      onSaved(await (request ? request(body) : api<T>(method, path, body)));
    } catch (failure) {
      const busyAnswer = failure instanceof ApiError && failure.code === "BUSY";
      if (keyed && (lostAnswer(failure) || busyAnswer || !(failure instanceof ApiError))) {
        maybeSaved.current = true;
        setFrozen(busyAnswer ? failure.message : LOST);
      } else {
        setFrozen(null);
        setWaiting(null);
        if (lostAnswer(failure)) {
          lostBefore.current = true;
          setError(UNSURE(submit!));
        } else if (gone && lostBefore.current && failure instanceof ApiError && failure.code === "NOT_FOUND") {
          onSaved(undefined as T);
        } else {
          // The server's words for a closed branch speak of stock.
          const closed = failure instanceof ApiError && failure.code === "BRANCH_CLOSED" ? "This branch is closed. Open it first." : undefined;
          setError(closed || (failure instanceof ApiError && say?.(failure, lostBefore.current)) || messageOf(failure));
          if (failure instanceof ApiError) {
            if (maybeSaved.current && !AFTER_KEY_CHECK.includes(failure.code)) setDoubt(true);
            onRefused?.(failure);
          }
        }
      }
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };

  const start = () => {
    if (inFlight.current || frozen !== null) return;
    const made = draft();
    if (made === null) return;
    const body = keyed ? { requestKey: crypto.randomUUID(), ...made } : made;
    pending.current = body;
    maybeSaved.current = false;
    if (confirm !== undefined) {
      setError(null);
      setWaiting({ body, text: confirm });
    } else void send(body);
  };

  const requestClose = () => {
    if (inFlight.current) return;
    if (frozen !== null) setAsking("lost");
    else if (dirty) setAsking("unsaved");
    else onClose();
  };

  const primary = `${danger ? dangerSubmit : primaryButton} min-w-0 flex-1 aria-disabled:opacity-60`;
  return (
    <Modal title={title} onClose={requestClose} busy={busy}>
      <form
        ref={formRef}
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (waiting === null) start();
        }}
        className="space-y-4"
      >
        <fieldset disabled={busy || frozen !== null} hidden={waiting !== null} className="min-w-0 space-y-4 border-0 p-0">
          {children}
        </fieldset>
        {waiting !== null && (
          <p ref={questionRef} tabIndex={-1} className={`text-[15px] font-medium text-ink focus:outline-none ${wrap}`}>
            {waiting.text}
          </p>
        )}
        <FrozenLine
          frozen={frozen}
          busy={busy}
          lostAsk={asking === "lost"}
          close={requestClose}
          keepOpen={() => setAsking(null)}
          retry={() => void send(pending.current)}
          closeAfterLost={onClose}
          closeWarning={lostClose(check)}
        />
        {error !== null && (
          <p ref={errorRef} role="alert" className={alertBox}>
            {error}
          </p>
        )}
        {doubt && (
          <p role="alert" className={alertBox}>
            {`Your first try may have been saved. Check ${check} before you enter it again.`}
          </p>
        )}
        {scanned !== null && (
          <p ref={scannedRef} role="alert" className={alertBox}>
            {scanned}
          </p>
        )}
        {asking === "unsaved" && (
          <div className="space-y-3 rounded-xl border border-line bg-surface p-3.5">
            <p role="alert" className="text-[14px] font-semibold text-ink">
              {unsaved}
            </p>
            <div className="flex gap-2.5">
              <button autoFocus type="button" onClick={() => setAsking(null)} className={`${secondaryButton} flex-1`}>
                Keep editing
              </button>
              <button type="button" onClick={onClose} className={`${primaryButton} flex-1`}>
                Close without saving
              </button>
            </div>
          </div>
        )}
        {frozen === null && (
          <div className="flex gap-2.5 pt-1">
            {waiting === null ? (
              <>
                {submit !== null && (
                  <button key="save" type="submit" aria-disabled={busy} className={primary}>
                    {busy && <Loader2 size={16} className="animate-spin" aria-hidden />}
                    {confirm !== undefined ? "Continue" : submit}
                  </button>
                )}
                <button type="button" onClick={requestClose} disabled={busy} className={`${secondaryButton} flex-1`}>
                  Cancel
                </button>
              </>
            ) : (
              // Back stands where Continue was, so a double click goes nowhere.
              <>
                <button type="button" onClick={() => !busy && setWaiting(null)} aria-disabled={busy} className={`${secondaryButton} flex-1 aria-disabled:opacity-60`}>
                  Back
                </button>
                <button key="confirm" type="button" onClick={() => void send(waiting.body)} aria-disabled={busy} className={primary}>
                  {busy && <Loader2 size={16} className="animate-spin" aria-hidden />}
                  {submit}
                </button>
              </>
            )}
          </div>
        )}
      </form>
    </Modal>
  );
}

export function MethodChoice({ legend, value, onChange }: { legend: string; value: Method; onChange: (method: Method) => void }) {
  return (
    <fieldset className="min-w-0 border-0 p-0">
      <legend className="mb-2 text-[15px] font-semibold text-ink">{legend}</legend>
      <div className="flex flex-wrap gap-2">
        {METHODS.map(([method, label]) => (
          <label key={method} className="flex min-h-11 flex-1 items-center gap-2 rounded-xl border border-line bg-panel px-3 text-[15px] font-medium text-ink">
            <input type="radio" id={`pay-${method}`} name="pay-method" checked={value === method} onChange={() => onChange(method)} className="!h-5 !w-5 shrink-0 accent-primary-ink" />
            {label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

// Receiving udhaar: the whole balance is suggested and any smaller amount can be typed. After a save, the receipt.
export function PaymentForm({ person, onClose, onDone }: { person: Person; onClose: () => void; onDone: () => void }) {
  const { me } = useSession();
  const currency = me.shop.currency;
  const owed = paiseOf(person.balance);
  const [suggested] = useState(() => formatMoney(owed > 0n ? owed : 0n));
  const [amount, setAmount] = useState(suggested);
  const [first] = useState(() => lastMethod() as Method);
  const [method, setMethod] = useState<Method>(first);
  const [errors, setErrors] = useState<Errors>({});
  const [done, setDone] = useState<z.infer<typeof receiptResponse> | null>(null);
  // Cash taken before the drawer's last count is already in what was counted. Asked only where that can be.
  const { here, error: hereError, reload } = useHere(method === "cash");
  const lastCountAt = method === "cash" ? (here?.lastCountAt ?? null) : null;
  const when = useWhen(reload);
  const taken = lastCountAt === null ? null : when.value(here!.today, lastCountAt, me.shop.timezone);

  const typed = typedAmount(amount);
  const tooMuch = `Only ${money(formatMoney(owed > 0n ? owed : 0n), currency)} is owed. Enter that or less.`;
  // Over the balance, the one message is the error (the amount owed), not a hint as well.
  const after = typed.paise === undefined || typed.paise > owed ? undefined : `Will still owe ${money(formatMoney(owed - typed.paise), currency)}`;

  if (done !== null) return <Received entry={done} name={nameOf(person)} onClose={onClose} />;
  return (
    <ActionDialog<PaymentEntry>
      title={`Receive udhaar · ${nameOf(person)}`}
      path={`/customers/${person.id}/payments`}
      keyed
      submit="Receive"
      dirty={amount !== suggested || method !== first || when.picked !== null}
      draft={() => {
        const problem = typed.problem ?? (typed.paise! > owed ? tooMuch : undefined);
        if (!problem && lastCountAt !== null && taken === null) {
          setErrors({ cash: "Say when the cash moved." });
          return null;
        }
        if (problem) {
          setErrors({ amount: problem });
          document.getElementById("pay-amount")?.focus();
          return null;
        }
        // The checks above passed, so the schema only tidies the amount.
        return {
          amount: paymentBody.shape.amount.parse(amount),
          method,
          ...(lastCountAt !== null && (taken === "before" || when.again) && { cash: taken }),
          // The drawer's last count as the form showed it: a later one makes the server ask.
          ...(method === "cash" && here !== null && { lastCountAt: here.lastCountAt }),
        };
      }}
      onClose={onClose}
      onRefused={(failure) => {
        if (!when.refused(failure)) onDone();
      }}
      // The server's words, with the amount as the screen writes it (its own amount has no sign).
      say={(failure) => {
        const owedText = /^Only ([0-9]+(?:\.[0-9]{1,2})?) is owed/.exec(failure.message);
        return owedText ? `Only ${money(formatMoney(parseMoney(owedText[1]!)), currency)} is owed. Enter that or less.` : undefined;
      }}
      onSaved={(entry) => {
        // Without a receipt it is not known what was saved: the form freezes, and Try again asks again.
        if (!entry?.receiptNo) throw new Error("no receipt");
        try {
          localStorage.setItem(METHOD_KEY, entry.method);
        } catch {
          // Not remembered; cash next time.
        }
        setDone(entry);
        onDone();
      }}
    >
      <p className={`text-[15px] font-medium text-ink ${wrap}`}>{owesText(owed, currency)}</p>
      <TextBox
        id="pay-amount"
        label="Amount"
        inputMode="decimal"
        autoComplete="off"
        value={amount}
        frozen={false}
        onChange={(text) => {
          setAmount(text);
          setErrors((e) => withoutKeys(e, ["amount"]));
        }}
        hint={after}
        error={errors.amount}
      />
      <MethodChoice legend="Paid by" value={method} onChange={setMethod} />
      {method === "cash" && here === null && hereError !== null && <RetryNotice message={hereError} onRetry={reload} />}
      {lastCountAt !== null && (
        <details open={when.again || undefined}>
          <summary className="flex min-h-11 cursor-pointer items-center text-[14px] font-medium text-ink-muted">
            {taken === "before" ? "Taken before the last count: yes" : "Taken before the last count?"}
          </summary>
          <CashQuestion
            kind="late"
            lastCountAt={lastCountAt}
            value={taken}
            onChange={(value) => {
              when.pick(value);
              setErrors((e) => withoutKeys(e, ["cash"]));
            }}
          />
          <FieldNotes id="pay-cash-when" error={errors.cash} />
        </details>
      )}
    </ActionDialog>
  );
}

// The receipt of a payment just taken, or printed again.
export function ReceiptDialog({ title, entry, copy, cancelled, onClose, children }: { title: string; entry: PaymentEntry; copy?: boolean; cancelled?: boolean; onClose: () => void; children?: ReactNode }) {
  return (
    <Modal title={title} onClose={onClose}>
      <div className="space-y-4">
        {children}
        <div className="overflow-x-auto rounded-xl border border-line">
          <PaymentReceipt entry={entry} copy={copy} cancelled={cancelled} />
        </div>
        <PrintBar payment={entry} copy={copy} cancelled={cancelled} />
        <button type="button" onClick={onClose} className={`${secondaryButton} w-full`}>
          Done
        </button>
      </div>
    </Modal>
  );
}

function Received({ entry, name, onClose }: { entry: PaymentEntry; name: string; onClose: () => void }) {
  const summary = useRef<HTMLParagraphElement>(null);
  useEffect(() => summary.current?.focus(), []);
  const left = paiseOf(entry.balanceAfter);
  const still = left > 0n ? `still owes ${money(entry.balanceAfter, entry.shop.currency)}` : "owes nothing now";
  return (
    <ReceiptDialog title="Payment received" entry={entry} onClose={onClose}>
      <p ref={summary} tabIndex={-1} role="status" className={`text-[16px] font-semibold text-ink focus:outline-none ${wrap}`}>
        {`${money(entry.amount, entry.shop.currency)} received. ${name} ${still}.`}
      </p>
    </ReceiptDialog>
  );
}
