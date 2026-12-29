"use client";

import { useState } from "react";
import { HereLoading } from "@/components/feature/cashbook/MoneyDialog.tsx";
import { ActionDialog } from "@/components/feature/customers/PaymentForm.tsx";
import { BELOW_ZERO, MonthsBox } from "@/components/feature/expenses/ExpenseForm.tsx";
import { DayField, PayFields, WhenQuestion, radio } from "@/components/feature/expenses/PayFields.tsx";
import { FieldNotes, fieldAria, labelClass, selectClass } from "@/components/feature/settings/Field.tsx";
import { onRefused } from "@/components/feature/settings/form.ts";
import { RetryNotice } from "@/components/feature/stock/RetryNotice.tsx";
import { TextBox } from "@/components/feature/stock/TextBox.tsx";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { api } from "@/lib/api.ts";
import { useBranch } from "@/lib/branch-store.ts";
import { useWhen } from "@/lib/cashbook.ts";
import { blankForm, createBody, firstDay, type ExpenseErrors, type ExpenseValues } from "@/lib/expense-form.ts";
import { assetNo } from "@/shared/asset-rules.ts";
import type { expenseCategoriesResponse } from "@/shared/expense-schemas.ts";
import { hasPermission } from "@/shared/permissions.ts";
import { todayIn } from "@/shared/stock-rules.ts";
import type { z } from "zod";
import { CONDITIONS, useHereOf, useNames, wrap, type AssetDetail, type AssetJob } from "./words.ts";

// "send": away for repair. "service": a service or contract done. "back": a job comes back. "cost": its cost, later.
export type JobKind = "send" | "service" | "back" | "cost";

const TITLES: Record<JobKind, string> = { send: "Send for repair", service: "Record service", back: "It's back", cost: "Add the cost" };

type Saved = { belowZero?: boolean } | undefined;

export function JobForm({
  asset,
  kind,
  job,
  onClose,
  onSaved,
  onStale,
}: {
  asset: AssetDetail;
  kind: JobKind;
  job?: AssetJob;
  onClose: () => void;
  onSaved: (notice: string | null) => void;
  onStale: () => void;
}) {
  const { me, refresh } = useSession();
  const { timezone } = me.shop;
  const today = todayIn(timezone);
  const active = useBranch((s) => s.activeBranchId);
  // Money belongs to the asset's own branch, which takes none from staff while it is closed.
  const branch = me.branches.find((b) => b.id === asset.branchId);
  const closed = branch !== undefined && !branch.isOpen && me.user.role !== "Owner";
  const here_ = branch !== undefined && !closed;
  const mayRecordCost = hasPermission(me.user, "expense.create");
  const withCost = kind !== "send" && mayRecordCost && here_;
  const canPay = hasPermission(me.user, "expense.pay");

  const costDay = job ? (job.backOn ?? job.sentOn) : today;
  const [day, setDay] = useState(kind === "cost" && costDay >= firstDay(today) ? costDay : today);
  const [type, setType] = useState("service");
  const [doneBy, setDoneBy] = useState("");
  const [problem, setProblem] = useState("");
  const [done, setDone] = useState("");
  const [nextService, setNextService] = useState("");
  const [condition, setCondition] = useState<string>(asset.condition ?? "");
  const [cost, setCost] = useState<ExpenseValues>(() => blankForm(today));
  const [errors, setErrors] = useState<ExpenseErrors & { day?: string }>({});
  const { names: categories, error: categoryError, reload: reloadCategories } = useNames<z.infer<typeof expenseCategoriesResponse>>(withCost ? "/expense-categories" : null, (a) => a.items.filter((c) => !c.archived));
  const spending = withCost && (kind === "cost" || cost.amount.trim() !== "" || cost.categoryId !== "");
  const { here, error: hereError, reload } = useHereOf(asset.branchId, withCost && (canPay || cost.taken));
  const when = useWhen(reload);
  const set = (patch: Partial<ExpenseValues>) => {
    setCost((c) => ({ ...c, ...patch }));
    setErrors({});
  };
  const paying = canPay || cost.taken;
  // The job has come back and that is saved: only its cost is left.
  const [returned, setReturned] = useState(false);
  // As it was opened: what differs from this was changed here.
  const [first] = useState(() => ({ day, condition, cost: JSON.stringify(cost) }));

  // The expense of this job, null with a problem in it, or undefined when there is no cost.
  const expense = () => {
    if (!spending) return undefined;
    if (paying && here === null) {
      setErrors({ cash: hereError === null ? "Still loading the drawer's details. Press Save again in a moment." : "The drawer's details could not be loaded. Press Try again above." });
      return null;
    }
    const payee = kind === "service" ? doneBy.trim() : (job?.doneBy ?? "");
    const made = createBody({ ...cost, costDate: day, payee }, { today, canPay, accounts: here?.accounts.filter((a) => !a.archived).length ?? 0, lastCountAt: here?.lastCountAt ?? null, timezone, when: here ? when.value(cost.date ?? day, here.lastCountAt, timezone) : null });
    setErrors(made.errors);
    return made.body ? { requestKey: crypto.randomUUID(), ...made.body } : null;
  };

  const draft = () => {
    const sent = job && kind === "back" ? job.sentOn : "";
    if (day === "" || day > today || day < sent) {
      setErrors({ day: "Choose a day, not in the future and not before it was sent." });
      return null;
    }
    const spent = expense();
    if (spent === null) return null;
    if (returned) return spent ? { expense: spent } : (onClose(), null);
    if (kind === "cost") {
      const { requestKey: _, ...body } = spent!;
      return body;
    }
    const after = { ...(condition !== "" && { condition }), ...(nextService !== "" && { nextService }) };
    if (kind === "back") return { backOn: day, done: done.trim(), ...after, ...(spent && { expense: spent }) };
    if (kind === "send") return { kind: "repair", sentOn: day, doneBy: doneBy.trim(), problem: problem.trim(), ...(condition !== "" && { condition }) };
    return { kind: type, sentOn: day, backOn: day, doneBy: doneBy.trim(), done: done.trim(), ...after, ...(spent && { expense: spent }) };
  };

  const path = kind === "cost" ? `/assets/jobs/${job!.id}/expense` : kind === "back" ? `/assets/jobs/${job!.id}` : `/assets/${asset.id}/jobs`;
  // A job that comes back is changed first; its cost is an expense of its own. Both keep their keys for another try.
  const request = async (body: object | undefined): Promise<Saved> => {
    if (kind !== "back") return api<Saved>("POST", path, body, asset.branchId);
    const { expense: spent, ...change } = body as { expense?: object };
    // Once saved it is not sent again: a later press has a new key, which the API would refuse.
    if (!returned) await api("PATCH", path, change);
    setReturned(true);
    return spent ? api<Saved>("POST", `${path}/expense`, spent, asset.branchId) : undefined;
  };

  return (
    <ActionDialog<Saved>
      title={`${TITLES[kind]} · ${assetNo(asset.no)}`}
      path={path}
      request={request}
      keyed
      check="the asset and the expenses"
      submit="Save"
      dirty={
        returned
          ? cost.amount !== ""
          : doneBy !== "" || problem !== "" || done !== "" || nextService !== "" || type !== "service" || day !== first.day || condition !== first.condition || JSON.stringify(cost) !== first.cost || when.picked !== null
      }
      unsaved={returned ? "Close without the cost? The return is saved." : undefined}
      draft={draft}
      onClose={onClose}
      onSaved={(answer) => onSaved(answer?.belowZero ? BELOW_ZERO : null)}
      onRefused={(failure) => {
        // The job may be saved and only its cost refused: read the asset again either way.
        onStale();
        if (!when.refused(failure)) onRefused(failure, refresh);
      }}
    >
      <p className={`text-[15px] font-semibold text-ink ${wrap}`}>{asset.name}</p>
      {kind === "service" && (
        <div className="min-w-0">
          <label htmlFor="job-kind" className={labelClass}>
            What was it?
          </label>
          <select id="job-kind" className={selectClass} value={type} onChange={(e) => setType(e.target.value)}>
            <option value="service">Service</option>
            <option value="contract">Yearly contract</option>
          </select>
        </div>
      )}
      {kind !== "cost" && !returned && (
        <>
          <DayField id="job-day" label={kind === "back" ? "Day it came back" : "Day"} value={day} today={today} min={job?.sentOn ?? ""} onChange={(v) => (setDay(v), setErrors({}))} error={errors.day} />
          {kind !== "back" && <TextBox id="job-by" label="Who does it (optional)" autoComplete="off" maxLength={80} value={doneBy} frozen={false} onChange={setDoneBy} />}
          {kind === "send" && <TextBox id="job-problem" label="What is wrong (optional)" autoComplete="off" maxLength={200} value={problem} frozen={false} onChange={setProblem} />}
          {kind !== "send" && <TextBox id="job-done" label="What was done (optional)" autoComplete="off" maxLength={200} value={done} frozen={false} onChange={setDone} />}
          <div className="min-w-0">
            <label htmlFor="job-condition" className={labelClass}>
              Condition
            </label>
            <select id="job-condition" className={selectClass} value={condition} onChange={(e) => setCondition(e.target.value)}>
              <option value="">Not said</option>
              {CONDITIONS.map(([v, text]) => (
                <option key={v} value={v}>
                  {text}
                </option>
              ))}
            </select>
          </div>
          {kind !== "send" && (
            <TextBox
              id="job-next"
              label="Next service (optional)"
              type="date"
              value={nextService}
              frozen={false}
              onChange={setNextService}
              hint={asset.serviceMonths !== null && (kind === "service" ? type === "service" : job?.kind === "service") ? `Left empty, it is ${asset.serviceMonths} months after this one.` : undefined}
            />
          )}
        </>
      )}
      {kind !== "send" && !here_ && (
        <p className={`text-[14px] text-ink-muted ${wrap}`}>{closed ? `The cost can be added once ${asset.branchName} is open.` : `The cost belongs to ${asset.branchName}, which you can't record money in.`}</p>
      )}
      {kind !== "send" && here_ && !mayRecordCost && <p className="text-[14px] text-ink-muted">Someone else can add the cost.</p>}
      {withCost && (
        <>
          {active !== asset.branchId && <p className={`text-[14px] font-medium text-ink ${wrap}`}>{`This cost is recorded in ${asset.branchName}.`}</p>}
          <TextBox id="job-cost" label={kind === "cost" ? "Cost" : "Cost (optional)"} inputMode="decimal" autoComplete="off" value={cost.amount} frozen={false} onChange={(amount) => set({ amount })} error={errors.amount} />
          {spending && (
            <>
              <div className="min-w-0">
                <label htmlFor="job-category" className={labelClass}>
                  What kind of expense?
                </label>
                <select id="job-category" className={selectClass} value={cost.categoryId} onChange={(e) => set({ categoryId: e.target.value })} {...fieldAria("job-category", { error: errors.categoryId })}>
                  <option value="">Choose</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
                <FieldNotes id="job-category" error={errors.categoryId} />
              </div>
              {categoryError !== null && <RetryNotice message={`Expense categories couldn't be loaded. ${categoryError}`} onRetry={reloadCategories} />}
              {kind === "cost" && <DayField id="job-cost-day" label="Day of the cost" value={day} today={today} min={firstDay(today)} onChange={(v) => (setDay(v), setErrors({}))} error={errors.costDate} />}
              {canPay ? (
                <PayFields values={cost} onChange={set} here={here} amount={cost.amount.trim()} error={errors.parts} />
              ) : (
                <label className="flex min-h-11 cursor-pointer items-center gap-3 text-[15px] font-medium text-ink">
                  <input type="checkbox" className={radio} checked={cost.taken} onChange={(e) => set({ taken: e.target.checked })} />
                  Already paid from the drawer
                </label>
              )}
              {paying && here === null && <HereLoading error={hereError} onRetry={reload} />}
              {paying && <DayField id="job-paid-day" label="Day it was paid" value={cost.date ?? day} today={today} min={firstDay(today)} onChange={(date) => set({ date })} error={errors.paidDate} />}
              {paying && <WhenQuestion values={canPay ? cost : { ...cost, way: "cash", split: null }} date={cost.date ?? day} here={here} when={when} />}
              <TextBox id="job-gst" label="GST in the amount (optional)" inputMode="decimal" autoComplete="off" value={cost.gst} frozen={false} onChange={(gst) => set({ gst })} error={errors.gst} />
              <MonthsBox value={cost.months} onChange={(months) => set({ months })} error={errors.months} />
              <FieldNotes id="job-cash" error={errors.cash ?? (kind !== "cost" ? errors.costDate : undefined)} />
            </>
          )}
        </>
      )}
      {returned && <p className="text-[14px] font-semibold text-ink">The return is saved. Only the cost is left to save.</p>}
    </ActionDialog>
  );
}
