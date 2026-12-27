"use client";

import { useEffect, useState } from "react";
import type { z } from "zod";
import { ActionDialog } from "@/components/feature/customers/PaymentForm.tsx";
import { FieldNotes, fieldAria, labelClass, selectClass, textareaClass } from "@/components/feature/settings/Field.tsx";
import { fieldErrors, onRefused, withoutKeys, type Errors } from "@/components/feature/settings/form.ts";
import { RetryNotice } from "@/components/feature/stock/RetryNotice.tsx";
import { TextBox } from "@/components/feature/stock/TextBox.tsx";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { api, messageOf } from "@/lib/api.ts";
import { payStart, type PersonDetail } from "@/lib/staff.ts";
import { hasPermission } from "@/shared/permissions.ts";
import { money } from "@/shared/product-schemas.ts";
import { personCreateBody, type personLoginsResponse } from "@/shared/staff-schemas.ts";
import { todayIn } from "@/shared/stock-rules.ts";
import { savedAlready } from "./PersonDialogs.tsx";
import { parseRate, RateFields, rateValues } from "./RateFields.tsx";

type Login = z.infer<typeof personLoginsResponse>["logins"][number];

// A new person, or (with `editing`) one put right.
export function PersonForm({
  editing,
  onClose,
  onSaved,
  onStale,
}: {
  editing?: PersonDetail;
  onClose: () => void;
  onSaved: (id: string, warning?: string) => void;
  onStale?: () => void;
}) {
  const { me, refresh } = useSession();
  const today = todayIn(me.shop.timezone);
  const may = (key: "salary.view" | "salary.edit") => hasPermission(me.user, key);
  const setsPay = !editing && may("salary.view") && may("salary.edit");
  // On one's own record, login and days stay as they are.
  const theirs = editing?.mayTouchPay ?? true;
  const [start] = useState(() => ({
    name: editing?.name ?? "",
    phone: editing?.phone ?? "",
    branchId: editing?.branchId ?? (me.branches.length === 1 ? me.branches[0]!.id : ""),
    note: editing?.note ?? "",
    appUserId: editing?.login?.id ?? "",
    firstDay: editing?.firstDay ?? today,
  }));
  const [values, setValues] = useState(start);
  const [rate, setRate] = useState(rateValues);
  // Null: not typed.
  const [payFrom, setPayFrom] = useState<string | null>(null);
  const [open, setOpen] = useState({ due: "", advance: "" });
  const [errors, setErrors] = useState<Errors>({});
  const [logins, setLogins] = useState<Login[] | null>(null);
  const [loginsError, setLoginsError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!theirs) return;
    api<{ logins: Login[] }>("GET", "/people/logins").then(
      (read) => (setLogins(read.logins), setLoginsError(null)),
      (failed: unknown) => setLoginsError(messageOf(failed)),
    );
  }, [theirs, attempt]);

  const branches = me.branches.map((b) => ({ id: b.id, name: b.name }));
  if (editing && !branches.some((b) => b.id === editing.branchId)) branches.push({ id: editing.branchId, name: editing.branchName });
  // The one they have is no longer offered by the API, so it is added here.
  const offered = [...(editing?.login ? [editing.login] : []), ...(logins ?? [])];

  const set = (key: keyof typeof start, value: string) => {
    setValues((v) => ({ ...v, [key]: value }));
    setErrors((e) => withoutKeys(e, [key]));
  };
  const chooseLogin = (id: string) => {
    const login = logins?.find((l) => l.id === id);
    const branch = login?.branchIds.find((b) => branches.some((x) => x.id === b));
    setValues((v) => ({ ...v, appUserId: id, name: v.name.trim() || (login?.name ?? v.name), branchId: v.branchId || (branch ?? "") }));
    setErrors((e) => withoutKeys(e, ["name", "branchId"]));
  };
  const box = (key: "name" | "phone" | "firstDay", label: string, more: Record<string, unknown> = {}) => (
    <TextBox id={`person-${key}`} label={label} autoComplete="off" value={values[key]} frozen={false} onChange={(v) => set(key, v)} error={errors[key]} {...more} />
  );
  const paying = setsPay && rate.amount.trim() !== "";
  // A first day that is today or later is where pay starts; there is nothing to ask.
  const countsFrom = values.firstDay < today ? (payFrom ?? payStart(values.firstDay, today)) : values.firstDay;

  const draft = () => {
    const parsed = personCreateBody
      .pick({ name: true, phone: true, branchId: true, note: true, firstDay: true })
      .safeParse({ name: values.name, phone: values.phone, branchId: values.branchId, note: values.note, firstDay: values.firstDay });
    const found: Errors = parsed.success ? {} : fieldErrors(parsed.error);
    if (found.branchId) found.branchId = "Choose a branch.";
    const pay = paying ? parseRate(rate) : undefined;
    if (pay?.errors) Object.assign(found, pay.errors);
    let opening: { due: string; advance: string; onDate: string } | undefined;
    if (setsPay && (open.due.trim() !== "" || open.advance.trim() !== "")) {
      const due = money.safeParse(open.due.trim() || "0");
      const advance = money.safeParse(open.advance.trim() || "0");
      if (!due.success) found.due = due.error.issues[0]!.message;
      if (!advance.success) found.advance = advance.error.issues[0]!.message;
      if (due.success && advance.success) opening = { due: due.data, advance: advance.data, onDate: today };
    }
    setErrors(found);
    const first = Object.keys(found)[0];
    if (first !== undefined || !parsed.success) {
      const where = first === "due" || first === "advance" ? `person-${first}` : first === "amount" || first === "daysOff" ? `rate-${first}` : `person-${first}`;
      const field = document.getElementById(where);
      field?.closest("details")?.setAttribute("open", "");
      field?.focus();
      return null;
    }
    const appUserId = values.appUserId || null;
    if (!editing) {
      const from = countsFrom !== values.firstDay ? countsFrom : undefined;
      return { ...parsed.data, ...(appUserId && { appUserId }), ...(pay?.rate && { rate: { ...(from && { from }), ...pay.rate } }), ...(opening && { opening }) };
    }
    // Only what was changed, so nothing else is written over or refused.
    const changed = Object.fromEntries(Object.entries(parsed.data).filter(([key, v]) => v !== start[key as keyof typeof start]));
    return { version: editing.version, ...changed, ...(values.appUserId !== start.appUserId && { appUserId }) };
  };

  return (
    <ActionDialog<{ id?: string; warning?: string }>
      title={editing ? "Change person" : "Add person"}
      method={editing ? "PATCH" : "POST"}
      path={editing ? `/people/${editing.id}` : "/people"}
      keyed={!editing}
      check="the people"
      submit={editing ? "Save" : "Add person"}
      dirty={JSON.stringify(values) !== JSON.stringify(start) || rate.amount !== "" || open.due !== "" || open.advance !== ""}
      draft={draft}
      onClose={onClose}
      say={(failure, afterLost) => savedAlready(failure, afterLost) ?? ((failure.code as string) === "STAFF_CHANGED" ? "This person was changed by someone else. Close this and look." : undefined)}
      onRefused={(failure) => {
        onStale?.();
        onRefused(failure, refresh);
      }}
      onSaved={(answer) => {
        const id = editing?.id ?? answer?.id;
        if (!id) throw new Error("no person");
        onSaved(id, answer?.warning);
      }}
    >
      {theirs && (
        <div className="min-w-0">
          {(offered.length > 0 || logins === null) && (
            <>
              <label htmlFor="person-login" className={labelClass}>
                Login (optional)
              </label>
              <select id="person-login" value={values.appUserId} onChange={(e) => chooseLogin(e.target.value)} className={selectClass}>
                <option value="">No login</option>
                {offered.map((l) => (
                  <option key={l.id} value={l.id}>{`${l.name} (${l.userId})`}</option>
                ))}
              </select>
            </>
          )}
          {loginsError !== null && <RetryNotice message={loginsError} onRetry={() => setAttempt((n) => n + 1)} />}
        </div>
      )}
      {box("name", "Name", { maxLength: 80 })}
      {box("phone", "Phone (optional)", { type: "tel", inputMode: "tel" })}
      <div className="min-w-0">
        <label htmlFor="person-branchId" className={labelClass}>
          Branch
        </label>
        <select id="person-branchId" value={values.branchId} onChange={(e) => set("branchId", e.target.value)} className={selectClass} {...fieldAria("person-branchId", { error: errors.branchId })}>
          <option value="">Choose a branch</option>
          {branches.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name}
            </option>
          ))}
        </select>
        <FieldNotes id="person-branchId" error={errors.branchId} />
      </div>
      {theirs && box("firstDay", "First day", { type: "date" })}
      <div className="min-w-0">
        <label htmlFor="person-note" className={labelClass}>
          Note (optional)
        </label>
        <textarea id="person-note" rows={2} maxLength={200} value={values.note} onChange={(e) => set("note", e.target.value)} className={textareaClass} />
      </div>
      {setsPay && (
        <>
          <RateFields values={rate} set={(patch) => (setRate((r) => ({ ...r, ...patch })), setErrors((e) => withoutKeys(e, Object.keys(patch))))} errors={errors} optional />
          {paying && values.firstDay !== "" && values.firstDay < today && (
            <TextBox
              id="person-payFrom"
              label="Pay counts from"
              type="date"
              value={countsFrom}
              hint="Days before this are left out of pay."
              frozen={false}
              onChange={setPayFrom}
              error={errors.payFrom}
            />
          )}
          <details>
            <summary className="flex min-h-11 cursor-pointer items-center text-[14px] font-medium text-ink-muted">Open from before Vyom</summary>
            <div className="space-y-4 pt-2">
              <TextBox id="person-due" label="Pay still due" inputMode="decimal" autoComplete="off" value={open.due} frozen={false} onChange={(v) => (setOpen((o) => ({ ...o, due: v })), setErrors((e) => withoutKeys(e, ["due"])))} error={errors.due} />
              <TextBox id="person-advance" label="Advance to get back" inputMode="decimal" autoComplete="off" value={open.advance} frozen={false} onChange={(v) => (setOpen((o) => ({ ...o, advance: v })), setErrors((e) => withoutKeys(e, ["advance"])))} error={errors.advance} />
            </div>
          </details>
        </>
      )}
    </ActionDialog>
  );
}
