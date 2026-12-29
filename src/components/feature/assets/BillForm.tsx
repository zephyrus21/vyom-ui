"use client";

// Putting right, or cancelling, the purchase an asset was bought with: by the rules for purchases of goods, in the
// branch that bought it.
import { useState } from "react";
import { ActionDialog } from "@/components/feature/customers/PaymentForm.tsx";
import { radio } from "@/components/feature/expenses/PayFields.tsx";
import { FieldNotes, fieldAria, labelClass, textareaClass } from "@/components/feature/settings/Field.tsx";
import { onRefused } from "@/components/feature/settings/form.ts";
import { TextBox } from "@/components/feature/stock/TextBox.tsx";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { api } from "@/lib/api.ts";
import type { PurchaseDetail } from "@/lib/purchase-form.ts";
import { hasPermission } from "@/shared/permissions.ts";
import { assetPurchaseBody } from "@/shared/purchase-schemas.ts";
import { todayIn } from "@/shared/stock-rules.ts";
import { wrap } from "./words.ts";

type Props = { purchase: PurchaseDetail; onClose: () => void; onSaved: () => void; onStale: () => void };

const changed = (code: string) => (code === "PURCHASE_CHANGED" ? "This purchase was changed by someone else. Close this and look." : undefined);

export function BillForm({ purchase, onClose, onSaved, onStale }: Props) {
  const { me, refresh } = useSession();
  const today = todayIn(me.shop.timezone);
  // What was on screen when this was opened: a later read behind it must not be written over.
  const [was] = useState(() => ({
    version: purchase.version,
    billNo: purchase.billNo,
    later: purchase.billState === "later",
    noBill: purchase.billState === "none",
    billDate: purchase.billDate,
    dueDate: purchase.money?.dueDate ?? "",
    lines: (purchase.assetLines ?? []).map((l) => ({ lineNo: l.lineNo, price: l.price ?? "", gstRate: l.gstRate })),
  }));
  const [values, setValues] = useState(was);
  const [error, setError] = useState<string>();
  const [sameBill, setSameBill] = useState<boolean | null>(null);
  const set = (patch: Partial<typeof was>) => {
    setValues((v) => ({ ...v, ...patch }));
    setError(undefined);
  };
  const setLine = (i: number, patch: { price?: string; gstRate?: string }) => set({ lines: values.lines.map((l, n) => (n === i ? { ...l, ...patch } : l)) });

  return (
    <ActionDialog<PurchaseDetail>
      title={`Correct ${purchase.number}`}
      method="PUT"
      path={`/assets/purchases/${purchase.id}`}
      request={(body) => api("PUT", `/assets/purchases/${purchase.id}`, body, purchase.branchId)}
      keyed
      check="the purchases"
      submit="Save changes"
      dirty={values !== was}
      draft={() => {
        const body = {
          version: was.version,
          billNo: values.later || values.noBill ? "" : values.billNo.trim(),
          billState: values.later ? ("later" as const) : values.noBill ? ("none" as const) : ("has" as const),
          billDate: values.billDate,
          // Emptied: no due date. Left as it was: as the API works it out.
          ...(values.dueDate !== was.dueDate && { dueDate: values.dueDate || null }),
          ...(sameBill && { sameBillAnyway: true }),
          lines: values.lines.map((l) => ({ lineNo: l.lineNo, price: l.price.trim(), gstRate: l.gstRate.trim() || "0" })),
        };
        const parsed = assetPurchaseBody.safeParse({ requestKey: "00000000-0000-4000-8000-000000000000", ...body });
        setError(parsed.success ? undefined : parsed.error.issues[0]!.message);
        if (!parsed.success) return null;
        const { requestKey: _, ...sent } = parsed.data;
        return sent;
      }}
      say={(failure) => changed(failure.code)}
      onClose={onClose}
      onSaved={onSaved}
      onRefused={(failure) => {
        const code: string = failure.code;
        if (code === "PURCHASE_SAME_BILL") return setSameBill(false);
        onStale();
        onRefused(failure, refresh);
      }}
    >
      <p className={`text-[14px] text-ink-muted ${wrap}`}>{`Bought from ${purchase.supplierName}.`}</p>
      <div className="grid grid-cols-2 items-start gap-3">
        <TextBox id="bill-no" label="Bill number" autoComplete="off" maxLength={40} value={values.billNo} frozen={false} disabled={values.later || values.noBill} onChange={(billNo) => (set({ billNo }), setSameBill(null))} />
        <TextBox id="bill-date" label="Bill date" type="date" max={today} value={values.billDate} frozen={false} onChange={(billDate) => set({ billDate })} />
      </div>
      <div className="flex flex-wrap gap-x-5">
        {(
          [
            ["later", "Comes later"],
            ["noBill", "No bill"],
          ] as const
        ).map(([id, label]) => (
          <label key={id} className="flex min-h-11 cursor-pointer items-center gap-2 text-[15px] font-medium text-ink">
            <input type="checkbox" className={radio} checked={values[id]} onChange={(e) => set({ later: false, noBill: false, billNo: "", [id]: e.target.checked })} />
            {label}
          </label>
        ))}
      </div>
      {sameBill !== null && (
        <label className="flex min-h-11 cursor-pointer items-center gap-3 text-[15px] font-medium text-ink">
          <input type="checkbox" className={radio} checked={sameBill} onChange={(e) => setSameBill(e.target.checked)} />
          It is another bill: save it
        </label>
      )}
      {values.lines.map((line, i) => {
        const name = purchase.assetLines![i]!.name;
        return (
          <div key={line.lineNo} className="grid grid-cols-[minmax(0,2fr)_minmax(0,1fr)] items-end gap-3 [overflow-wrap:anywhere]">
            <TextBox id={`bill-price-${line.lineNo}`} label={`Price of one, with GST (${name})`} inputMode="decimal" autoComplete="off" value={line.price} frozen={false} onChange={(price) => setLine(i, { price })} />
            <TextBox id={`bill-gst-${line.lineNo}`} label="GST %" inputMode="decimal" autoComplete="off" value={line.gstRate} frozen={false} onChange={(gstRate) => setLine(i, { gstRate })} />
          </div>
        );
      })}
      {hasPermission(me.user, "suppliers.financial") && <TextBox id="bill-due" label="Due date (optional)" type="date" min={values.billDate} value={values.dueDate} frozen={false} onChange={(dueDate) => set({ dueDate })} />}
      <FieldNotes id="bill" error={error} />
    </ActionDialog>
  );
}

export function CancelBill({ purchase, onClose, onSaved, onStale }: Props) {
  const { refresh } = useSession();
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string>();
  const [version] = useState(purchase.version);
  const paid = purchase.payments.some((x) => !x.undone);
  return (
    <ActionDialog<PurchaseDetail>
      title={`Cancel ${purchase.number}`}
      path={`/assets/purchases/${purchase.id}/cancel`}
      request={(body) => api("POST", `/assets/purchases/${purchase.id}/cancel`, body, purchase.branchId)}
      keyed
      check="the purchases"
      submit="Cancel purchase"
      danger
      dirty={reason !== ""}
      draft={() => {
        const missing = reason.trim() === "" ? "Say why." : undefined;
        setError(missing);
        return missing ? null : { version, reason: reason.trim() };
      }}
      say={(failure) => changed(failure.code)}
      onClose={onClose}
      onSaved={onSaved}
      onRefused={(failure) => {
        onStale();
        onRefused(failure, refresh);
      }}
    >
      <p className={`text-[14px] text-ink-muted ${wrap}`}>
        What is owed for it goes. Its assets are taken out of the register; one with history, repairs or files is kept as gone. The purchase stays in the list, crossed out.
      </p>
      {paid && <p className="text-[14px] text-ink">What was paid for it pays the oldest bills, or becomes an advance. A payment that never happened has to be undone separately.</p>}
      <div className="min-w-0">
        <label htmlFor="bill-reason" className={labelClass}>
          Why?
        </label>
        <textarea id="bill-reason" rows={2} maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} className={textareaClass} {...fieldAria("bill-reason", { error })} />
        <FieldNotes id="bill-reason" error={error} />
      </div>
    </ActionDialog>
  );
}
