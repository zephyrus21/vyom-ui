"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { HereLoading } from "@/components/feature/cashbook/MoneyDialog.tsx";
import { ActionDialog, alertBox } from "@/components/feature/customers/PaymentForm.tsx";
import { inputClass, labelClass, secondaryButton, FieldNotes, fieldAria, selectClass } from "@/components/feature/settings/Field.tsx";
import { onRefused, withoutKeys } from "@/components/feature/settings/form.ts";
import { RetryNotice } from "@/components/feature/stock/RetryNotice.tsx";
import { TextBox } from "@/components/feature/stock/TextBox.tsx";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { Modal } from "@/components/ui/Modal.tsx";
import { ApiError, api, messageOf } from "@/lib/api.ts";
import { useGet, useHere, useWhen } from "@/lib/cashbook.ts";
import { blankForm, createBody, firstDay, patchBody, type ExpenseErrors, type ExpenseValues } from "@/lib/expense-form.ts";
import { money } from "@/lib/receipt-text.ts";
import { ERROR_MESSAGES } from "@/shared/errors.ts";
import { MAX_EXPENSE_PHOTOS, type ExpenseDetail, type ExpenseSaved, type expenseCategoriesResponse, type expensePayeesResponse } from "@/shared/expense-schemas.ts";
import { hasPermission } from "@/shared/permissions.ts";
import { todayIn } from "@/shared/stock-rules.ts";
import type { z } from "zod";
import { chip, DayField, PayFields, radio, WhenQuestion } from "./PayFields.tsx";
import { PhotoPicker } from "./PhotoPicker.tsx";

// A photo that did not get through, kept so that it can be sent again.
export type Unsent = { no: number; blob: Blob };

export const BELOW_ZERO = "Saved. More goes out than the book shows, so a balance is now below zero.";

type Category = z.infer<typeof expenseCategoriesResponse>["items"][number];

// The categories this device used last, for one tap the next time.
const RECENT = "vyom:expense-categories";
const recentIds = (): string[] => {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(RECENT) ?? "[]");
    return Array.isArray(stored) ? stored.filter((v) => typeof v === "string") : [];
  } catch {
    return [];
  }
};
const remember = (id: string) => {
  try {
    localStorage.setItem(RECENT, JSON.stringify([id, ...recentIds().filter((v) => v !== id)].slice(0, 3)));
  } catch {
    // Not remembered.
  }
};

const valuesOf = (e: ExpenseDetail): ExpenseValues => ({
  ...blankForm(e.costDate),
  categoryId: e.categoryId,
  amount: e.amount,
  gst: e.gst ?? "",
  payee: e.payee,
  payeeBillNo: e.payeeBillNo,
  note: e.note,
});

const MORE: (keyof ExpenseErrors)[] = ["paidDate", "gst", "payee", "payeeBillNo", "note", "months"];
const FIELD_ID: Record<keyof ExpenseErrors, string> = {
  amount: "expense-amount",
  categoryId: "expense-category",
  costDate: "expense-day",
  parts: "expense-parts-error",
  cash: "expense-when",
  paidDate: "expense-paid-day",
  gst: "expense-gst",
  payee: "expense-payee",
  payeeBillNo: "expense-bill-no",
  note: "expense-note",
  months: "expense-months",
};

/** "Covers __ months": over how many the cost is spread. */
export function MonthsBox({ value, onChange, error }: { value: string; onChange: (value: string) => void; error?: string }) {
  return (
    <div className="min-w-0">
      <label htmlFor="expense-months" className={labelClass}>
        Covers <input id="expense-months" inputMode="numeric" autoComplete="off" maxLength={3} value={value} onChange={(e) => onChange(e.target.value)} className={`${inputClass} mx-2 inline-block !w-24`} {...fieldAria("expense-months", { error })} />months (optional)
      </label>
      <FieldNotes id="expense-months" error={error} />
    </div>
  );
}

// A new expense, or (with `edit`) the fields of a saved one that can still be changed.
export function ExpenseForm({
  edit,
  onClose,
  onDone,
  onStale,
}: {
  edit?: ExpenseDetail;
  onClose: () => void;
  // `notice`: something to read about what was saved.
  onDone: (saved: ExpenseDetail, notice: string | null, unsent?: Unsent[]) => void;
  // The API said the expense is not what this form thinks: read it again.
  onStale?: () => void;
}) {
  const { me, refresh } = useSession();
  const { currency, timezone } = me.shop;
  const canPay = hasPermission(me.user, "expense.pay");
  const today = todayIn(timezone);
  const { here, error: hereError, reload } = useHere();
  const when = useWhen(reload);
  const payees = useGet<z.infer<typeof expensePayeesResponse>>("/expenses/payees").data?.payees ?? [];
  const [was] = useState(() => (edit ? valuesOf(edit) : blankForm(today)));
  const [values, setValues] = useState(was);
  const [errors, setErrors] = useState<ExpenseErrors>({});
  const [more, setMore] = useState(edit !== undefined);
  const [categories, setCategories] = useState<Category[] | null>(null);
  const [categoryError, setCategoryError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [adding, setAdding] = useState<string | null>(null);
  const [addError, setAddError] = useState<string | null>(null);
  const [photos, setPhotos] = useState<{ blob: Blob; url: string }[]>([]);
  const [sending, setSending] = useState(false);
  const focus = useRef<string | null>(null);
  const [recent] = useState(recentIds);

  useEffect(() => {
    let newest = true;
    api<z.infer<typeof expenseCategoriesResponse>>("GET", "/expense-categories").then(
      (read) => newest && (setCategories(read.items), setCategoryError(null)),
      (failed: unknown) => newest && setCategoryError(messageOf(failed)),
    );
    return () => {
      newest = false;
    };
  }, [attempt]);
  useEffect(() => {
    if (focus.current === null) return;
    const target = document.getElementById(focus.current);
    focus.current = null;
    target?.focus();
    target?.scrollIntoView?.({ block: "nearest" });
  });

  const set = (patch: Partial<ExpenseValues>) => {
    setValues((v) => ({ ...v, ...patch }));
    setErrors((e) => withoutKeys(e, [...Object.keys(patch), ...("split" in patch || "amount" in patch ? ["parts"] : [])]) as ExpenseErrors);
  };

  const addCategory = async () => {
    const name = adding?.trim();
    if (!name) return setAddError("Enter a name.");
    setAddError(null);
    try {
      const { id } = await api<{ id: string }>("POST", "/expense-categories", { name });
      setCategories((all) => [...(all ?? []), { id, name, archived: false }]);
      set({ categoryId: id });
      setAdding(null);
      focus.current = "expense-category";
    } catch (failed) {
      setAddError(messageOf(failed));
      // After a lost answer it may be there already.
      setAttempt((n) => n + 1);
    }
  };

  const show = (found: ExpenseErrors) => {
    setErrors(found);
    const first = (Object.keys(FIELD_ID) as (keyof ExpenseErrors)[]).find((k) => found[k]);
    if (first === undefined) return;
    if (MORE.includes(first) || MORE.some((k) => found[k])) setMore(true);
    focus.current = FIELD_ID[first];
  };

  const draft = () => {
    if (edit) {
      const made = patchBody(was, values, today);
      show(made.errors);
      if (!made.body) return null;
      return { version: edit.version, ...made.body };
    }
    const paying = canPay || values.taken;
    // Whether to ask about the drawer's last count is not known yet.
    if (paying && here === null) {
      setErrors({ cash: hereError === null ? "Still loading the drawer's details. Press Save again in a moment." : "The drawer's details could not be loaded. Press Try again above." });
      return null;
    }
    const made = createBody(values, { today, canPay, accounts: here?.accounts.filter((a) => !a.archived).length ?? 0, lastCountAt: here?.lastCountAt ?? null, timezone, when: here ? when.value(values.date ?? values.costDate, here.lastCountAt, timezone) : null });
    show(made.errors);
    return made.body ?? null;
  };

  const saved = async (answer: ExpenseSaved) => {
    remember(answer.categoryId);
    const notes: string[] = [];
    if ("belowZero" in answer && answer.belowZero) notes.push(BELOW_ZERO);
    if (answer.sameBill) notes.push(`${answer.sameBill.number} has the same bill number for ${answer.payee || "the same person"}. Check that this is not paid twice.`);
    const unsent: Unsent[] = [];
    if (photos.length > 0) {
      setSending(true);
      for (const [i, photo] of photos.entries()) {
        await api("PUT", `/expenses/${answer.id}/photos/${i + 1}`, photo.blob).catch(() => unsent.push({ no: i + 1, blob: photo.blob }));
      }
    }
    onDone(answer, notes.length > 0 ? notes.join(" ") : null, unsent);
  };

  if (sending) {
    return (
      <Modal title="Expense saved" onClose={() => {}} busy>
        <p role="status" className="flex items-center gap-2 text-[15px] font-medium text-ink">
          <Loader2 size={16} className="animate-spin" aria-hidden /> Saving the photos…
        </p>
      </Modal>
    );
  }

  const paid = edit?.state === "paid";
  const takenCash = edit !== undefined && !paid && edit.taken;
  const shown = (categories ?? []).filter((c) => !c.archived || c.id === values.categoryId);
  const chips = edit ? [] : recent.flatMap((id) => shown.find((c) => c.id === id) ?? []);
  const payDate = values.date ?? values.costDate;
  const paying = !edit && (canPay || values.taken);
  const label = edit ? "Save changes" : canPay ? "Save expense" : "Send for approval";

  return (
    <ActionDialog<ExpenseSaved>
      title={edit ? `Change ${edit.number}` : "Add expense"}
      method={edit ? "PATCH" : "POST"}
      path={edit ? `/expenses/${edit.id}` : "/expenses"}
      keyed={!edit}
      check="the expenses"
      submit={label}
      dirty={JSON.stringify(values) !== JSON.stringify(was) || photos.length > 0 || when.picked !== null}
      draft={draft}
      onClose={onClose}
      say={(failure) => (failure.code === "EXPENSE_CHANGED" ? "This expense has changed since you opened it. Close it and look: your change may already be saved." : undefined)}
      onSaved={(answer) => {
        // Without its number it is not known what was saved. Thrown before the async part, so the dialog hears of it.
        if (!answer?.number) throw new ApiError("INTERNAL", 0, ERROR_MESSAGES.INTERNAL);
        void saved(answer);
      }}
      onRefused={(failure) => {
        if (when.refused(failure)) return;
        if (failure.code === "EXPENSE_CHANGED") onStale?.();
        else if (failure.code === "VALIDATION") setAttempt((n) => n + 1);
        else onRefused(failure, refresh);
      }}
    >
      {paid && <p className="text-[14px] text-ink-muted">{`${money(edit.amount, currency)}. The amount, the day and the way of payment can't be changed once paid.`}</p>}
      {takenCash && <p className="text-[14px] text-ink-muted">{`${money(edit.amount, currency)}. The cash is out of the drawer, so the amount can't be changed.`}</p>}
      {!paid && !takenCash && (
        <TextBox id="expense-amount" label="Amount" inputMode="decimal" autoComplete="off" value={values.amount} frozen={false} onChange={(amount) => set({ amount })} error={errors.amount} />
      )}

      <div className="min-w-0 space-y-2">
        <label htmlFor="expense-category" className={labelClass}>
          What was it for?
        </label>
        {chips.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {chips.map((c) => (
              <button
                key={c.id}
                type="button"
                aria-pressed={values.categoryId === c.id}
                onClick={() => set({ categoryId: c.id })}
                className={`${chip} min-w-0 [overflow-wrap:anywhere] ${values.categoryId === c.id ? "!border-primary !bg-primary !text-on-primary" : ""}`}
              >
                {c.name}
              </button>
            ))}
          </div>
        )}
        <select id="expense-category" className={selectClass} value={values.categoryId} onChange={(e) => (e.target.value === "new" ? setAdding("") : set({ categoryId: e.target.value }))} {...fieldAria("expense-category", { error: errors.categoryId })}>
          <option value="">{categories === null ? "Loading…" : "Choose"}</option>
          {shown.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
          {!edit && categories !== null && <option value="new">New category…</option>}
        </select>
        <FieldNotes id="expense-category" error={errors.categoryId} />
        {categoryError !== null && <RetryNotice message={categoryError} onRetry={() => setAttempt((n) => n + 1)} />}
        {adding !== null && (
          <div className="space-y-2 rounded-xl border border-line bg-surface p-3">
            <TextBox id="expense-new-category" label="Name of the new category" autoComplete="off" maxLength={40} value={adding} frozen={false} onChange={setAdding} error={addError ?? undefined} />
            <div className="flex flex-wrap gap-2">
              <button type="button" className={secondaryButton} onClick={() => void addCategory()}>
                Add category
              </button>
              <button type="button" className={secondaryButton} onClick={() => setAdding(null)}>
                Not now
              </button>
            </div>
          </div>
        )}
      </div>

      {!edit && !canPay && (
        <label className="flex min-h-11 cursor-pointer items-center gap-3 text-[15px] font-medium text-ink">
          <input type="checkbox" className={radio} checked={values.taken} onChange={(e) => set({ taken: e.target.checked })} />
          Already paid from the drawer
        </label>
      )}
      {!edit && canPay && <PayFields values={values} onChange={set} here={here} amount={values.amount.trim()} error={errors.parts} />}
      {paying && here === null && <HereLoading error={hereError} onRetry={reload} />}

      <div className="flex items-end gap-2">
        {!paid && (
          <div className="min-w-0 flex-1">
            <DayField id="expense-day" label="Day" value={values.costDate} today={today} min={firstDay(today)} onChange={(costDate) => set({ costDate })} error={errors.costDate} />
          </div>
        )}
        <button type="button" aria-expanded={more} className={secondaryButton} onClick={() => setMore((m) => !m)}>
          {more ? "Less" : "More"}
        </button>
      </div>
      {paying && <WhenQuestion values={canPay ? values : { ...values, way: "cash", split: null }} date={payDate} here={here} when={when} />}

      <div hidden={!more} className="space-y-4">
        {paying && <DayField id="expense-paid-day" label="Day it was paid" value={payDate} today={today} min={firstDay(today)} onChange={(date) => set({ date })} error={errors.paidDate} />}
        <TextBox id="expense-payee" label="Paid to (optional)" autoComplete="off" list="expense-payees" maxLength={80} value={values.payee} frozen={false} onChange={(payee) => set({ payee })} error={errors.payee} />
        <datalist id="expense-payees">
          {payees.map((p) => (
            <option key={p} value={p} />
          ))}
        </datalist>
        <TextBox id="expense-bill-no" label="Their bill number (optional)" autoComplete="off" maxLength={40} value={values.payeeBillNo} frozen={false} onChange={(payeeBillNo) => set({ payeeBillNo })} error={errors.payeeBillNo} />
        <TextBox id="expense-gst" label="GST in the amount (optional)" inputMode="decimal" autoComplete="off" value={values.gst} frozen={false} onChange={(gst) => set({ gst })} error={errors.gst} />
        <TextBox id="expense-note" label="Note (optional)" autoComplete="off" maxLength={200} value={values.note} frozen={false} onChange={(note) => set({ note })} error={errors.note} />
        {!edit && <MonthsBox value={values.months} onChange={(months) => set({ months })} error={errors.months} />}
        {!edit && (
          <div className="space-y-2">
            <div className="flex flex-wrap gap-2">
              {photos.map((photo, i) => (
                <div key={photo.url} className="space-y-1">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={photo.url} alt={`Photo ${i + 1}`} width={80} height={80} className="h-20 w-20 rounded-xl object-cover" />
                  <button type="button" className="min-h-11 text-[13px] font-medium text-ink underline" onClick={() => setPhotos((all) => all.filter((p) => p !== photo))}>
                    Remove
                  </button>
                </div>
              ))}
            </div>
            {photos.length < MAX_EXPENSE_PHOTOS && <PhotoPicker label="Photo of the bill (optional)" onPick={(blob) => setPhotos((all) => [...all, { blob, url: URL.createObjectURL(blob) }])} />}
          </div>
        )}
      </div>
      {errors.cash && (
        <p role="alert" className={alertBox}>
          {errors.cash}
        </p>
      )}
    </ActionDialog>
  );
}
