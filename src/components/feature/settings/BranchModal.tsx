"use client";

import { useState, type FormEvent } from "react";
import { Loader2 } from "lucide-react";
import type { z } from "zod";
import { RetryNotice } from "@/components/feature/stock/RetryNotice.tsx";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { ApiError, api, messageOf } from "@/lib/api.ts";
import { useGet } from "@/lib/cashbook.ts";
import { toast } from "@/lib/ui-store.ts";
import { branchCreateBody, branchPatchBody, type BranchRow } from "@/shared/schemas.ts";
import { applyBranch, loadBranches } from "./branches.ts";
import { changedFields, fieldErrors, onRefused, type Errors, useSavedForm } from "./form.ts";
import { FieldNotes, fieldAria, inputClass, labelClass, primaryButton, secondaryButton, textareaClass } from "./Field.tsx";
import { Modal } from "@/components/ui/Modal.tsx";
import { GST_STATES, stateText } from "@/shared/gst-states.ts";
import type { bankAccountsResponse } from "@/shared/cashbook-schemas.ts";

type Values = { name: string; code: string; address: string; phone: string; gstin: string; gstStateCode: string; gstScheme: string };
type Props = { mode: "create" | "edit"; branch?: BranchRow; onClose: () => void; onSaved: (row: BranchRow | undefined) => void };

// Staff with store.settings may change these three on their own branches. The API refuses any other field from them.
const STAFF_FIELDS = ["name", "address", "phone"] as const;
const GST_NOTE = "If you enter a GSTIN, the GST state code must be its first two digits. Leave both empty for a branch with no GST number.";
const CODE_HINT = "2 to 4 letters or numbers. It stays reserved if the branch is archived.";

const trimValues = (values: Values): Values => Object.fromEntries(Object.entries(values).map(([key, value]) => [key, value.trim()])) as Values;

const valuesOf = (branch?: BranchRow): Values => ({
  name: branch?.name ?? "",
  code: branch?.code ?? "",
  address: branch?.address ?? "",
  phone: branch?.phone ?? "",
  gstin: branch?.gstin ?? "",
  gstStateCode: branch?.gstStateCode ?? "",
  gstScheme: branch?.gstScheme ?? "regular",
});
const SCHEMES: Record<string, string> = { regular: "Regular", composition: "Composition" };
const SCHEME_HINT = "A composition shop may not charge GST: its bills are titled “Bill of supply”.";

// Adds a branch or edits one. The Owner may change every field; staff only name, address and phone, and see the rest as text.
export function BranchModal({ mode, branch, onClose, onSaved }: Props) {
  const session = useSession();
  const owner = session.me.user.role === "Owner";
  const stored = valuesOf(branch);
  const form = useSavedForm<Values>(stored);
  const values = form.values;
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Where the branch's UPI and card money goes. Asked only of a branch that exists, and offered when there is a choice.
  const banks = useGet<z.infer<typeof bankAccountsResponse>>(mode === "edit" ? "/bank-accounts" : null);
  const [picked, setPicked] = useState<{ upiAccountId?: string; cardAccountId?: string }>({});
  const storedAccounts = banks.data?.branches?.find((b) => b.id === branch?.id);
  const accounts = banks.data?.accounts?.filter((a) => !a.archived) ?? [];
  const changedAccounts = storedAccounts ? changedFields(storedAccounts, picked) : {};

  const set = (key: keyof Values) => (value: string) => form.set({ [key]: value } as Partial<Values>);

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving) return;
    let body: Partial<Values> & typeof picked;
    if (mode === "create") {
      const parsed = branchCreateBody.safeParse(values);
      if (!parsed.success) {
        setErrors(fieldErrors(parsed.error));
        return;
      }
      // Regular is what a branch starts as.
      const { gstScheme, ...rest } = parsed.data;
      body = gstScheme === "composition" ? parsed.data : rest;
    } else {
      // The GST rule is checked on the merged values, so a change to only one of the two fields is still checked.
      const fields = owner ? values : Object.fromEntries(STAFF_FIELDS.map((key) => [key, values[key]]));
      const parsed = branchPatchBody.safeParse(fields);
      if (!parsed.success) {
        setErrors(fieldErrors(parsed.error));
        return;
      }
      body = { ...changedFields(stored, parsed.data), ...changedAccounts };
      if (Object.keys(body).length === 0) return;
    }

    setSaving(true);
    setErrors({});
    setFormError(null);
    form.begin();
    try {
      let row: BranchRow | undefined;
      if (mode === "create") {
        const { id } = await api<{ id: string }>("POST", "/branches", body);
        // The branch is saved already. If the list cannot be read now, the list shows that error, not a failed save.
        row = await loadBranches().then(
          (list) => list.find((item) => item.id === id),
          () => undefined,
        );
      } else {
        row = await api<BranchRow>("PATCH", `/branches/${branch!.id}`, body);
      }
      form.succeed();
      if (row) applyBranch(session, row);
      else void session.refresh();
      onSaved(row);
      toast(mode === "create" ? "Branch added" : "Branch saved", "success");
    } catch (error) {
      form.fail();
      if (error instanceof ApiError && error.code === "BRANCH_CODE_TAKEN") setErrors({ code: error.message });
      else setFormError(messageOf(error));
      onRefused(error, session.refresh);
    } finally {
      setSaving(false);
    }
  };

  // Spaces at the ends do not count as a change, and the stored values are compared trimmed too.
  const changed = Object.keys({ ...changedFields(stored, trimValues(values)), ...changedAccounts }).length > 0;
  const disabled = saving || (mode === "edit" && !changed);
  // Shown when there is something to choose: a GSTIN, or a choice that would otherwise be out of sight.
  const showScheme = values.gstin.trim() !== "" || values.gstScheme === "composition" || branch?.gstScheme === "composition";
  const title = mode === "create" ? "Add branch" : `Edit ${branch?.name ?? "branch"}`;

  return (
    <Modal title={title} onClose={onClose} busy={saving}>
      <form onSubmit={onSubmit} noValidate className="space-y-4">
        <div>
          <label htmlFor="branch-name" className={labelClass}>
            Branch name
          </label>
          <input
            id="branch-name"
            value={values.name}
            onChange={(event) => set("name")(event.target.value)}
            className={inputClass}
            {...fieldAria("branch-name", { error: errors.name })}
          />
          <FieldNotes id="branch-name" error={errors.name} />
        </div>

        {owner ? (
          <div>
            <label htmlFor="branch-code" className={labelClass}>
              Branch code
            </label>
            <input
              id="branch-code"
              value={values.code}
              onChange={(event) => set("code")(event.target.value)}
              autoCapitalize="characters"
              spellCheck={false}
              className={inputClass}
              {...fieldAria("branch-code", { hint: CODE_HINT, error: errors.code })}
            />
            <FieldNotes id="branch-code" hint={CODE_HINT} error={errors.code} />
          </div>
        ) : (
          <TextRows rows={[["Branch code", values.code]]} />
        )}

        <div>
          <label htmlFor="branch-address" className={labelClass}>
            Address
          </label>
          <textarea
            id="branch-address"
            rows={2}
            value={values.address}
            onChange={(event) => set("address")(event.target.value)}
            className={textareaClass}
            {...fieldAria("branch-address", { error: errors.address })}
          />
          <FieldNotes id="branch-address" error={errors.address} />
        </div>

        <div>
          <label htmlFor="branch-phone" className={labelClass}>
            Phone
          </label>
          <input
            id="branch-phone"
            type="tel"
            inputMode="numeric"
            autoComplete="tel"
            value={values.phone}
            onChange={(event) => set("phone")(event.target.value)}
            className={inputClass}
            {...fieldAria("branch-phone", { hint: "10 digits, or leave it empty.", error: errors.phone })}
          />
          <FieldNotes id="branch-phone" hint="10 digits, or leave it empty." error={errors.phone} />
        </div>

        {owner ? (
          <>
            <div>
              <label htmlFor="branch-gstin" className={labelClass}>
                GSTIN
              </label>
              <input
                id="branch-gstin"
                value={values.gstin}
                onChange={(event) => set("gstin")(event.target.value)}
                autoCapitalize="characters"
                spellCheck={false}
                className={inputClass}
                {...fieldAria("branch-gstin", { error: errors.gstin })}
              />
              <FieldNotes id="branch-gstin" error={errors.gstin} />
            </div>
            <div>
              <label htmlFor="branch-state" className={labelClass}>
                GST state code
              </label>
              <select
                id="branch-state"
                value={values.gstStateCode}
                onChange={(event) => set("gstStateCode")(event.target.value)}
                className="min-h-11 w-full min-w-0 rounded-xl border-[1.5px] border-line bg-panel px-3 text-[15px] text-ink outline-none focus:border-primary aria-invalid:border-danger"
                {...fieldAria("branch-state", { hint: GST_NOTE, error: errors.gstStateCode })}
              >
                <option value="">Not set</option>
                {values.gstStateCode !== "" && !GST_STATES.some(([code]) => code === values.gstStateCode) && <option value={values.gstStateCode}>{values.gstStateCode}</option>}
                {GST_STATES.map(([code]) => (
                  <option key={code} value={code}>
                    {stateText(code)}
                  </option>
                ))}
              </select>
              <FieldNotes id="branch-state" hint={GST_NOTE} error={errors.gstStateCode} />
            </div>
            {showScheme && (
              <div>
                <label htmlFor="branch-scheme" className={labelClass}>
                  GST scheme
                </label>
                <select
                  id="branch-scheme"
                  value={values.gstScheme}
                  onChange={(event) => set("gstScheme")(event.target.value)}
                  className="min-h-11 w-full min-w-0 rounded-xl border-[1.5px] border-line bg-panel px-3 text-[15px] text-ink outline-none focus:border-primary"
                  {...fieldAria("branch-scheme", { hint: SCHEME_HINT, error: errors.gstScheme })}
                >
                  {Object.entries(SCHEMES).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
                <FieldNotes id="branch-scheme" hint={SCHEME_HINT} error={errors.gstScheme} />
              </div>
            )}
          </>
        ) : (
          <TextRows
            rows={[
              ["GSTIN", values.gstin || "Not set"],
              ["GST state code", stateText(values.gstStateCode) || "Not set"],
              ...(showScheme ? [["GST scheme", SCHEMES[values.gstScheme]!] as [string, string]] : []),
            ]}
            note="Only the Owner can change the branch code and GST details."
          />
        )}

        {banks.error !== null && <RetryNotice message={`Bank accounts: ${banks.error}`} onRetry={banks.reload} />}
        {storedAccounts &&
          accounts.length > 1 &&
          (["upi", "card"] as const).map((way) => {
            const key = `${way}AccountId` as const;
            const value = picked[key] ?? storedAccounts[key];
            return (
              <div key={way}>
                <label htmlFor={`branch-${way}`} className={labelClass}>
                  {way === "upi" ? "UPI money goes to" : "Card money goes to"}
                </label>
                <select
                  id={`branch-${way}`}
                  value={value}
                  onChange={(event) => setPicked((p) => ({ ...p, [key]: event.target.value }))}
                  className="min-h-11 w-full min-w-0 rounded-xl border-[1.5px] border-line bg-panel px-3 text-[15px] text-ink outline-none focus:border-primary"
                >
                  {banks.data!.accounts
                    .filter((a) => !a.archived || a.id === value)
                    .map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                </select>
              </div>
            );
          })}

        {formError && (
          <p role="alert" className="rounded-xl border border-danger bg-danger-bg px-3.5 py-2.5 text-[14px] font-semibold text-ink">
            {formError}
          </p>
        )}
        <div className="flex gap-2.5 pt-1">
          <button type="submit" disabled={disabled} className={`${primaryButton} flex-1`}>
            {saving && <Loader2 size={16} className="animate-spin" />}
            {mode === "create" ? "Add branch" : "Save branch"}
          </button>
          <button type="button" onClick={onClose} disabled={saving} className={`${secondaryButton} flex-1`}>
            Cancel
          </button>
        </div>
      </form>
    </Modal>
  );
}

// Fields the person may not change, shown as text rather than as inputs that would be refused.
function TextRows({ rows, note }: { rows: [string, string][]; note?: string }) {
  return (
    <div className="rounded-xl border border-line-soft bg-surface p-3.5">
      <dl className="grid grid-cols-[max-content_1fr] gap-x-5 gap-y-2 text-[14px]">
        {rows.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="font-semibold text-ink-muted">{label}</dt>
            <dd className="font-semibold text-ink">{value}</dd>
          </div>
        ))}
      </dl>
      {note && <p className="mt-2.5 text-[13px] text-ink-muted">{note}</p>}
    </div>
  );
}
