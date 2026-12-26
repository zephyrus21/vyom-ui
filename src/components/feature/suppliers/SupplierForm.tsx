"use client";

import { useState } from "react";
import { ActionDialog } from "@/components/feature/customers/PaymentForm.tsx";
import { labelClass, secondaryButton, selectClass, textareaClass, FieldNotes, fieldAria } from "@/components/feature/settings/Field.tsx";
import { fieldErrors, onRefused, withoutKeys, type Errors } from "@/components/feature/settings/form.ts";
import { TextBox } from "@/components/feature/stock/TextBox.tsx";
import { useSession } from "@/components/system/SessionProvider.tsx";
import type { SupplierDetail } from "@/lib/supplier.ts";
import { GST_STATES } from "@/shared/gst-states.ts";
import { positiveMoney } from "@/shared/product-schemas.ts";
import { hasPermission } from "@/shared/permissions.ts";
import { todayIn } from "@/shared/stock-rules.ts";
import { supplierCreateBody } from "@/shared/supplier-schemas.ts";

const BLANK = { name: "", contact: "", phone: "", email: "", address: "", stateCode: "", gstin: "", daysToPay: "", note: "" };

// A new supplier, or (with `editing`) one put right. A warning that another looks the same names it, with a way to it
// (`onOther`) or to save anyway.
export function SupplierForm({
  editing,
  onClose,
  onSaved,
  onOther,
  otherText = "Open",
  onStale,
}: {
  editing?: SupplierDetail;
  onClose: () => void;
  onSaved: (id: string, name: string) => void;
  onOther?: (id: string, name: string) => void;
  otherText?: string;
  onStale?: () => void;
}) {
  const { me, refresh } = useSession();
  const today = todayIn(me.shop.timezone);
  const owes = !editing && hasPermission(me.user, "suppliers.financial");
  const [start] = useState(() =>
    editing
      ? { ...BLANK, ...Object.fromEntries(Object.keys(BLANK).map((k) => [k, String(editing[k as keyof typeof BLANK] ?? "")])) }
      : BLANK,
  );
  const [values, setValues] = useState(start);
  const [opening, setOpening] = useState("");
  const [since, setSince] = useState(today);
  const [errors, setErrors] = useState<Errors>({});
  const [same, setSame] = useState<{ id: string; name: string; of: string } | null>(null);
  const lookedAt = JSON.stringify([values.name, values.phone, values.gstin].map((v) => v.trim()));
  const anyway = same !== null && same.of === lookedAt;

  const set = (key: keyof typeof BLANK | "opening" | "date", value: string) => {
    if (key === "opening") setOpening(value);
    else if (key === "date") setSince(value);
    else setValues((v) => ({ ...v, [key]: value }));
    setErrors((e) => withoutKeys(e, [key]));
  };
  const box = (key: keyof typeof BLANK, label: string, more: Record<string, unknown> = {}) => (
    <TextBox id={`supplier-${key}`} label={label} autoComplete="off" value={values[key]} frozen={false} onChange={(v) => set(key, v)} error={errors[key]} {...more} />
  );

  const draft = () => {
    const days = values.daysToPay.trim();
    const fields = { ...values, daysToPay: days === "" ? null : /^\d+$/.test(days) ? Number(days) : -1 };
    // The dialog adds the key, and keeps it on every repeat of one form.
    const parsed = supplierCreateBody.omit({ requestKey: true }).safeParse(fields);
    const found: Errors = parsed.success ? {} : fieldErrors(parsed.error);
    if (found.daysToPay) found.daysToPay = "Enter a number of days from 0 to 3650, or leave it empty.";
    let owed: { amount: string; date: string } | undefined;
    if (owes && opening.trim() !== "") {
      const amount = positiveMoney.safeParse(opening.trim());
      if (!amount.success) found.opening = amount.error.issues[0]!.message;
      else if (since === "" || since > today) found.date = "Choose today or an earlier day.";
      else owed = { amount: amount.data, date: since };
    }
    setErrors(found);
    const first = Object.keys(found)[0];
    if (first !== undefined || !parsed.success) {
      document.getElementById(`supplier-${first}`)?.focus();
      return null;
    }
    return { ...parsed.data, ...(editing ? { version: editing.version } : owed && { opening: owed }), ...(anyway && { anyway: true }) };
  };

  return (
    <ActionDialog<{ id: string } | undefined>
      title={editing ? "Change supplier" : "New supplier"}
      method={editing ? "PATCH" : "POST"}
      path={editing ? `/suppliers/${editing.id}` : "/suppliers"}
      // A new supplier brings what is owed: a repeat must not make a second one.
      keyed={!editing}
      check="the suppliers"
      submit={anyway ? "Save anyway" : "Save supplier"}
      dirty={values !== start || opening !== ""}
      draft={draft}
      onClose={onClose}
      say={(failure) => ((failure.code as string) === "SUPPLIER_CHANGED" ? "This supplier was changed by someone else. Close this and look." : undefined)}
      onRefused={(failure) => {
        if ((failure.code as string) === "SUPPLIER_LOOKS_SAME") {
          const d = failure.details as { supplierId: string; name: string };
          return setSame({ id: d.supplierId, name: d.name, of: lookedAt });
        }
        onStale?.();
        onRefused(failure, refresh);
      }}
      onSaved={(made) => {
        const id = editing?.id ?? made?.id;
        if (!id) throw new Error("no supplier");
        onSaved(id, values.name.trim());
      }}
    >
      {box("name", "Name", { maxLength: 80 })}
      {box("phone", "Phone (optional)", { type: "tel", inputMode: "tel" })}
      {box("contact", "Contact person (optional)", { maxLength: 80 })}
      {box("email", "Email (optional)", { type: "email", maxLength: 120 })}
      {box("address", "Address (optional)")}
      <div className="min-w-0">
        <label htmlFor="supplier-stateCode" className={labelClass}>
          State (optional)
        </label>
        <select id="supplier-stateCode" value={values.stateCode} onChange={(e) => set("stateCode", e.target.value)} className={selectClass} {...fieldAria("supplier-stateCode", { error: errors.stateCode })}>
          <option value="">Not set</option>
          {GST_STATES.map(([code, name]) => (
            <option key={code} value={code}>
              {name}
            </option>
          ))}
        </select>
        <FieldNotes id="supplier-stateCode" error={errors.stateCode} />
      </div>
      {box("gstin", "GSTIN (optional)", { maxLength: 15 })}
      {box("daysToPay", "Days to pay (optional)", { inputMode: "numeric", hint: "A bill is due this many days after its date." })}
      <div className="min-w-0">
        <label htmlFor="supplier-note" className={labelClass}>
          Note (optional)
        </label>
        <textarea id="supplier-note" rows={2} maxLength={200} value={values.note} onChange={(e) => set("note", e.target.value)} className={textareaClass} />
      </div>
      {owes && (
        <>
          <TextBox id="supplier-opening" label="Owed before Vyom (optional)" inputMode="decimal" autoComplete="off" value={opening} frozen={false} onChange={(v) => set("opening", v)} error={errors.opening} />
          {opening.trim() !== "" && <TextBox id="supplier-date" label="Owed since" type="date" max={today} value={since} frozen={false} onChange={(v) => set("date", v)} error={errors.date} />}
        </>
      )}
      {anyway && onOther && (
        <button type="button" onClick={() => onOther(same.id, same.name)} className={`${secondaryButton} w-full [overflow-wrap:anywhere]`}>
          {`${otherText} ${same.name}`}
        </button>
      )}
    </ActionDialog>
  );
}

// The amount owed before Vyom, typed later or corrected. `seen` is what this form showed.
export function OpeningForm({ supplier, onClose, onSaved, onStale }: { supplier: SupplierDetail; onClose: () => void; onSaved: () => void; onStale: () => void }) {
  const { me, refresh } = useSession();
  const today = todayIn(me.shop.timezone);
  const [was] = useState(supplier.money?.opening ?? null);
  const [amount, setAmount] = useState(was?.amount ?? "");
  const [date, setDate] = useState(was?.date ?? today);
  const [errors, setErrors] = useState<Errors>({});
  return (
    <ActionDialog
      title="Owed before Vyom"
      path={`/suppliers/${supplier.id}/opening`}
      check="the supplier"
      submit="Save"
      dirty={amount !== (was?.amount ?? "") || date !== (was?.date ?? today)}
      draft={() => {
        const typed = amount.trim();
        // A correction may go down to nothing; a first amount may not.
        const zero = was !== null && /^0+(\.0{1,2})?$/.test(typed);
        const parsed = positiveMoney.safeParse(typed);
        const found: Errors = {};
        if (!zero && !parsed.success) found.amount = parsed.error.issues[0]!.message;
        if (date === "" || date > today) found.date = "Choose today or an earlier day.";
        setErrors(found);
        if (Object.keys(found).length > 0) return null;
        return { amount: parsed.success ? parsed.data : "0.00", date, seen: was?.amount ?? null };
      }}
      onClose={onClose}
      say={(failure) => ((failure.code as string) === "SUPPLIER_CHANGED" ? "The amount was changed after you opened this. Close this and look." : undefined)}
      onRefused={(failure) => {
        onStale();
        onRefused(failure, refresh);
      }}
      onSaved={onSaved}
    >
      <p className="text-[14px] text-ink-muted">What the shop owed this supplier before it began to use Vyom.</p>
      <TextBox id="opening-amount" label="Amount" inputMode="decimal" autoComplete="off" value={amount} frozen={false} onChange={(v) => (setAmount(v), setErrors((e) => withoutKeys(e, ["amount"])))} error={errors.amount} />
      <TextBox id="opening-date" label="Owed since" type="date" max={today} value={date} frozen={false} onChange={(v) => (setDate(v), setErrors((e) => withoutKeys(e, ["date"])))} error={errors.date} />
    </ActionDialog>
  );
}
