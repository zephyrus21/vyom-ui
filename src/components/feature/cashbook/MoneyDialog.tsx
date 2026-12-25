"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import type { z } from "zod";
import { labelClass, FieldNotes, fieldAria } from "@/components/feature/settings/Field.tsx";
import { fieldErrors, withoutKeys, type Errors } from "@/components/feature/settings/form.ts";
import { RetryNotice } from "@/components/feature/stock/RetryNotice.tsx";
import { selectClass, TextBox } from "@/components/feature/stock/TextBox.tsx";
import { ActionDialog, typedAmount } from "@/components/feature/customers/PaymentForm.tsx";
import { kindText, useHere, useWhen } from "@/lib/cashbook.ts";
import { firstDay } from "@/lib/expense-form.ts";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { toast } from "@/lib/ui-store.ts";
import { MONEY_IN_KINDS, moneyBody, moneyKind, type writtenResponse } from "@/shared/cashbook-schemas.ts";
import { DAYS_BACK } from "@/shared/cashbook.ts";
import { CashQuestion } from "./CashQuestion.tsx";

export type Written = z.infer<typeof writtenResponse>;

export const dateProblem = (date: string, today: string): string | undefined =>
  date > today ? "The date can't be in the future." : date === "" || date < firstDay(today) ? `Choose today or one of the ${DAYS_BACK} days before.` : undefined;

export function HereLoading({ error, onRetry }: { error: string | null; onRetry: () => void }) {
  return error !== null ? (
    <RetryNotice message={error} onRetry={onRetry} />
  ) : (
    <p className="flex items-center gap-2 text-[14px] text-ink-muted">
      <Loader2 size={16} className="animate-spin" aria-hidden /> Loading…
    </p>
  );
}

type Props = { onClose: () => void; onSaved: (written: Written) => void; onRefused: () => void };

export function MoneyDialog(props: Props) {
  const { here, error, reload } = useHere();
  const { me } = useSession();
  const [kind, setKind] = useState("");
  const [amount, setAmount] = useState("");
  const [account, setAccount] = useState("");
  const [date, setDate] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const when = useWhen(reload);
  const [errors, setErrors] = useState<Errors>({});
  const forget = (key: string) => setErrors((e) => withoutKeys(e, [key]));

  const day = date ?? here?.today ?? "";
  const asks = account === "" && here !== null && here.lastCountAt !== null;
  const moved = asks ? when.value(day, here.lastCountAt, me.shop.timezone) : null;

  const draft = () => {
    const h = here!;
    const problems: Errors = {};
    if (kind === "") problems.kind = "Choose what it is.";
    const typed = typedAmount(amount);
    if (typed.problem) problems.amount = typed.problem;
    const wrong = dateProblem(day, h.today);
    if (wrong) problems.date = wrong;
    if (kind === "other_in" && note.trim() === "") problems.note = "Write what the money is.";
    const body = { kind, amount, accountId: account || null, date: day, note: note.trim(), ...(asks && { cash: moved ?? undefined }) };
    if (asks && moved === null) problems.cash = "Say when the cash moved.";
    const parsed = moneyBody.safeParse({ requestKey: crypto.randomUUID(), ...body });
    if (!parsed.success) for (const [key, message] of Object.entries(fieldErrors(parsed.error))) problems[key] ??= message;
    setErrors(problems);
    const first = ["kind", "amount", "date", "note"].find((key) => problems[key]);
    if (first || problems.cash || !parsed.success) {
      if (first) document.getElementById(`money-${first}`)?.focus();
      return null;
    }
    // The drawer's last count as this form showed it: a later one makes the server ask.
    return { ...body, amount: parsed.data.amount, ...(account === "" && { lastCountAt: h.lastCountAt }) };
  };

  return (
    <ActionDialog<Written>
      title="Money in / out"
      path="/cashbook/money"
      keyed
      submit={here === null ? null : "Save"}
      check="the cash book"
      dirty={kind !== "" || amount !== "" || note !== "" || account !== "" || date !== null}
      draft={draft}
      onClose={props.onClose}
      onRefused={(failure) => {
        if (!when.refused(failure)) props.onRefused();
      }}
      onSaved={(written) => {
        if (!written?.lines) throw new Error("no lines");
        toast("Saved", "success");
        props.onSaved(written);
      }}
    >
      {here === null && <HereLoading error={error} onRetry={reload} />}
      <div className="min-w-0">
        <label htmlFor="money-kind" className={labelClass}>
          What is it?
        </label>
        <select
          id="money-kind"
          value={kind}
          onChange={(event) => {
            setKind(event.target.value);
            forget("kind");
          }}
          className={selectClass}
          {...fieldAria("money-kind", { error: errors.kind })}
        >
          <option value="">Choose…</option>
          {[true, false].map((into) => (
            <optgroup key={String(into)} label={into ? "Money in" : "Money out"}>
              {moneyKind.options
                .filter((k) => MONEY_IN_KINDS.includes(k) === into)
                .map((k) => (
                  <option key={k} value={k}>
                    {kindText(k, "0")}
                  </option>
                ))}
            </optgroup>
          ))}
        </select>
        <FieldNotes id="money-kind" error={errors.kind} />
      </div>
      <TextBox
        id="money-amount"
        label="Amount"
        inputMode="decimal"
        autoComplete="off"
        value={amount}
        frozen={false}
        onChange={(text) => {
          setAmount(text);
          forget("amount");
        }}
        error={errors.amount}
      />
      <div className="min-w-0">
        <label htmlFor="money-place" className={labelClass}>
          Where
        </label>
        <select id="money-place" value={account} onChange={(event) => setAccount(event.target.value)} className={selectClass}>
          <option value="">Drawer (cash)</option>
          {here?.accounts
            .filter((a) => !a.archived)
            .map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
        </select>
      </div>
      <TextBox
        id="money-date"
        label="Date"
        type="date"
        min={here ? firstDay(here.today) : undefined}
        max={here?.today}
        value={day}
        frozen={false}
        onChange={(text) => {
          setDate(text);
          forget("date");
        }}
        error={errors.date}
      />
      <TextBox
        id="money-note"
        label={kind === "other_in" ? "Note" : "Note (optional)"}
        maxLength={200}
        autoComplete="off"
        value={note}
        frozen={false}
        onChange={(text) => {
          setNote(text);
          forget("note");
        }}
        error={errors.note}
      />
      {asks && (
        <div>
          <CashQuestion
            kind="late"
            lastCountAt={here.lastCountAt}
            value={moved}
            onChange={(value) => {
              when.pick(value);
              forget("cash");
            }}
          />
          <FieldNotes id="money-cash" error={errors.cash} />
        </div>
      )}
    </ActionDialog>
  );
}
