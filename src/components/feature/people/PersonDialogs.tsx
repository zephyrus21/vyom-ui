"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { z } from "zod";
import { ActionDialog } from "@/components/feature/customers/PaymentForm.tsx";
import { onRefused, withoutKeys, type Errors } from "@/components/feature/settings/form.ts";
import { TextBox } from "@/components/feature/stock/TextBox.tsx";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { api } from "@/lib/api.ts";
import { assetNo } from "@/shared/asset-rules.ts";
import { payStart, rateNote, type PersonDetail } from "@/lib/staff.ts";
import { hasPermission } from "@/shared/permissions.ts";
import { money } from "@/shared/product-schemas.ts";
import type { StaffRow } from "@/shared/schemas.ts";
import type { personLeftResponse } from "@/shared/staff-schemas.ts";
import { todayIn } from "@/shared/stock-rules.ts";
import { parseRate, RateFields, rateValues } from "./RateFields.tsx";

type Props = { person: PersonDetail; onClose: () => void; onSaved: () => void; onStale: () => void };

// After a lost answer, a refusal that only says the first try went through.
export const savedAlready = (failure: { code: string; message: string }, afterLost: boolean) =>
  afterLost && (failure.code === "STAFF_CHANGED" || failure.message.endsWith("has not left.")) ? "This looks saved already. Close this and check." : undefined;

// What every one of these dialogs does with a refusal.
function useRefused(onStale: () => void) {
  const { refresh } = useSession();
  return {
    say: (failure: { code: string; message: string }, afterLost: boolean) =>
      savedAlready(failure, afterLost) ?? (failure.code === "STAFF_CHANGED" ? "This person was changed after you opened this. Close this and look." : undefined),
    onRefused: (failure: unknown) => {
      onStale();
      onRefused(failure, refresh);
    },
  };
}

function useToday() {
  return todayIn(useSession().me.shop.timezone);
}

// Pay from a day on. What was before keeps its days.
export function RateForm({ person, onClose, onSaved, onStale }: Props) {
  const { me } = useSession();
  const today = useToday();
  const rates = person.rates ?? [];
  const [startFrom] = useState(() => (rates.length === 0 ? payStart(person.firstDay, today) : today));
  const [from, setFrom] = useState(startFrom);
  const [start] = useState(() => rateValues(person.rate));
  const [values, setValues] = useState(start);
  const [errors, setErrors] = useState<Errors>({});
  const note = rateNote(rates, from, me.shop.currency);
  return (
    <ActionDialog
      title={rates.length === 0 ? "Set pay" : "Change pay"}
      method="PUT"
      path={`/people/${person.id}/rates`}
      check="the person"
      submit="Save pay"
      dirty={from !== startFrom || JSON.stringify(values) !== JSON.stringify(start)}
      draft={() => {
        const pay = parseRate(values);
        const found: Errors = { ...pay.errors, ...(from === "" && { from: "Choose the day it starts." }) };
        setErrors(found);
        const first = Object.keys(found)[0];
        if (first !== undefined) document.getElementById(`rate-${first}`)?.focus();
        return first === undefined ? { from, ...pay.rate! } : null;
      }}
      onClose={onClose}
      onSaved={onSaved}
      {...useRefused(onStale)}
    >
      <TextBox id="rate-from" label="From" type="date" value={from} frozen={false} onChange={(v) => (setFrom(v), setErrors((e) => withoutKeys(e, ["from"])))} error={errors.from} />
      {note !== null && <p className="text-[14px] text-ink-muted">{note}</p>}
      <RateFields values={values} set={(patch) => (setValues((v) => ({ ...v, ...patch })), setErrors((e) => withoutKeys(e, Object.keys(patch))))} errors={errors} />
    </ActionDialog>
  );
}

// What was open before Vyom, typed later or corrected. `seen` is what this form showed.
export function OpeningForm({ person, onClose, onSaved, onStale }: Props) {
  const today = useToday();
  const [was] = useState(person.opening ?? null);
  const [start] = useState(() => ({ due: was?.due ?? "", advance: was?.advance ?? "", onDate: was?.onDate ?? today }));
  const [values, setValues] = useState(start);
  const [errors, setErrors] = useState<Errors>({});
  const set = (key: keyof typeof start, value: string) => {
    setValues((v) => ({ ...v, [key]: value }));
    setErrors((e) => withoutKeys(e, [key]));
  };
  const box = (key: keyof typeof start, label: string, more: Record<string, unknown> = { inputMode: "decimal" }) => (
    <TextBox id={`opening-${key}`} label={label} autoComplete="off" value={values[key]} frozen={false} onChange={(v) => set(key, v)} error={errors[key]} {...more} />
  );
  return (
    <ActionDialog
      title="Open from before Vyom"
      method="PUT"
      path={`/people/${person.id}/opening`}
      check="the person"
      submit="Save"
      dirty={JSON.stringify(values) !== JSON.stringify(start)}
      draft={() => {
        const due = money.safeParse(values.due.trim() || "0");
        const advance = money.safeParse(values.advance.trim() || "0");
        const found: Errors = {
          ...(!due.success && { due: due.error.issues[0]!.message }),
          ...(!advance.success && { advance: advance.error.issues[0]!.message }),
          ...((values.onDate === "" || values.onDate > today) && { onDate: "Choose today or an earlier day." }),
        };
        setErrors(found);
        if (Object.keys(found).length > 0) return null;
        return { due: due.data!, advance: advance.data!, onDate: values.onDate, seen: was && { due: was.due, advance: was.advance } };
      }}
      onClose={onClose}
      onSaved={onSaved}
      {...useRefused(onStale)}
    >
      {box("due", "Pay still due")}
      {box("advance", "Advance to get back")}
      {box("onDate", "As of", { type: "date", max: today })}
    </ActionDialog>
  );
}

// `onSaved` is told what they still have: a reminder, after their last day is saved.
export function LeftForm({ person, onClose, onSaved, onStale }: Omit<Props, "onSaved"> & { onSaved: (said?: string) => void }) {
  const { me } = useSession();
  const today = useToday();
  const [start] = useState(() => person.lastDay ?? today);
  const [lastDay, setLastDay] = useState(start);
  const [error, setError] = useState<string>();
  // Whether their login is turned off, where this user may know it.
  const [login, setLogin] = useState<StaffRow | null>(null);
  const id = person.login?.id;
  const manages = hasPermission(me.user, "staff.manage");
  useEffect(() => {
    if (!id || !manages) return;
    api<StaffRow[]>("GET", "/staff").then(
      (rows) => setLogin(rows.find((r) => r.id === id) ?? null),
      () => {},
    );
  }, [id, manages]);
  return (
    // Nothing comes back (204) when they have nothing.
    <ActionDialog<z.infer<typeof personLeftResponse> | null>
      title={person.lastDay ? "Change last day" : `Mark ${person.name} as left`}
      path={`/people/${person.id}/left`}
      check="the person"
      submit={person.lastDay ? "Save" : "Mark as left"}
      dirty={lastDay !== start}
      draft={() => {
        if (lastDay !== "" && lastDay <= today) return { lastDay };
        setError("Choose today or an earlier day.");
        return null;
      }}
      onClose={onClose}
      onSaved={(answer) => {
        const has = answer?.stillHas.map((a) => `${assetNo(a.no)} ${a.name}`) ?? [];
        const back = hasPermission(me.user, "assets.assign") ? ` Take ${has.length === 1 ? "it" : "them"} back in Assets.` : "";
        onSaved(has.length === 0 ? undefined : `${person.name} still has ${has.join(", ")}.${back}`);
      }}
      {...useRefused(onStale)}
    >
      <TextBox id="person-lastDay" label="Last day" type="date" max={today} value={lastDay} frozen={false} onChange={(v) => (setLastDay(v), setError(undefined))} error={error} />
      {person.login && !login?.archivedAt && (
        <p className="text-[14px] text-ink [overflow-wrap:anywhere]">
          {login ? `Their login ${person.login.userId} still works. ` : `This does not turn off their login ${person.login.userId}. `}
          <Link href="/settings?tab=staff" className="font-medium underline">
            Logins and roles
          </Link>
        </p>
      )}
    </ActionDialog>
  );
}

export function BackForm({ person, onClose, onSaved, onStale }: Props) {
  const today = useToday();
  const [firstDay, setFirstDay] = useState(today);
  const [error, setError] = useState<string>();
  return (
    <ActionDialog
      title={`${person.name} came back`}
      path={`/people/${person.id}/back`}
      check="the person"
      submit="Save"
      dirty={firstDay !== today}
      draft={() => {
        if (firstDay !== "") return { firstDay };
        setError("Choose a day.");
        return null;
      }}
      onClose={onClose}
      onSaved={onSaved}
      {...useRefused(onStale)}
    >
      <TextBox id="person-backDay" label="First day back" type="date" value={firstDay} frozen={false} onChange={(v) => (setFirstDay(v), setError(undefined))} error={error} />
    </ActionDialog>
  );
}

// Removes a pay, or (without `from`) the person.
export function RemoveDialog({ person, from, onClose, onSaved, onStale }: Props & { from?: string }) {
  return (
    <ActionDialog
      title={from ? "Remove this pay?" : `Delete ${person.name}?`}
      method="DELETE"
      path={from ? `/people/${person.id}/rates/${from}` : `/people/${person.id}`}
      gone
      check="the person"
      submit={from ? "Remove" : "Delete"}
      dirty={false}
      draft={() => undefined}
      onClose={onClose}
      onSaved={onSaved}
      {...useRefused(onStale)}
    >
      <p className="text-[14px] text-ink-muted">{from ? "The days it covered are worked out by the pay before it, if there is one." : "Only someone with no attendance or pay records can be deleted."}</p>
    </ActionDialog>
  );
}
