"use client";

// Everything that changes a customer or their account, other than receiving a payment.
import { useState } from "react";
import { CashQuestion } from "@/components/feature/cashbook/CashQuestion.tsx";
import { secondaryButton, labelClass } from "@/components/feature/settings/Field.tsx";
import { changedFields, fieldErrors, useSavedForm, withoutKeys, type Errors } from "@/components/feature/settings/form.ts";
import { selectClass, TextBox } from "@/components/feature/stock/TextBox.tsx";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { api, type ApiError } from "@/lib/api.ts";
import { MONTHS, monthDayProblem, monthDayText, monthDayValue, pointsText, useLoyalty } from "@/lib/loyalty.ts";
import { phoneOf } from "@/lib/payment.ts";
import { dayText, money } from "@/lib/receipt-text.ts";
import { toast } from "@/lib/ui-store.ts";
import { customerCreateBody, customerPatchBody, debtWriteOffBody, openingBody, refundBody, reverseBody } from "@/shared/customer-schemas.ts";
import { formatMoney, parseMoney } from "@/shared/decimal.ts";
import { GST_STATES, stateText } from "@/shared/gst-states.ts";
import { todayIn } from "@/shared/stock-rules.ts";
import { ActionDialog, MethodChoice, nameOf, owesText, paiseOf, typedAmount, type Person } from "./PaymentForm.tsx";

export type MoneyAction = "writeOff" | "refund" | "opening";
// `loyalty`: left out while the shop's loyalty is off.
export type Details = {
  id: string;
  name: string;
  phone: string;
  gstin: string;
  stateCode: string;
  address: string;
  note: string;
  version: number;
  loyalty?: { points: number; birthday: string | null; anniversary: string | null };
};

const will = (balance: bigint, currency: string) => (balance > 0n ? `will owe ${money(formatMoney(balance), currency)}` : balance === 0n ? "will owe nothing" : `will have ${money(formatMoney(-balance), currency)} held by the shop`);
// The schema's checks, without the key the dialog adds.
const unkeyed = <T extends { requestKey: string }>({ requestKey, ...body }: T) => (void requestKey, body);
const KEY = "00000000-0000-4000-8000-000000000000";

const WORDS = {
  writeOff: { title: "Let go udhaar", path: "write-offs" },
  refund: { title: "Hand back money", path: "refunds" },
  opening: { title: "Old balance", path: "opening" },
};

// Write-off, handing back and the opening balance: an amount, then a question that names it and the balance after.
export function MoneyForm({ action, person, onClose, onDone }: { action: MoneyAction; person: Person; onClose: () => void; onDone: () => void }) {
  const { me } = useSession();
  const currency = me.shop.currency;
  const today = todayIn(me.shop.timezone);
  const balance = paiseOf(person.balance);
  // The most that can be typed, when there is a most.
  const most = action === "writeOff" ? balance : action === "refund" ? -balance : null;
  const [start] = useState(() => (action === "refund" && balance < 0n ? formatMoney(-balance) : ""));
  const [amount, setAmount] = useState(start);
  const [reason, setReason] = useState("");
  const [date, setDate] = useState(today);
  const [method, setMethod] = useState<"cash" | "upi" | "card">("cash");
  const [errors, setErrors] = useState<Errors>({});

  const typed = typedAmount(amount);
  const shown = money(formatMoney(typed.paise ?? 0n), currency);
  const after = balance + (action === "writeOff" ? -(typed.paise ?? 0n) : (typed.paise ?? 0n));
  const who = nameOf(person);
  const confirm = {
    writeOff: `Let go ${shown} of what ${who} owes? They ${will(after, currency)}. You can undo this from the account.`,
    refund: `Hand back ${shown} to ${who}? The shop ${after < 0n ? `will still hold ${money(formatMoney(-after), currency)} for them` : "will hold nothing for them"}. This can't be undone.`,
    opening: `Add ${shown} that ${who} has owed since ${dayText(date || today)}? They ${will(after, currency)}. You can undo this from the account.`,
  }[action];
  const submit = { writeOff: `Let go ${shown}`, refund: `Hand back ${shown}`, opening: `Add ${shown}` }[action];
  const change = (set: (text: string) => void, key: string) => (text: string) => {
    set(text);
    setErrors((e) => withoutKeys(e, [key]));
  };

  const draft = () => {
    const problems: Errors = {};
    if (typed.problem) problems.amount = typed.problem;
    else if (most !== null && typed.paise! > most) {
      const limit = money(formatMoney(most > 0n ? most : 0n), currency);
      problems.amount = action === "refund" ? `The shop holds only ${limit} of this customer's money.` : `Only ${limit} is owed. Enter that or less.`;
    }
    if (action === "opening" && date > today) problems.date = "The date can't be in the future.";
    const base = { requestKey: KEY, amount };
    const parsed =
      action === "writeOff" ? debtWriteOffBody.safeParse({ ...base, reason }) : action === "refund" ? refundBody.safeParse({ ...base, method }) : openingBody.safeParse({ ...base, date });
    if (!parsed.success) for (const [key, message] of Object.entries(fieldErrors(parsed.error))) problems[key] ??= message;
    setErrors(problems);
    return Object.keys(problems).length === 0 && parsed.success ? unkeyed(parsed.data) : null;
  };

  return (
    <ActionDialog
      title={`${WORDS[action].title} · ${who}`}
      path={`/customers/${person.id}/${WORDS[action].path}`}
      keyed
      submit={submit}
      confirm={confirm}
      draft={draft}
      dirty={amount !== start || reason !== "" || date !== today}
      onClose={onClose}
      onRefused={onDone}
      onSaved={() => {
        toast({ writeOff: `${shown} let go`, refund: `${shown} handed back`, opening: `${shown} added` }[action], "success");
        onDone();
        onClose();
      }}
    >
      <p className="text-[15px] font-bold text-ink [overflow-wrap:anywhere]">{owesText(balance, currency)}</p>
      <TextBox id="money-amount" label="Amount" inputMode="decimal" autoComplete="off" value={amount} frozen={false} onChange={change(setAmount, "amount")} error={errors.amount} />
      {action === "writeOff" && <TextBox id="money-reason" label="Reason" maxLength={200} autoComplete="off" value={reason} frozen={false} onChange={change(setReason, "reason")} error={errors.reason} />}
      {action === "opening" && <TextBox id="money-date" label="Owed since" type="date" max={today} value={date} frozen={false} onChange={change(setDate, "date")} error={errors.date} />}
      {action === "refund" && <MethodChoice legend="Given back by" value={method} onChange={setMethod} />}
    </ActionDialog>
  );
}

// `left` is what can still be undone of an entry, and `amount` the entry's own signed amount, which gives the direction.
export function UndoForm({ person, entry, what, onClose, onDone }: { person: Person; entry: { id: string; amount: string; reversible: string }; what: string; onClose: () => void; onDone: () => void }) {
  const { me } = useSession();
  const currency = me.shop.currency;
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string>();
  // Set when the API asks what happened to the cash: a count already covered it.
  const [asked, setAsked] = useState<{ lastCountAt: string | null } | null>(null);
  const [cashBack, setCashBack] = useState<"now" | "wrong" | null>(null);
  const [unanswered, setUnanswered] = useState(false);
  const left = parseMoney(entry.reversible);
  const after = paiseOf(person.balance) + (entry.amount.startsWith("-") ? left : -left);
  const shown = money(entry.reversible, currency);
  return (
    <ActionDialog
      title={`Undo · ${nameOf(person)}`}
      path={`/customers/${person.id}/entries/${entry.id}/reverse`}
      keyed
      submit={`Undo ${shown}`}
      confirm={`Undo the ${what} of ${shown}? ${nameOf(person)} ${will(after, currency)}. The account keeps both.`}
      draft={() => {
        if (asked && cashBack === null) return (setUnanswered(true), null);
        const parsed = reverseBody.safeParse({ requestKey: KEY, reason, ...(asked && { cashBack }) });
        if (parsed.success) return unkeyed(parsed.data);
        setError(fieldErrors(parsed.error).reason);
        return null;
      }}
      dirty={reason !== "" || cashBack !== null}
      onClose={onClose}
      onRefused={(failure) => {
        if (failure.code === "CASH_QUESTION") setAsked({ lastCountAt: (failure.details?.lastCountAt as string | undefined) ?? null });
        else onDone();
      }}
      say={(failure) => (failure.code === "CASH_QUESTION" ? "The drawer was counted after this was recorded. Answer the question above, then continue." : undefined)}
      onSaved={() => {
        toast(`${shown} undone`, "success");
        onDone();
        onClose();
      }}
    >
      <TextBox
        id="undo-reason"
        label="Reason"
        maxLength={200}
        autoComplete="off"
        value={reason}
        frozen={false}
        onChange={(text) => {
          setReason(text);
          setError(undefined);
        }}
        error={error}
      />
      {asked !== null && (
        <CashQuestion
          kind="undo"
          lastCountAt={asked.lastCountAt}
          value={cashBack}
          onChange={(value) => {
            setCashBack(value);
            setUnanswered(false);
          }}
        />
      )}
      {unanswered && (
        <p role="alert" className="text-[13px] font-semibold text-ink">
          Say whether the cash was handed over now.
        </p>
      )}
    </ActionDialog>
  );
}

export function LimitForm({ person, limit, onClose, onDone }: { person: Person; limit: string | null; onClose: () => void; onDone: () => void }) {
  const { me } = useSession();
  const currency = me.shop.currency;
  const [some, setSome] = useState(limit !== null);
  const [amount, setAmount] = useState(limit ?? "");
  const [error, setError] = useState<string>();
  const typed = typedAmount(amount);
  // A limit of nothing is allowed: no new udhaar at all.
  const zero = /^\s*0+(\.0{1,2})?\s*$/.test(amount);
  const value = zero ? "0.00" : typed.paise === undefined ? null : formatMoney(typed.paise);
  const shown = money(value ?? "0", currency);
  const who = nameOf(person);
  const radio = (id: string, label: string, checked: boolean, on: () => void) => (
    <label className="flex min-h-11 items-center gap-3 text-[15px] font-bold text-ink">
      <input type="radio" id={id} name="limit" checked={checked} onChange={on} className="!h-5 !w-5 shrink-0 accent-primary" />
      {label}
    </label>
  );
  return (
    <ActionDialog
      title={`Udhaar limit · ${who}`}
      method="PUT"
      path={`/customers/${person.id}/limit`}
      submit={some ? `Set limit ${shown}` : "Remove the limit"}
      confirm={some ? `Set the udhaar limit of ${who} to ${shown}?` : `Remove the udhaar limit of ${who}? Any amount can then be put on udhaar.`}
      draft={() => {
        if (some && value === null) {
          setError(typed.problem);
          return null;
        }
        return { limit: some ? value : null };
      }}
      dirty={some !== (limit !== null) || (some && amount !== (limit ?? ""))}
      onClose={onClose}
      onRefused={onDone}
      onSaved={() => {
        toast("Limit saved", "success");
        onDone();
        onClose();
      }}
    >
      <p className="text-[14px] text-ink-muted">A limit only stops new udhaar. It does not change what is already owed.</p>
      <div>
        {radio("limit-none", "No limit", !some, () => setSome(false))}
        {radio("limit-some", "Up to an amount", some, () => setSome(true))}
      </div>
      {some && (
        <TextBox
          id="limit-amount"
          label="Limit amount"
          inputMode="decimal"
          autoComplete="off"
          value={amount}
          frozen={false}
          onChange={(text) => {
            setAmount(text);
            setError(undefined);
          }}
          error={error}
        />
      )}
    </ActionDialog>
  );
}

export function DeleteForm({ person, points = 0, onClose, onDone, onDeleted }: { person: Person; points?: number; onClose: () => void; onDone: () => void; onDeleted: () => void }) {
  return (
    <ActionDialog
      title={`Delete ${nameOf(person)}?`}
      method="DELETE"
      path={`/customers/${person.id}`}
      submit="Delete customer"
      draft={() => undefined}
      dirty={false}
      gone
      onClose={onClose}
      onRefused={onDone}
      onSaved={() => {
        toast("Customer deleted", "success");
        onDeleted();
      }}
    >
      <p className="text-[14px] text-ink-muted">{"Their name and phone number are removed from Customers. Bills keep the name. This can't be undone."}</p>
      {points > 0 && <p className="text-[15px] font-bold text-ink">{`Their ${pointsText(points)} will be lost.`}</p>}
    </ActionDialog>
  );
}

// A date is "month-day" here, with "-" for none, so that half of one can be held while it is chosen.
const BLANK = { phone: "", name: "", gstin: "", stateCode: "", address: "", note: "", birthday: "-", anniversary: "-" };
const LABEL: Record<keyof typeof BLANK, string> = { phone: "Phone number", name: "Name", gstin: "GSTIN", stateCode: "State", address: "Address", note: "Note", birthday: "Birthday", anniversary: "Anniversary" };
const DATES = ["birthday", "anniversary"] as const;
const isDate = (key: string): key is (typeof DATES)[number] => (DATES as readonly string[]).includes(key);
const valuesOf = (d: Details) =>
  Object.fromEntries(FIELDS.map((key) => [key, isDate(key) ? (d.loyalty?.[key] ?? "-") : d[key]])) as typeof BLANK;
const FIELDS = Object.keys(BLANK) as (keyof typeof BLANK)[];

// Adding a customer, or changing one. After a version conflict the stored details are shown, untouched fields follow
// them and typed ones stay.
export function CustomerForm({ stored, onClose, onSaved, onOpen }: { stored?: Details; onClose: () => void; onSaved: (id: string) => void; onOpen: (id: string) => void }) {
  // A birthday and an anniversary are asked only while the shop's loyalty is on. A stored customer's answer says so itself.
  const rates = useLoyalty(!stored);
  const dates = stored ? stored.loyalty !== undefined : rates !== null;
  const [base, setBase] = useState(stored);
  const saved = base ? valuesOf(base) : BLANK;
  const form = useSavedForm(saved);
  const [errors, setErrors] = useState<Errors>({});
  const [conflict, setConflict] = useState<Details | null>(null);
  // Who has the number that was typed.
  const [other, setOther] = useState<string | null>(null);
  const changes = changedFields(saved, form.values);

  const set = (key: keyof typeof BLANK) => (text: string) => {
    form.set({ [key]: text });
    setErrors((e) => withoutKeys(e, [key]));
    if (key === "phone") setOther(null);
  };
  const refused = (error: ApiError) => {
    if (error.code === "CUSTOMER_PHONE_TAKEN") {
      const phone = phoneOf(form.values.phone);
      api<{ customer: { id: string } | null }>("POST", "/customers/lookup", { phone }).then(
        (answer) => setOther(answer.customer && answer.customer.id !== base?.id ? answer.customer.id : null),
        () => {},
      );
    }
    if (error.code === "CUSTOMER_CHANGED" && base) {
      api<Details>("GET", `/customers/${base.id}`).then(
        (now) => {
          setBase(now);
          setConflict(now);
        },
        () => {},
      );
    }
  };
  const draft = () => {
    if (base && Object.keys(changes).length === 0) {
      onClose();
      return null;
    }
    const typed: Record<string, unknown> = base
      ? { version: base.version, ...changes }
      : Object.fromEntries(FIELDS.filter((k) => k === "phone" || form.values[k].trim() !== BLANK[k]).map((k) => [k, form.values[k]]));
    const wrong: Errors = {};
    for (const key of DATES) {
      if (typed[key] === undefined) continue;
      const problem = monthDayProblem(typed[key] as string);
      if (problem !== null) wrong[key] = problem;
      else typed[key] = monthDayValue(typed[key] as string);
    }
    if (Object.keys(wrong).length > 0) {
      setErrors(wrong);
      return null;
    }
    const parsed = (base ? customerPatchBody : customerCreateBody).safeParse(typed);
    if (parsed.success) return parsed.data;
    setErrors(fieldErrors(parsed.error));
    return null;
  };

  // Two plain lists: a phone turns each into its own picker.
  const dateFields = (key: (typeof DATES)[number]) => {
    const [month, day] = form.values[key].split("-") as [string, string];
    const part = (label: string, value: string, choose: (v: string) => void, options: [string, string][]) => (
      <div className="min-w-0 flex-1">
        <label htmlFor={`customer-${key}-${label}`} className={labelClass}>
          {`${LABEL[key]} ${label}`}
        </label>
        <select id={`customer-${key}-${label}`} value={value} onChange={(event) => choose(event.target.value)} className={selectClass} aria-invalid={errors[key] ? true : undefined}>
          <option value="">—</option>
          {options.map(([v, text]) => (
            <option key={v} value={v}>
              {text}
            </option>
          ))}
        </select>
      </div>
    );
    return (
      <div className="min-w-0">
        <div className="flex gap-2">
          {part("day", day, (v) => set(key)(`${month}-${v}`), Array.from({ length: 31 }, (_, i) => [String(i + 1).padStart(2, "0"), String(i + 1)]))}
          {part("month", month, (v) => set(key)(`${v}-${day}`), MONTHS.map((name, i) => [String(i + 1).padStart(2, "0"), name]))}
        </div>
        {errors[key] && (
          <p role="alert" className="mt-1.5 text-[13px] font-semibold text-ink">
            {errors[key]}
          </p>
        )}
      </div>
    );
  };
  const shown = (key: keyof typeof BLANK, value: string) =>
    isDate(key) ? (value === "-" ? "" : monthDayText(value)) : key === "stateCode" ? stateText(value) : value;

  const box = (key: Exclude<keyof typeof BLANK, "stateCode" | "birthday" | "anniversary">, props: Record<string, unknown>) => (
    <TextBox id={`customer-${key}`} label={LABEL[key]} autoComplete="off" value={form.values[key]} frozen={false} onChange={set(key)} error={errors[key]} {...props} />
  );
  return (
    <ActionDialog<{ id: string } | null>
      title={stored ? `Edit ${nameOf(stored)}` : "Add customer"}
      method={stored ? "PATCH" : "POST"}
      path={stored ? `/customers/${stored.id}` : "/customers"}
      submit="Save"
      draft={draft}
      dirty={Object.keys(changes).length > 0}
      onClose={onClose}
      onRefused={refused}
      say={(error) => (error.code === "CUSTOMER_CHANGED" ? "This customer was changed by someone else. Check what is stored now, then save again." : undefined)}
      onSaved={(answer) => {
        toast("Customer saved", "success");
        onSaved(stored?.id ?? answer!.id);
      }}
    >
      {conflict !== null && (
        <div className="rounded-xl border border-line bg-surface px-3.5 py-2.5 text-[14px] text-ink [overflow-wrap:anywhere]">
          <p className="font-bold">Stored now</p>
          {FIELDS.filter((key) => dates || !isDate(key)).map((key) => (
            <p key={key}>{`${LABEL[key]}: ${shown(key, valuesOf(conflict)[key]) || "—"}`}</p>
          ))}
        </div>
      )}
      {box("phone", { inputMode: "tel" })}
      {other !== null && (
        <button type="button" onClick={() => onOpen(other)} className={`${secondaryButton} w-full`}>
          Open that customer
        </button>
      )}
      {box("name", { maxLength: 80 })}
      {box("address", { maxLength: 300 })}
      {box("gstin", { maxLength: 15, autoCapitalize: "characters", spellCheck: false })}
      <div className="min-w-0">
        <label htmlFor="customer-state" className={labelClass}>
          State
        </label>
        <select id="customer-state" value={form.values.stateCode} onChange={(event) => set("stateCode")(event.target.value)} className={selectClass} aria-invalid={errors.stateCode ? true : undefined}>
          <option value="">Not set</option>
          {GST_STATES.map(([code]) => (
            <option key={code} value={code}>
              {stateText(code)}
            </option>
          ))}
        </select>
        {errors.stateCode && (
          <p role="alert" className="mt-1.5 text-[13px] font-semibold text-ink">
            {errors.stateCode}
          </p>
        )}
      </div>
      {dates && DATES.map((key) => <div key={key}>{dateFields(key)}</div>)}
      {box("note", { maxLength: 200 })}
    </ActionDialog>
  );
}
