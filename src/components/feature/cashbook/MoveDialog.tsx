"use client";

import { useState } from "react";
import type { z } from "zod";
import { labelClass, FieldNotes, fieldAria, selectClass } from "@/components/feature/settings/Field.tsx";
import { withoutKeys, type Errors } from "@/components/feature/settings/form.ts";
import { TextBox } from "@/components/feature/stock/TextBox.tsx";
import { ActionDialog, typedAmount } from "@/components/feature/customers/PaymentForm.tsx";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { useBranch } from "@/lib/branch-store.ts";
import { useGet, useHere, useWhen } from "@/lib/cashbook.ts";
import { firstDay } from "@/lib/expense-form.ts";
import { toast } from "@/lib/ui-store.ts";
import { moveBody, type banksResponse } from "@/shared/cashbook-schemas.ts";
import { hasPermission } from "@/shared/permissions.ts";
import { formatMoney } from "@/shared/decimal.ts";
import { CashQuestion } from "./CashQuestion.tsx";
import { dateProblem, HereLoading, type Written } from "./MoneyDialog.tsx";

// A place in the lists: "d:<branch>" for a drawer, "a:<account>" for a bank account.
const placeOf = (value: string) => (value.startsWith("d:") ? { branchId: value.slice(2) } : { accountId: value.slice(2) });

// Money from one place to another: this drawer, another of the person's drawers, a bank account.
export function MoveDialog({ onClose, onSaved, onRefused }: { onClose: () => void; onSaved: (written: Written) => void; onRefused: () => void }) {
  const { here, error, reload } = useHere();
  const { me } = useSession();
  const branchId = useBranch((state) => state.activeBranchId)!;
  const mine = `d:${branchId}`;
  const [from, setFrom] = useState(mine);
  const [to, setTo] = useState<string | null>(null);
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const whens = { from: useWhen(reload), to: useWhen(reload) };
  const [errors, setErrors] = useState<Errors>({});
  const forget = (key: string) => setErrors((e) => withoutKeys(e, [key]));

  const accounts = here?.accounts.filter((a) => !a.archived) ?? [];
  // A put-away account that got money again can still be emptied; only who may see balances is told which.
  const banks = useGet<z.infer<typeof banksResponse>>(hasPermission(me.user, "cashbook.bank") ? "/cashbook/banks" : null);
  const putAway = banks.data?.accounts.filter((a) => a.archived) ?? [];
  const places: [string, string][] = [
    [mine, "Drawer"],
    ...me.branches.filter((b) => b.id !== branchId).map((b): [string, string] => [`d:${b.id}`, `Drawer of ${b.name}`]),
    ...accounts.map((a): [string, string] => [`a:${a.id}`, a.name]),
    ...putAway.map((a): [string, string] => [`a:${a.id}`, `${a.name} (put away)`]),
  ];
  const target = to ?? (accounts[0] ? `a:${accounts[0].id}` : "");
  const day = date ?? here?.today ?? "";
  // This drawer's last count is known; another's is not, so it is always asked.
  const sides = (["from", "to"] as const)
    .map((side) => ({ side, value: side === "from" ? from : target }))
    .filter(({ value }) => value.startsWith("d:") && !(value === mine && (here === null || here.lastCountAt === null)));
  const countOf = (value: string) => (value === mine ? (here?.lastCountAt ?? null) : null);
  const moved = (side: "from" | "to", value: string) => whens[side].value(day, countOf(value), me.shop.timezone);

  const draft = () => {
    const problems: Errors = {};
    if (target === "") problems.to = "Choose where it goes.";
    else if (target === from) problems.to = "Choose two different places.";
    const typed = typedAmount(amount);
    if (typed.problem) problems.amount = typed.problem;
    const wrong = dateProblem(day, here!.today);
    if (wrong) problems.date = wrong;
    if (sides.some(({ side, value }) => moved(side, value) === null)) problems.cash = "Say when the cash moved.";
    setErrors(problems);
    if (problems.cash && Object.keys(problems).length === 1) return null;
    const first = ["to", "amount", "date"].find((key) => problems[key]);
    if (first) {
      document.getElementById(`move-${first}`)?.focus();
      return null;
    }
    const body = {
      from: placeOf(from),
      to: placeOf(target),
      amount: formatMoney(typed.paise!),
      date: day,
      note: note.trim(),
      ...Object.fromEntries(sides.map(({ side, value }) => [side === "from" ? "cashFrom" : "cashTo", moved(side, value)])),
    };
    const parsed = moveBody.safeParse({ requestKey: crypto.randomUUID(), ...body });
    if (!parsed.success) return (setErrors({ amount: parsed.error.issues[0]!.message }), null);
    // This drawer's last count as the form showed it: a later one makes the server ask.
    return { ...body, ...((from === mine || target === mine) && { lastCountAt: here!.lastCountAt }) };
  };

  const select = (id: string, label: string, value: string, choose: (v: string) => void, problem?: string) => (
    <div className="min-w-0">
      <label htmlFor={id} className={labelClass}>
        {label}
      </label>
      <select id={id} value={value} onChange={(event) => choose(event.target.value)} className={selectClass} {...fieldAria(id, { error: problem })}>
        {value === "" && <option value="">Choose…</option>}
        {places.map(([v, text]) => (
          <option key={v} value={v}>
            {text}
          </option>
        ))}
      </select>
      <FieldNotes id={id} error={problem} />
    </div>
  );
  const nameOf = (value: string) => (value === mine ? "this drawer" : `the drawer of ${me.branches.find((b) => `d:${b.id}` === value)?.name}`);

  return (
    <ActionDialog<Written>
      title="Move money"
      path="/cashbook/moves"
      keyed
      submit={here === null ? null : "Move"}
      check="the cash book"
      dirty={amount !== "" || note !== "" || from !== mine || to !== null || date !== null}
      draft={draft}
      onClose={onClose}
      onRefused={(failure) => {
        // Which drawer was counted is not said: both are asked again.
        const again = [whens.from.refused(failure), whens.to.refused(failure)].some(Boolean);
        if (!again) onRefused();
      }}
      onSaved={(written) => {
        if (!written?.lines) throw new Error("no lines");
        toast("Money moved", "success");
        onSaved(written);
      }}
    >
      {here === null && <HereLoading error={error} onRetry={reload} />}
      {select("move-from", "From", from, (v) => (setFrom(v), forget("to")))}
      {select("move-to", "To", target, (v) => (setTo(v), forget("to")), errors.to)}
      <TextBox
        id="move-amount"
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
      <TextBox
        id="move-date"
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
      <TextBox id="move-note" label="Note (optional)" maxLength={200} autoComplete="off" value={note} frozen={false} onChange={setNote} />
      {sides.map(({ side, value }) => (
        <CashQuestion
          key={side}
          kind="late"
          lastCountAt={countOf(value)}
          legend={sides.length > 1 || value !== mine ? `When did the cash ${side === "from" ? "leave" : "reach"} ${nameOf(value)}?` : undefined}
          value={moved(side, value)}
          onChange={(next) => {
            whens[side].pick(next);
            forget("cash");
          }}
        />
      ))}
      <FieldNotes id="move-cash" error={errors.cash} />
    </ActionDialog>
  );
}
