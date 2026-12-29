"use client";

import { useEffect, useRef, useState } from "react";
import { HereLoading } from "@/components/feature/cashbook/MoneyDialog.tsx";
import { ActionDialog } from "@/components/feature/customers/PaymentForm.tsx";
import { BELOW_ZERO } from "@/components/feature/expenses/ExpenseForm.tsx";
import { DayField, PayFields, WhenQuestion, radio } from "@/components/feature/expenses/PayFields.tsx";
import { FieldNotes, fieldAria, labelClass, secondaryButton, selectClass, textareaClass } from "@/components/feature/settings/Field.tsx";
import { fieldErrors, onRefused, type Errors } from "@/components/feature/settings/form.ts";
import { RetryNotice } from "@/components/feature/stock/RetryNotice.tsx";
import { TextBox } from "@/components/feature/stock/TextBox.tsx";
import { allSuppliers, type SupplierRow } from "@/components/feature/purchases/suppliers.ts";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { messageOf } from "@/lib/api.ts";
import { useBranch } from "@/lib/branch-store.ts";
import { useHere, useWhen } from "@/lib/cashbook.ts";
import { blankPay, firstDay, paymentOf, type PayValues } from "@/lib/expense-form.ts";
import { dayText, money } from "@/lib/receipt-text.ts";
import { assetNo } from "@/shared/asset-rules.ts";
import { assetCreateBody, assetPatchBody } from "@/shared/asset-schemas.ts";
import { formatMoney, parseMoney } from "@/shared/decimal.ts";
import { hasPermission } from "@/shared/permissions.ts";
import { gstRate, positiveMoney } from "@/shared/product-schemas.ts";
import { assetBuyBody } from "@/shared/purchase-schemas.ts";
import { todayIn } from "@/shared/stock-rules.ts";
import type { z } from "zod";
import { CONDITIONS, CONDITION_TEXT, useNames, wrap, type AssetDetail } from "./words.ts";

type Lists = { assetCategories: { id: string; name: string }[] };
type Values = Record<"name" | "categoryId" | "place" | "make" | "serial" | "condition" | "warrantyUntil" | "serviceMonths" | "nextService" | "note" | "price" | "gstRate" | "howMany" | "boughtOn", string>;
type Line = Values & { key: number };
type Saved = { assets?: { id: string; no: number }[]; serialUsedBy?: { no: number; name?: string }; belowZero?: boolean };

const blank: Values = { name: "", categoryId: "", place: "", make: "", serial: "", condition: "", warrantyUntil: "", serviceMonths: "", nextService: "", note: "", price: "", gstRate: "", howMany: "1", boughtOn: "" };
const valuesOf = (a: AssetDetail): Values => ({
  ...blank,
  name: a.name,
  categoryId: a.categoryId ?? "",
  place: a.place,
  make: a.make,
  serial: a.serial,
  condition: a.condition ?? "",
  warrantyUntil: a.warrantyUntil ?? "",
  serviceMonths: a.serviceMonths === null ? "" : String(a.serviceMonths),
  nextService: a.nextService ?? "",
  note: a.note,
  price: a.price ?? "",
  boughtOn: a.boughtOn ?? "",
});

const details = (v: Values) => ({
  name: v.name.trim(),
  categoryId: v.categoryId || null,
  place: v.place.trim(),
  make: v.make.trim(),
  serial: v.serial.trim(),
  condition: v.condition || null,
  warrantyUntil: v.warrantyUntil || null,
  serviceMonths: v.serviceMonths.trim() === "" ? null : Number(v.serviceMonths),
  nextService: v.nextService || null,
  note: v.note.trim(),
});
const howManyOf = (v: Values) => (v.howMany.trim() === "" ? 1 : Number(v.howMany));

const rateOf = (text: string): bigint | null => {
  const rate = gstRate.safeParse(text.trim() || "0");
  return rate.success ? parseMoney(rate.data) : null;
};
/** The price of all of a line, with GST, and the GST in it; null while the price or the rate can't be read. */
function sumOf(v: Values): { total: bigint; gst: bigint } | null {
  const price = positiveMoney.safeParse(v.price.trim());
  const rate = rateOf(v.gstRate);
  const many = howManyOf(v);
  if (!price.success || rate === null || !Number.isInteger(many) || many < 1) return null;
  const total = parseMoney(price.data) * BigInt(many);
  return { total, gst: (total * rate * 2n + 10000n + rate) / (2n * (10000n + rate)) };
}

// The other asset's name comes only to who may see the register.
const usedText = (used?: { no: number; name?: string }) => (used ? `That serial number is also on ${[assetNo(used.no), used.name].filter(Boolean).join(" ")}. Saved anyway.` : "");

// What someone else changed while this was open, with what it says now.
function changedSince(was: Values, now: AssetDetail, currency: string): string[] {
  const is = valuesOf(now);
  const day = (d: string) => (d ? dayText(d) : "");
  const fields: [keyof Values, string, string][] = [
    ["name", "Name", is.name],
    ["categoryId", "Category", now.categoryName ?? ""],
    ["place", "Place", is.place],
    ["make", "Make and model", is.make],
    ["serial", "Serial number", is.serial],
    ["condition", "Condition", now.condition ? CONDITION_TEXT[now.condition] : ""],
    ["warrantyUntil", "Warranty until", day(is.warrantyUntil)],
    ["serviceMonths", "Service every, in months,", is.serviceMonths],
    ["nextService", "Next service", day(is.nextService)],
    ["note", "Note", is.note],
    ["price", "Price", is.price ? money(is.price, currency) : ""],
    ["boughtOn", "Day bought", day(is.boughtOn)],
  ];
  return fields.filter(([key]) => is[key] !== was[key]).map(([, label, value]) => `${label} is now ${value || "empty"}.`);
}

const PARSE_KEY = "00000000-0000-4000-8000-000000000000";

// An asset (or several): bought now, one already there, or (with `editing`) what is written about one.
export function AssetForm({
  editing,
  onClose,
  onSaved,
  onStale,
}: {
  editing?: AssetDetail;
  onClose: () => void;
  onSaved: (id: string, notice: string | null) => void;
  onStale?: () => void;
}) {
  const { me, refresh } = useSession();
  const { currency, timezone } = me.shop;
  const today = todayIn(timezone);
  const cost = hasPermission(me.user, "items.cost");
  const active = useBranch((s) => s.activeBranchId);
  // Staff buy nothing for a closed branch.
  const shut = me.user.role !== "Owner" && me.branches.some((b) => b.id === active && !b.isOpen);
  const buyer = !editing && cost && (["purchases.create", "suppliers.view"] as const).every((k) => hasPermission(me.user, k));
  const mayBuy = buyer && !shut;
  const canPay = mayBuy && hasPermission(me.user, "purchases.pay");
  const canAddSupplier = hasPermission(me.user, "suppliers.create");
    const { names: categories, error: categoryError, reload: reloadCategories } = useNames<Lists>("/lists", (l) => l.assetCategories);

  const [mode, setMode] = useState<"buy" | "have">(mayBuy ? "buy" : "have");
  const buying = mode === "buy";
  const [first] = useState(() => (editing ? valuesOf(editing) : blank));
  const [lines, setLines] = useState<Line[]>([{ ...first, key: 0 }]);
  const [open, setOpen] = useState<number[]>(editing ? [0] : []);
  const [branchId, setBranchId] = useState(active ?? me.branches[0]?.id ?? "");
  const [errors, setErrors] = useState<Errors>({});

  const [supplierId, setSupplierId] = useState("");
  const [newName, setNewName] = useState("");
  const [suppliers, setSuppliers] = useState<{ used: SupplierRow[]; away: SupplierRow[] } | null>(null);
  const [supplierError, setSupplierError] = useState<string | null>(null);
  const [supplierAttempt, setSupplierAttempt] = useState(0);
  const [bill, setBill] = useState({ billNo: "", billDate: today, later: false, noBill: false, dueDate: "" });
  const [paid, setPaid] = useState("");
  const [pay, setPay] = useState<PayValues>(blankPay);
  // The API said the bill number was used; ticked, it is saved all the same.
  const [sameBill, setSameBill] = useState<boolean | null>(null);
  // As it was opened: anything else is asked about before closing.
  const [opened] = useState(() => JSON.stringify([lines, supplierId, newName, bill, paid, pay, sameBill, branchId]));
  const [openedVersion] = useState(editing?.version);
  const theirs = editing && editing.version !== openedVersion ? changedSince(first, editing, currency) : [];
  const { here, error: hereError, reload } = useHere(canPay && buying);
  const when = useWhen(reload);
  const focus = useRef<string | null>(null);

  useEffect(() => {
    if (!mayBuy) return;
    let newest = true;
    Promise.all([allSuppliers(), allSuppliers(true)]).then(
      ([used, away]) => newest && setSuppliers({ used, away }),
      (failed: unknown) => newest && setSupplierError(messageOf(failed)),
    );
    return () => {
      newest = false;
    };
  }, [mayBuy, supplierAttempt]);

  useEffect(() => {
    if (focus.current === null) return;
    const target = document.getElementById(focus.current);
    focus.current = null;
    target?.focus();
    target?.scrollIntoView?.({ block: "nearest" });
  });

  const forget = () => setErrors({});
  const set = (key: number, patch: Partial<Values>) => {
    setLines((all) => all.map((l) => (l.key === key ? { ...l, ...patch } : l)));
    forget();
  };

  const typedName = newName.trim().toLowerCase();
  const same = (s: SupplierRow) => s.name.toLowerCase() === typedName;
  const existing = supplierId === "new" && typedName !== "" ? suppliers?.used.find(same) : undefined;
  const putAway = supplierId === "new" && typedName !== "" && !existing && suppliers?.away.some(same);

  const sums = lines.map(sumOf);
  const total = sums.every((s) => s !== null) ? sums.reduce((sum, s) => sum + s!.total, 0n) : null;

  const show = (found: Errors) => {
    setErrors(found);
    const key = Object.keys(found)[0];
    if (key === undefined) return;
    // A field behind "More" is brought out.
    const line = /^assets\.(\d+)\./.exec(key);
    setOpen((o) => [...o, line ? lines[Number(line[1])]!.key : 0]);
    focus.current = `asset-${key.replaceAll(".", "-")}`;
  };

  const buyDraft = () => {
    const found: Errors = {};
    const collect = (error: { issues: { path: PropertyKey[]; message: string }[] }) => {
      for (const issue of error.issues) found[issue.path.join(".")] ??= issue.message;
    };
    const body = {
      ...(supplierId === "new" ? { newSupplier: { name: newName.trim() } } : supplierId !== "" && { supplierId }),
      billNo: bill.later || bill.noBill ? "" : bill.billNo.trim(),
      billState: bill.later ? ("later" as const) : bill.noBill ? ("none" as const) : ("has" as const),
      billDate: bill.billDate,
      ...(bill.dueDate !== "" && { dueDate: bill.dueDate }),
      ...(sameBill && { sameBillAnyway: true }),
      assets: lines.map((l) => ({ ...details(l), price: l.price.trim(), gstRate: l.gstRate.trim() || "0", howMany: howManyOf(l) })),
    };
    const parsed = assetBuyBody.safeParse({ requestKey: PARSE_KEY, ...body });
    if (!parsed.success) collect(parsed.error);
    if (supplierId === "") found.supplierId = "Choose the supplier.";
    if (existing) found["newSupplier.name"] = `${existing.name} is a supplier already.`;
    if (putAway) found["newSupplier.name"] = "That supplier is put away. Take them back in Purchases first.";
    let payment: object | undefined;
    if (canPay && paid.trim() !== "") {
      const amount = positiveMoney.safeParse(paid.trim());
      if (!amount.success) found.paid = "Enter an amount above 0, or leave it empty.";
      else if (total !== null && parseMoney(amount.data) > total) found.paid = "Enter the bill's total or less. Other bills are paid from Purchases.";
      else if (here === null) found.paid = hereError === null ? "Still loading the drawer's details. Press Save again in a moment." : "The drawer's details could not be loaded. Press Try again.";
      else {
        const date = pay.date ?? today;
        const made = paymentOf(pay, amount.data, date, { today, accounts: here.accounts.filter((a) => !a.archived).length, lastCountAt: here.lastCountAt, timezone, when: when.value(date, here.lastCountAt, timezone) });
        if (made.problem) found.payParts = made.problem;
        if (made.cashProblem) found.cash = made.cashProblem;
        if (made.pay) payment = { amount: amount.data, ...made.pay };
      }
    }
    show(found);
    if (Object.keys(found).length > 0 || !parsed.success) return null;
    const { requestKey: _, ...sent } = parsed.data;
    return { ...sent, ...(payment && { pay: payment }) };
  };

  const haveDraft = () => {
    const v = lines[0]!;
    const parsed = assetCreateBody.safeParse({ requestKey: PARSE_KEY, branchId, ...details(v), price: v.price.trim() || null, boughtOn: v.boughtOn || null, howMany: howManyOf(v) });
    if (!parsed.success) return (show(fieldErrors(parsed.error)), null);
    const { requestKey: _, ...sent } = parsed.data;
    return sent;
  };

  // Only what was changed, so that a field nobody touched is never written over.
  const editDraft = () => {
    const v = lines[0]!;
    const all = (x: Values) => ({ ...details(x), price: x.price.trim() || null, boughtOn: x.boughtOn || null });
    const was = all(first);
    const changed = Object.fromEntries(Object.entries(all(v)).filter(([k, value]) => value !== was[k as keyof typeof was]));
    if (Object.keys(changed).length === 0) return (onClose(), null);
    const parsed = assetPatchBody.safeParse({ version: editing!.version, ...changed });
    if (!parsed.success) return (show(fieldErrors(parsed.error)), null);
    return parsed.data;
  };

  const box = (line: Line, i: number, id: keyof Values, label: string, props: Partial<Parameters<typeof TextBox>[0]> = {}) => {
    const key = buying ? `assets.${i}.${id}` : id;
    return (
      <TextBox id={`asset-${key.replaceAll(".", "-")}`} label={label} autoComplete="off" value={line[id]} frozen={false} onChange={(value) => set(line.key, { [id]: value })} error={errors[key]} {...props} />
    );
  };
  const select = (id: string, label: string, value: string, onChange: (v: string) => void, options: [string, string][], error?: string) => (
    <div className="min-w-0">
      <label htmlFor={id} className={labelClass}>
        {label}
      </label>
      <select id={id} className={selectClass} value={value} onChange={(e) => (onChange(e.target.value), forget())} {...fieldAria(id, { error })}>
        {options.map(([v, text]) => (
          <option key={v} value={v}>
            {text}
          </option>
        ))}
      </select>
      <FieldNotes id={id} error={error} />
    </div>
  );

  const priceFields = (line: Line, i: number) => {
    const sum = sums[i];
    return (
      <>
        <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,1fr)] items-start gap-3">
          {box(line, i, "price", "Price of one, with GST", { inputMode: "decimal" })}
          {box(line, i, "gstRate", "GST %", { inputMode: "decimal", placeholder: "0" })}
        </div>
        {sum && sum.gst > 0n && <p className="num text-[13px] text-ink-muted">{`GST in it ${money(formatMoney(sum.gst), currency)}`}</p>}
      </>
    );
  };

  const fields = (line: Line, i: number) => {
    const more = open.includes(line.key);
    const many = howManyOf(line);
    const id = (name: string) => `asset-${buying ? `assets-${i}-` : ""}${name}`;
    const err = (name: string) => errors[buying ? `assets.${i}.${name}` : name];
    return (
      <>
        {box(line, i, "name", "Name", { maxLength: 80 })}
        <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,1fr)] items-start gap-3">
          {select(id("categoryId"), "Category", line.categoryId, (v) => set(line.key, { categoryId: v }), [["", "None"], ...categories.map((c): [string, string] => [c.id, c.name])], err("categoryId"))}
          {!editing && box(line, i, "howMany", "How many alike", { inputMode: "numeric", maxLength: 2, hint: Number.isInteger(many) && many > 1 && many <= 50 ? `Makes ${many} entries` : undefined })}
        </div>
        {buying && priceFields(line, i)}
        {!buying && cost && !editing?.purchaseId && box(line, i, "price", editing ? "Price (optional)" : "Price of one (optional)", { inputMode: "decimal" })}
        {!buying && box(line, i, "boughtOn", "Day bought (optional)", { type: "date", max: today })}
        {box(line, i, "place", "Place (optional)", { maxLength: 80, placeholder: "Such as counter 2" })}
        <button type="button" aria-expanded={more} className="min-h-11 text-[14px] font-medium text-ink underline" onClick={() => setOpen((o) => (more ? o.filter((k) => k !== line.key) : [...o, line.key]))}>
          {more ? "Fewer details" : "More details"}
        </button>
        <div hidden={!more} className="space-y-3">
          {box(line, i, "make", "Make and model (optional)", { maxLength: 80 })}
          {box(line, i, "serial", "Serial number (optional)", { maxLength: 60 })}
          {select(id("condition"), "Condition", line.condition, (v) => set(line.key, { condition: v }), [["", "Not said"], ...CONDITIONS], err("condition"))}
          {box(line, i, "warrantyUntil", "Warranty until (optional)", { type: "date" })}
          {box(line, i, "serviceMonths", "Service every __ months (optional)", { inputMode: "numeric", maxLength: 3 })}
          {box(line, i, "nextService", "Next service (optional)", { type: "date" })}
          <div className="min-w-0">
            <label htmlFor={id("note")} className={labelClass}>
              Note (optional)
            </label>
            <textarea id={id("note")} rows={2} maxLength={500} value={line.note} onChange={(e) => set(line.key, { note: e.target.value })} className={textareaClass} />
          </div>
        </div>
      </>
    );
  };

  const branch = me.branches.find((b) => b.id === active);
  const supplierOptions: [string, string][] = [
    ["", suppliers === null && supplierError === null ? "Loading…" : "Choose"],
    ...(suppliers?.used ?? []).map((s): [string, string] => [s.id, s.name]),
    ...(canAddSupplier ? [["new", "New supplier…"] as [string, string]] : []),
  ];

  return (
    <ActionDialog<Saved>
      title={editing ? `Change ${assetNo(editing.no)}` : "Add asset"}
      method={editing ? "PATCH" : "POST"}
      path={editing ? `/assets/${editing.id}` : buying ? "/assets/buy" : "/assets"}
      keyed={!editing}
      check="the assets"
      submit={editing ? "Save changes" : "Save"}
      dirty={JSON.stringify([lines, supplierId, newName, bill, paid, pay, sameBill, branchId]) !== opened || when.picked !== null}
      draft={editing ? editDraft : buying ? buyDraft : haveDraft}
      say={(failure) => {
        const code: string = failure.code;
        if (code === "ASSET_CHANGED") return "This asset was changed by someone else and has been read again. Press Save changes again to save yours, which may already be saved.";
        return code === "MORE_THAN_OWED" ? "With this bill you would owe them less than that. Enter less under Paid now, or leave it empty." : undefined;
      }}
      onClose={onClose}
      onRefused={(failure) => {
        if (when.refused(failure)) return;
        const code: string = failure.code;
        if (code === "PURCHASE_SAME_BILL") setSameBill(false);
        else if (code === "ASSET_CHANGED") onStale?.();
        else onRefused(failure, refresh);
      }}
      onSaved={(answer) => {
        if (editing) {
          return onSaved(editing.id, usedText(answer?.serialUsedBy) || null);
        }
        if (!answer?.assets?.length) throw new Error("no asset");
        const notes = [
          answer.belowZero ? BELOW_ZERO : "",
          usedText(answer.serialUsedBy),
          answer.assets.length > 1 ? `Added ${answer.assets.length} assets, ${assetNo(answer.assets[0]!.no)} to ${assetNo(answer.assets.at(-1)!.no)}.` : "",
        ];
        onSaved(answer.assets[0]!.id, notes.filter(Boolean).join(" ") || null);
      }}
    >
      {buyer && shut && <p className={`text-[14px] text-ink-muted ${wrap}`}>{`${me.branches.find((b) => b.id === active)!.name} is closed, so nothing can be bought for it.`}</p>}
      {mayBuy && (
        <fieldset className="min-w-0 border-0 p-0">
          <legend className="sr-only">Is it new?</legend>
          <div className="flex flex-wrap gap-2">
            {(
              [
                ["buy", "Bought now"],
                ["have", "We already have it"],
              ] as const
            ).map(([value, label]) => (
              <label key={value} className="flex min-h-11 flex-1 cursor-pointer items-center gap-2 rounded-xl border border-line bg-panel px-3 text-[15px] font-medium text-ink has-[:checked]:border-primary-ink has-[:checked]:bg-surface">
                <input type="radio" name="asset-mode" className={radio} checked={mode === value} onChange={() => (setMode(value), forget())} />
                {label}
              </label>
            ))}
          </div>
        </fieldset>
      )}

      {buying && (
        <>
          {me.branches.length > 1 && branch && <p className={`text-[14px] text-ink-muted ${wrap}`}>{`What is bought is bought for ${branch.name}.`}</p>}
          {select("asset-supplierId", "Supplier", supplierId, setSupplierId, supplierOptions, errors.supplierId)}
          {supplierError !== null && <RetryNotice message={`Suppliers couldn't be loaded. ${supplierError}`} onRetry={() => (setSupplierError(null), setSupplierAttempt((n) => n + 1))} />}
          {supplierId === "new" && (
            <div className="space-y-2">
              <TextBox id="asset-newSupplier-name" label="New supplier's name" autoComplete="off" maxLength={80} value={newName} frozen={false} onChange={(v) => (setNewName(v), forget())} error={errors["newSupplier.name"]} />
              {existing && (
                <div className="flex flex-wrap items-center gap-2">
                  {!errors["newSupplier.name"] && <p role="alert" className={`text-[14px] font-medium text-ink ${wrap}`}>{`${existing.name} is a supplier already.`}</p>}
                  <button type="button" className={`${secondaryButton} min-w-0 ${wrap}`} onClick={() => (setSupplierId(existing.id), forget())}>
                    {`Use ${existing.name}`}
                  </button>
                </div>
              )}
            </div>
          )}
          <div className="grid grid-cols-2 items-start gap-3">
            <TextBox id="asset-billNo" label="Bill number" autoComplete="off" maxLength={40} value={bill.billNo} frozen={false} disabled={bill.later || bill.noBill} onChange={(billNo) => (setBill((b) => ({ ...b, billNo })), setSameBill(null), forget())} error={errors.billNo} />
            <TextBox id="asset-billDate" label="Bill date" type="date" max={today} value={bill.billDate} frozen={false} onChange={(billDate) => (setBill((b) => ({ ...b, billDate })), forget())} error={errors.billDate} />
          </div>
          <div className="flex flex-wrap gap-x-5">
            {(
              [
                ["later", "Comes later"],
                ["noBill", "No bill"],
              ] as const
            ).map(([id, label]) => (
              <label key={id} className="flex min-h-11 cursor-pointer items-center gap-2 text-[15px] font-medium text-ink">
                <input type="checkbox" className={radio} checked={bill[id]} onChange={(e) => (setBill((b) => ({ ...b, later: false, noBill: false, billNo: "", [id]: e.target.checked })), forget())} />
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
        </>
      )}
      {!buying && !editing && me.branches.length > 1 && select("asset-branchId", "Branch", branchId, setBranchId, me.branches.map((b) => [b.id, b.name]), errors.branchId)}

      {categoryError !== null && <RetryNotice message={`Categories couldn't be loaded. ${categoryError}`} onRetry={reloadCategories} />}
      {!buying && lines.length > 1 && <p className="text-[14px] font-medium text-ink">{"Only one can be added this way. The others you typed are kept under Bought now."}</p>}

      {(buying ? lines : lines.slice(0, 1)).map((line, i) =>
        buying && lines.length > 1 ? (
          <fieldset key={line.key} data-line className="min-w-0 space-y-3 rounded-[18px] border border-line p-3">
            <legend className="px-1 text-sm font-semibold text-ink">{`Asset ${i + 1} on this bill`}</legend>
            {fields(line, i)}
            <button type="button" className="min-h-11 text-[14px] font-medium text-ink underline" onClick={() => (setLines((all) => all.filter((l) => l.key !== line.key)), forget())}>
              Take off the bill
            </button>
          </fieldset>
        ) : (
          <fieldset key={line.key} data-line className="min-w-0 space-y-3 border-0 p-0">
            {fields(line, i)}
          </fieldset>
        ),
      )}

      {buying && (
        <>
          {lines.length < 50 && (
            <button type="button" className={`${secondaryButton} w-full`} onClick={() => setLines((all) => [...all, { ...blank, key: all.at(-1)!.key + 1 }])}>
              Add another asset
            </button>
          )}
          {total !== null && <p className="num text-[18px] font-semibold text-ink [overflow-wrap:anywhere]">{`Bill total ${money(formatMoney(total), currency)}`}</p>}
          {canPay && (
            <div className="space-y-3">
              <TextBox id="asset-paid" label="Paid now (optional)" inputMode="decimal" autoComplete="off" value={paid} frozen={false} onChange={(v) => (setPaid(v), forget())} error={errors.paid} />
              {paid.trim() !== "" && (
                <>
                  <PayFields values={pay} onChange={(change) => (setPay((v) => ({ ...v, ...change })), forget())} here={here} amount={paid.trim()} error={errors.payParts} />
                  {here === null && <HereLoading error={hereError} onRetry={reload} />}
                  <DayField id="asset-paidDate" label="Day it was paid" value={pay.date ?? today} today={today} min={firstDay(today)} onChange={(date) => setPay((v) => ({ ...v, date }))} />
                  <WhenQuestion values={pay} date={pay.date ?? today} here={here} when={when} />
                  <FieldNotes id="asset-cash" error={errors.cash} />
                </>
              )}
            </div>
          )}
          {hasPermission(me.user, "suppliers.financial") && (
            <TextBox id="asset-dueDate" label="Due date (optional)" type="date" min={bill.billDate} value={bill.dueDate} frozen={false} onChange={(dueDate) => setBill((b) => ({ ...b, dueDate }))} error={errors.dueDate} />
          )}
        </>
      )}
      {theirs.length > 0 && (
        <ul aria-label="Changed by someone else" className={`rounded-xl border border-line bg-surface p-3 text-[14px] font-medium text-ink ${wrap}`}>
          {theirs.map((t) => (
            <li key={t}>{t}</li>
          ))}
        </ul>
      )}
    </ActionDialog>
  );
}
