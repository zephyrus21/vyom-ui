"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import type { z } from "zod";
import { HereLoading } from "@/components/feature/cashbook/MoneyDialog.tsx";
import { ActionDialog, alertBox } from "@/components/feature/customers/PaymentForm.tsx";
import { DayField, PayFields, WhenQuestion } from "@/components/feature/expenses/PayFields.tsx";
import { PhotoPicker } from "@/components/feature/expenses/PhotoPicker.tsx";
import { BELOW_ZERO, type Unsent } from "@/components/feature/expenses/ExpenseForm.tsx";
import { labelClass, primaryButton, secondaryButton, selectClass, textareaClass, FieldNotes, fieldAria } from "@/components/feature/settings/Field.tsx";
import { onRefused, withoutKeys } from "@/components/feature/settings/form.ts";
import { FrozenLine, LOST } from "@/components/feature/stock/FrozenLine.tsx";
import { ProductModal } from "@/components/feature/stock/ProductModal.tsx";
import { findProducts, ProductPicker, purchaseUse } from "@/components/feature/stock/ProductPicker.tsx";
import { RetryNotice } from "@/components/feature/stock/RetryNotice.tsx";
import { useScanKeys } from "@/components/feature/stock/scanKeys.ts";
import { TextBox } from "@/components/feature/stock/TextBox.tsx";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { Modal } from "@/components/ui/Modal.tsx";
import { ApiError, api, messageOf, sessionHasEnded } from "@/lib/api.ts";
import { useBranch } from "@/lib/branch-store.ts";
import { useGet, useHere, useWhen } from "@/lib/cashbook.ts";
import { blankPay, firstDay, paymentOf, type PayValues } from "@/lib/expense-form.ts";
import { addLine, blankDraft, changeNotes, costCheck, draftBody, draftFrom, figuresChanged, paidNow, productOnLine, settledNotes, signedPaise, totalsOf, type Changed, type Draft, type Errors, type Kind, type Line, type LineField, type PurchaseDetail } from "@/lib/purchase-form.ts";
import { dayText, money } from "@/lib/receipt-text.ts";
import { variantLabel } from "@/lib/stock-form.ts";
import { toast } from "@/lib/ui-store.ts";
import { kindsFor } from "@/shared/bill-schemas.ts";
import { formatMoney, formatSignedMoney } from "@/shared/decimal.ts";
import { hasPermission } from "@/shared/permissions.ts";
import { positiveMoney, type productDetail, type settingsResponse } from "@/shared/product-schemas.ts";
import { MAX_PURCHASE_LINES, MAX_PURCHASE_PHOTOS, type purchaseFormResponse } from "@/shared/purchase-schemas.ts";
import type { BranchRow } from "@/shared/schemas.ts";
import { todayIn } from "@/shared/stock-rules.ts";
import { LineHeadings, PurchaseLine } from "./PurchaseLine.tsx";
import { PurchaseView } from "./PurchaseView.tsx";
import { allSuppliers, type SupplierRow } from "./suppliers.ts";
import type { SupplierDetail } from "@/lib/supplier.ts";
import { purchasesChanged } from "./unpriced.ts";
import { SupplierForm } from "@/components/feature/suppliers/SupplierForm.tsx";

type ProductDetail = z.infer<typeof productDetail>;
type Bought = z.infer<typeof purchaseFormResponse>["products"];
type Units = { units: { id: string; allowsDecimals: boolean }[] };
type Shop = { units: Units["units"]; suppliers: SupplierRow[]; costWithGst: boolean; pricesIncludeGst: boolean };
// A warning of the server that is asked in place. `patch` goes with the same request when it is sent again.
type Question = { text: string; patch: object; other?: { id: string; number: string } };

export type PurchaseFormProps = {
  kind: Kind;
  supplierId?: string;
  editing?: PurchaseDetail;
  onClose: () => void;
  // `notice`: something to read about what was saved. `unsent`: photos that did not get through.
  onSaved: (saved: PurchaseDetail, notice: string | null, unsent?: Unsent[]) => void;
  // The API said the purchase is not what this form thinks: read it again.
  onStale?: () => void;
};

// A new purchase or goods made here, or (with `editing`) a saved one put right. A full window; what is typed stays
// through refusals and lost answers, and a repeat sends the same request with the same key.
export function PurchaseForm({ kind, supplierId, editing, onClose, onSaved, onStale }: PurchaseFormProps) {
  const { me, refresh } = useSession();
  const { currency, timezone } = me.shop;
  const cost = hasPermission(me.user, "items.cost");
  const financial = hasPermission(me.user, "suppliers.financial");
  const createsForSale = hasPermission(me.user, "items.create");
  const canCreate = createsForSale || hasPermission(me.user, "consumables.create");
  const canReprice = hasPermission(me.user, "items.edit");
  const canAddSupplier = hasPermission(me.user, "suppliers.create");
  const mayTakeBack = hasPermission(me.user, "suppliers.status");
  const [newSupplier, setNewSupplier] = useState(false);
  // A put away supplier that was asked for.
  const [away, setAway] = useState<{ id: string; name: string } | null>(null);
  // The version the form was filled from: a later read behind it must not let this form write over a change.
  const [version] = useState(editing?.version);
  // Someone else changed the purchase being edited.
  const [changedBy, setChangedBy] = useState(false);
  const made = kind === "made";
  const today = todayIn(timezone);
  const branchId = useBranch((s) => s.activeBranchId);
  const [openedBranch] = useState(branchId);
  const branch = me.branches.find((b) => b.id === openedBranch);
  // Paid at the door: only as a new purchase is recorded.
  const canPay = !made && !editing && hasPermission(me.user, "purchases.pay");
  const { here, error: hereError, reload } = useHere(canPay);
  const when = useWhen(reload);
  const [paid, setPaid] = useState("");
  // Their total was typed again on a saved purchase.
  const [retyped, setRetyped] = useState(false);
  const [pay, setPay] = useState<PayValues>(blankPay);

  const [shop, setShop] = useState<Shop | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [was, setWas] = useState<Draft | null>(null);
  const [errors, setErrors] = useState<Errors>({});
  const [bad, setBad] = useState<Partial<Record<string, LineField>>>({});
  const [fetched, setFetched] = useState<{ of: string; products: Bought } | null>(null);
  const [picker, setPicker] = useState(0);
  const [options, setOptions] = useState<ProductDetail | null>(null);
  const [note, setNote] = useState("");
  // The last barcode scanned that no product has.
  const [unknown, setUnknown] = useState("");
  const [product, setProduct] = useState<{ id?: string; barcode?: string } | null>(null);
  const [other, setOther] = useState<string | null>(null);
  const [photos, setPhotos] = useState<{ blob: Blob; url: string }[]>([]);
  const [busy, setBusy] = useState(false);
  const [frozen, setFrozen] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [doubt, setDoubt] = useState(false);
  const [question, setQuestion] = useState<Question | null>(null);
  const [asking, setAsking] = useState<null | "unsaved" | "lost">(null);
  const pending = useRef<Record<string, unknown>>({});
  const inFlight = useRef(false);
  const maybeSaved = useRef(false);
  // A request key to send again: after the question about the drawer's count.
  const key = useRef<string | null>(null);
  const products = useRef(new Map<string, Promise<ProductDetail>>());
  const scans = useRef(Promise.resolve());
  // Scans and picks whose product is not on its line yet.
  const looking = useRef(0);
  const focus = useRef<string | null>(null);
  // Typed, or chosen, by the person: the supplier's last switch no longer overrides it.
  const chosenGst = useRef(editing !== undefined);
  const form = useRef<HTMLFormElement>(null);

  const read = useCallback((id: string) => {
    let found = products.current.get(id);
    if (!found) {
      found = api<ProductDetail>("GET", `/products/${id}`);
      products.current.set(id, found);
      found.catch(() => products.current.delete(id));
    }
    return found;
  }, []);

  useEffect(() => {
    let newest = true;
    Promise.all([
      api<z.infer<typeof settingsResponse>>("GET", "/shop/settings"),
      api<BranchRow[]>("GET", "/branches"),
      api<Units>("GET", "/lists"),
      made ? Promise.resolve([]) : allSuppliers(),
      // A product that can't be read keeps what the purchase knows of it.
      Promise.all([...new Set(editing?.lines.map((l) => l.productId))].map((id) => read(id).catch(() => null))),
    ]).then(
      ([settings, branches, lists, suppliers, details]) => {
        if (!newest) return;
        const here = branches.find((b) => b.id === openedBranch);
        const whole = (unitId: string) => lists.units.find((u) => u.id === unitId)?.allowsDecimals === false;
        setShop({ units: lists.units, suppliers, costWithGst: editing ? editing.costWithGst : !(here && kindsFor(here).includes("gst")), pricesIncludeGst: settings.pricesIncludeGst });
        const start = editing
          ? draftFrom(editing, (variantId) => {
              const d = details.find((x) => x?.variants.some((v) => v.id === variantId));
              return d ? productOnLine(d, variantId, whole) : undefined;
            })
          : blankDraft(kind, today, supplierId);
        setDraft(start);
        setWas(start);
        setLoadError(null);
        // The supplier comes first; the product box would otherwise take the focus, and a phone's keyboard with it.
        if (!made && !editing && !supplierId) focus.current = "purchase-supplierId";
      },
      (failed: unknown) => newest && setLoadError(messageOf(failed)),
    );
    return () => {
      newest = false;
    };
    // Read once, and again only on Try again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt]);

  // What was bought from the chosen supplier before, and whether their prices came with GST.
  const chosen = draft?.supplierId ?? "";
  useEffect(() => {
    if (chosen === "") return;
    let newest = true;
    api<z.infer<typeof purchaseFormResponse>>("GET", `/purchases/form?supplierId=${chosen}`).then(
      (found) => {
        if (!newest) return;
        setFetched({ of: chosen, products: found.products });
        if (chosenGst.current) return;
        // Not under prices already typed.
        const set = (d: Draft | null) => d && (d.lines.some((l) => l.price.trim() !== "") ? d : { ...d, pricesWithGst: found.pricesWithGst });
        setDraft(set);
        setWas(set);
      },
      // The list is a help only.
      () => {},
    );
    return () => {
      newest = false;
    };
  }, [chosen]);

  const bought = fetched?.of === chosen ? fetched.products : [];

  // What the form shows belongs to the branch it was opened in.
  useEffect(() => {
    if (branchId === openedBranch) return;
    const unsure = inFlight.current || maybeSaved.current;
    toast(unsure ? "Branch changed. Check the purchases before you enter it again." : "Branch changed. Please start again.", unsure ? "error" : "info");
    onClose();
  }, [branchId, openedBranch, onClose]);

  const dirty = draft !== null && (JSON.stringify(draft) !== JSON.stringify(was) || photos.length > 0 || paid !== "");
  const atRisk = dirty || busy || frozen !== null;
  useEffect(() => {
    if (!atRisk) return;
    const warn = (event: BeforeUnloadEvent) => {
      if (!sessionHasEnded()) event.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [atRisk]);

  useEffect(() => {
    if (focus.current === null) return;
    const target = document.getElementById(focus.current);
    focus.current = null;
    target?.focus();
    target?.scrollIntoView?.({ block: "nearest" });
  });

  const patch = useCallback(
    (change: (d: Draft) => Draft) => {
      setDraft((d) => {
        if (d === null) return d;
        const next = change(d);
        // Their bill's total was for the figures as they were.
        // Changed back, it is theirs again.
        if (editing && was && !retyped) return { ...next, typedTotal: figuresChanged(was, next) ? "" : was.typedTotal };
        return next;
      });
    },
    [editing, was, retyped],
  );
  const set = (change: Partial<Draft>) => {
    if ("typedTotal" in change) setRetyped(true);
    if ("pricesWithGst" in change) chosenGst.current = true;
    patch((d) => ({ ...d, ...change }));
    setErrors((e) => withoutKeys(e, [...Object.keys(change), "billNo"]));
  };
  const setLine = useCallback(
    (key: string, change: Partial<Line>) => {
      patch((d) => ({ ...d, lines: d.lines.map((l) => (l.key === key ? { ...l, ...change } : l)) }));
      setErrors((e) => (e[`line:${key}`] ? withoutKeys(e, [`line:${key}`]) : e));
    },
    [patch],
  );
  const removeLine = useCallback((key: string) => patch((d) => ({ ...d, lines: d.lines.filter((l) => l.key !== key) })), [patch]);
  const reprice = useCallback((id: string) => setProduct({ id }), []);

  const wholeUnit = (unitId: string) => shop?.units.find((u) => u.id === unitId)?.allowsDecimals === false;
  // `more`: a scan, which adds one to the product's line.
  const add = (detail: ProductDetail, variantId: string, more = false, price?: { value: string; inPieces: boolean }) => {
    setOptions(null);
    if (!detail.countsStock) return setNote(`${detail.name} can't be bought here: its stock isn't counted.`);
    const on = productOnLine(detail, variantId, wholeUnit);
    patch((d) => {
      const next = addLine(d.lines, on, more);
      if (next.lines.length > MAX_PURCHASE_LINES) {
        setNote("One purchase can have up to 100 lines.");
        return d;
      }
      const line = next.lines.find((l) => l.key === next.key)!;
      setNote(line.qty === "1" ? `Added ${on.name}.` : `${on.name}: ${line.qty}.`);
      if (!more) focus.current = `purchase-line-${next.key}-qty`;
      return { ...d, lines: price && cost ? next.lines.map((l) => (l.key === next.key ? { ...l, price: price.value, inPieces: price.inPieces } : l)) : next.lines };
    });
    setErrors((e) => withoutKeys(e, ["lines"]));
  };
  const choose = async (productId: string, variantId: string | null, more = false, price?: { value: string; inPieces: boolean }) => {
    looking.current++;
    try {
      const detail = await read(productId);
      if (variantId === null && detail.variants.length > 1) return setOptions(detail);
      add(detail, variantId ?? detail.variants[0]!.id, more, price);
    } catch (failed) {
      setNote(messageOf(failed));
    } finally {
      looking.current--;
    }
  };

  const noProductHas = (code: string) => `No product has the barcode ${code}. It was not added.`;
  const lookUp = async (code: string) => {
    try {
      const items = await findProducts({ search: code, sort: "name", offset: "0" }, purchaseUse(me.user));
      const row = items.find((r) => r.variants.some((v) => v.barcode === code));
      if (!row) {
        setUnknown(code);
        return setNote(noProductHas(code));
      }
      await choose(row.id, row.variants.find((v) => v.barcode === code)!.id, true);
    } catch (failed) {
      setNote(`${code} was not added. ${messageOf(failed)}`);
    }
  };
  const over = product !== null || other !== null || newSupplier || away !== null;

  const choosing = (id: string, name: string) => {
    setShop((s) => s && (s.suppliers.some((x) => x.id === id) ? s : { ...s, suppliers: [...s.suppliers, { id, name, contact: "", phone: "", archived: false }] }));
    set({ supplierId: id });
    // What is owed to one just added, or just taken back, is not in the list that was read.
    if (financial && !shop?.suppliers.some((s) => s.id === id)) {
      api<SupplierDetail>("GET", `/suppliers/${id}`).then(
        ({ money }) => setShop((s) => s && { ...s, suppliers: s.suppliers.map((x) => (x.id === id ? { ...x, money } : x)) }),
        () => {},
      );
    }
  };
  // One that looks like the one being added. A put away supplier is not in the list, and nothing can be bought from them.
  const lookAlike = async (id: string, name: string) => {
    setNewSupplier(false);
    if (shop?.suppliers.some((s) => s.id === id)) return choosing(id, name);
    try {
      const found = await api<{ archived: boolean }>("GET", `/suppliers/${id}`);
      if (found.archived) setAway({ id, name });
      else choosing(id, name);
    } catch (failed) {
      setNote(`${name} was not chosen. ${messageOf(failed)}`);
    }
  };
  useScanKeys({
    held: () => inFlight.current || frozen !== null || question !== null || asking !== null,
    off: over,
    ignoreFast: true,
    onScan: (code) => {
      if (inFlight.current || frozen !== null || question !== null || asking !== null) return setNote(`${code} was scanned and not added.`);
      // One after another, so that two scans of a product make one line of two.
      looking.current++;
      scans.current = scans.current.then(() => lookUp(code)).finally(() => void looking.current--);
    },
    onBroken: setNote,
    onFieldEnter: (field) => {
      const fields = [...form.current!.querySelectorAll<HTMLElement>("input:not([type=file]), select, textarea")].filter((e) => !e.matches(":disabled"));
      fields[fields.indexOf(field) + 1]?.focus();
    },
  });

  const send = async (body: Record<string, unknown>) => {
    if (inFlight.current) return;
    inFlight.current = true;
    pending.current = body;
    setBusy(true);
    setFailure(null);
    setQuestion(null);
    setAsking(null);
    try {
      let saved: PurchaseDetail;
      let notes: string[];
      if (editing) {
        const answer = await api<Changed>("PUT", `/purchases/${editing.id}`, body);
        saved = answer.purchase;
        notes = changeNotes(answer);
      } else {
        const answer = await api<PurchaseDetail & { belowZero?: boolean }>("POST", "/purchases", body);
        saved = answer;
        notes = [...(answer.belowZero ? [BELOW_ZERO] : []), ...settledNotes(answer)];
      }
      if (!saved?.number) throw new ApiError("INTERNAL", 0, LOST);
      const unsent: Unsent[] = [];
      for (const [i, photo] of photos.entries()) {
        await api("PUT", `/purchases/${saved.id}/photos/${i + 1}`, photo.blob).catch(() => unsent.push({ no: i + 1, blob: photo.blob }));
      }
      maybeSaved.current = false;
      purchasesChanged();
      onSaved(saved, notes.length > 0 ? notes.join(" ") : null, unsent);
    } catch (failed) {
      const code: string = failed instanceof ApiError ? failed.code : "INTERNAL";
      if (code === "INTERNAL" || code === "BUSY") {
        maybeSaved.current = true;
        setFrozen(code === "BUSY" ? messageOf(failed) : LOST);
        return;
      }
      setFrozen(null);
      const message = messageOf(failed);
      const details = (failed as ApiError).details as { purchaseId?: string; number?: string; opens?: boolean; typed?: string; sum?: string; owed?: string; advance?: string } | undefined;
      const m = (amount: string) => money(amount, currency);
      // The same request, with the answer, once the person has chosen it.
      if (when.refused(failed)) key.current = body.requestKey as string;
      // The API writes money without its sign. At the door, what is owed already counts this bill.
      if (code === "MORE_THAN_OWED") {
        const owed = details?.owed && Number(details.owed) > 0 ? m(details.owed) : "nothing";
        const text = details?.advance ? `With this bill you would owe them ${owed}, so ${m(details.advance)} of what you pay would be an advance. Save anyway?` : message;
        setQuestion({ text, patch: { pay: { ...(body.pay as object), anyway: true } } });
      } else if (code === "TOTAL_DIFFERS") {
        const text = details?.typed && details.sum ? `Their bill says ${m(details.typed)}, but the lines add up to ${m(details.sum)}. Save anyway?` : message;
        setQuestion({ text, patch: { typedAnyway: true } });
      }
      else if (code === "PURCHASE_SAME_BILL") {
        setQuestion({ text: message, patch: { sameBillAnyway: true }, ...(details?.opens && { other: { id: details.purchaseId!, number: details.number! } }) });
      } else {
        // A definite no: the next Save is a new request. An earlier try whose answer was lost may still be there.
        if (maybeSaved.current && code !== "VALIDATION") setDoubt(true);
        setFailure(code === "PURCHASE_CHANGED" ? "This purchase was changed by someone else. Close it and look: your change may already be saved." : code === "BRANCH_CLOSED" ? "This branch is closed. Open it first." : message);
        if (code === "PURCHASE_CHANGED") {
          setChangedBy(true);
          onStale?.();
        }
        else onRefused(failed, refresh);
      }
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };

  const save = () => {
    if (inFlight.current || frozen !== null || draft === null) return;
    if (looking.current > 0) return setNote("Still adding a product. Press Save again.");
    const out = draftBody(draft, { cost, today });
    const found: Errors = { ...out.errors };
    let payment: object | undefined;
    if (canPay && paid.trim() !== "") {
      const amount = positiveMoney.safeParse(paid.trim());
      if (!amount.success) found.paid = "Enter an amount above 0, or leave it empty.";
      else if (here === null) found.paid = hereError === null ? "Still loading the drawer's details. Press Save again in a moment." : "The drawer's details could not be loaded. Press Try again.";
      else {
        const date = pay.date ?? today;
        const made = paymentOf(pay, amount.data, date, { today, accounts: here.accounts.filter((a) => !a.archived).length, lastCountAt: here.lastCountAt, timezone, when: when.value(date, here.lastCountAt, timezone) });
        if (made.problem) found.payParts = made.problem;
        if (made.cashProblem) found.cash = made.cashProblem;
        if (made.pay) payment = { amount: amount.data, ...made.pay };
      }
    }
    setErrors(found);
    setBad(out.bad);
    setDoubt(false);
    const first = Object.keys(found)[0];
    if (!out.body || first !== undefined) {
      focus.current = first === "lines" ? "purchase-none" : first!.startsWith("line:") ? `purchase-line-${first!.slice(5)}-${out.bad[first!.slice(5)]}` : `purchase-${first}`;
      return;
    }
    maybeSaved.current = false;
    const requestKey = key.current ?? crypto.randomUUID();
    key.current = null;
    void send({ requestKey, ...(editing && { version }), ...out.body,
      // Emptied on a saved purchase: none, not "as the days to pay give it".
      ...(editing && was!.dueDate !== "" && draft.dueDate === "" && { dueDate: null }), ...(payment && { pay: payment }) });
  };

  const requestClose = () => {
    if (inFlight.current) return;
    if (frozen !== null) setAsking("lost");
    else if (dirty) setAsking("unsaved");
    else onClose();
  };

  const title = editing ? `Change ${editing.number}` : made ? "Made here" : "New purchase";
  const amount = (paise: bigint) => money(formatMoney(paise), currency);
  const sums = draft && cost ? totalsOf(draft, shop?.costWithGst) : null;
  const supplierRow = shop?.suppliers.find((s) => s.id === chosen);
  const balance = supplierRow?.money ? signedPaise(supplierRow.money.balance) : 0n;
  // Their bills, for what "Paid now" does: known only with suppliers.financial.
  const books = useGet<SupplierDetail>(canPay && financial && chosen !== "" && paid.trim() !== "" ? `/suppliers/${chosen}` : null).data?.money;
  const paying = books && sums?.final ? paidNow(books, sums.owed, draft!.billDate, paid) : null;

  const compareText = (line: Line, value: bigint | null): string | null => {
    const c = shop && costCheck(line, value, shop);
    if (!c) return null;
    const m = (t: string) => money(t, currency);
    const basis = c.compared === c.sell ? "" : ` (${m(c.compared)} ${shop.costWithGst ? "with" : "without"} GST)`;
    return `Cost ${c.was === null || c.was === c.now ? m(c.now) : `${m(c.was)} → ${m(c.now)}`}, you sell at ${m(c.sell)}${basis}`;
  };

  const small = (id: keyof Draft, label: string) => (
    <TextBox id={`purchase-${id}`} label={label} inputMode="decimal" autoComplete="off" value={draft![id] as string} frozen={false} onChange={(v) => set({ [id]: v })} error={errors[id]} />
  );
  const check = (id: "later" | "noBill", label: string) => (
    <label className="flex min-h-12 cursor-pointer items-center gap-2 text-[15px] font-medium text-ink">
      <input type="checkbox" className="!h-5 !w-5 shrink-0 accent-primary-ink" checked={draft![id]} onChange={(e) => set({ [id]: e.target.checked, ...(e.target.checked && { [id === "later" ? "noBill" : "later"]: false, billNo: "" }) })} />
      {label}
    </label>
  );

  return (
    <>
      {/* The dialog fills the window: a bill has many lines. */}
      <div className="[&_[role=dialog]]:h-dvh [&_[role=dialog]]:!max-h-dvh [&_[role=dialog]]:!max-w-[1100px] sm:[&_[role=dialog]]:h-[calc(100dvh-24px)]">
        <Modal title={me.branches.length > 1 && branch ? `${title} · ${branch.name}` : title} onClose={requestClose} busy={busy}>
          {loadError !== null && <RetryNotice message={loadError} onRetry={() => (setLoadError(null), setAttempt((n) => n + 1))} />}
          {(shop === null || draft === null) && loadError === null && (
            <p role="status" className="flex items-center gap-2 text-[14px] text-ink-muted">
              <Loader2 size={16} className="animate-spin" aria-hidden /> Loading…
            </p>
          )}
          {shop !== null && draft !== null && (
            <form ref={form} noValidate onSubmit={(event) => event.preventDefault()} className="@container flex min-h-[calc(100%-60px)] flex-col gap-4">
              <fieldset disabled={busy || frozen !== null || question !== null} className="min-w-0 space-y-4 border-0 p-0">
                {!made && (
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="min-w-0">
                      <label htmlFor="purchase-supplierId" className={labelClass}>
                        Supplier
                      </label>
                      <select id="purchase-supplierId" className={selectClass} value={draft.supplierId} onChange={(e) => set({ supplierId: e.target.value })} {...fieldAria("purchase-supplierId", { error: errors.supplierId })}>
                        <option value="">Choose</option>
                        {shop.suppliers.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name}
                          </option>
                        ))}
                        {editing?.supplierId && !shop.suppliers.some((s) => s.id === editing.supplierId) && <option value={editing.supplierId}>{editing.supplierName}</option>}
                      </select>
                      <FieldNotes
                        id="purchase-supplierId"
                        error={errors.supplierId}
                        hint={balance === 0n ? undefined : balance > 0n ? `You owe them ${amount(balance)}${supplierRow!.money!.final ? "" : ", not final"}` : `They owe you ${amount(-balance)}`}
                      />
                      {canAddSupplier && (
                        <button type="button" aria-haspopup="dialog" onClick={(e) => (e.currentTarget.focus(), setNewSupplier(true))} className="min-h-11 text-[14px] text-link">
                          New supplier
                        </button>
                      )}
                    </div>
                    <TextBox id="purchase-billDate" label="Bill date" type="date" max={today} value={draft.billDate} frozen={false} onChange={(billDate) => set({ billDate })} error={errors.billDate} />
                    <div className="min-w-0 sm:col-span-2">
                      <div className="flex flex-wrap items-end gap-x-5 gap-y-1">
                        <div className="min-w-[200px] flex-1">
                          <TextBox id="purchase-billNo" label="Bill number" autoComplete="off" maxLength={40} value={draft.billNo} frozen={false} disabled={draft.later || draft.noBill} onChange={(billNo) => set({ billNo })} error={errors.billNo} />
                        </div>
                        {check("later", "Comes later")}
                        {check("noBill", "No bill")}
                      </div>
                    </div>
                  </div>
                )}
                {made && <TextBox id="purchase-billDate" label="Day" type="date" max={today} value={draft.billDate} frozen={false} onChange={(billDate) => set({ billDate })} error={errors.billDate} />}
                {!cost && <p className="rounded-2xl bg-warn-bg px-3.5 py-2.5 text-[14px] font-medium text-ink">{`The ${made ? "costs" : "prices"} will be added by someone else.`}</p>}
                {cost && !made && (
                  <label className="flex min-h-11 cursor-pointer items-center gap-3 text-[15px] font-medium text-ink">
                    <input type="checkbox" role="switch" className="!h-5 !w-5 shrink-0 accent-primary-ink" checked={draft.pricesWithGst} onChange={(e) => set({ pricesWithGst: e.target.checked })} />
                    Prices include GST
                  </label>
                )}

                <div className="space-y-2">
                  <ProductPicker
                    key={picker}
                    use={purchaseUse(me.user)}
                    onNew={canCreate ? (barcode) => setProduct({ barcode }) : undefined}
                    onChoose={(row, variantId) => {
                      // Enter on a barcode (a scanner) counts one more; a press on a result gives a line of its own.
                      void choose(row.id, variantId, variantId !== null);
                      setPicker((n) => n + 1);
                    }}
                  />
                  <div className="flex flex-wrap items-start gap-2">
                    {canCreate && (
                      <button type="button" aria-haspopup="dialog" onClick={(e) => (e.currentTarget.focus(), setProduct({}))} className={secondaryButton}>
                        New product
                      </button>
                    )}
                    {bought.length > 0 && (
                      <details className="min-w-0 flex-1 basis-60">
                        <summary className={`${secondaryButton} w-fit cursor-pointer list-none`}>{`Bought before (${bought.length})`}</summary>
                        <ul className="mt-2 max-h-72 divide-y divide-line-soft overflow-y-auto rounded-xl border border-line">
                          {bought.map((b) => (
                            <li key={b.variantId}>
                              <button
                                type="button"
                                onClick={() => void choose(b.productId, b.variantId, false, b.price != null ? { value: b.price, inPieces: b.inPieces } : undefined)}
                                className="flex min-h-11 w-full flex-wrap items-center justify-between gap-x-3 px-3 py-2 text-left"
                              >
                                <span className="min-w-0 font-medium text-ink [overflow-wrap:anywhere]">{b.name}</span>
                                <span className="num text-[14px] text-ink-muted">{b.price != null ? `${money(b.price, currency)} per ${b.unitName} · ${dayText(b.on)}` : dayText(b.on)}</span>
                              </button>
                            </li>
                          ))}
                        </ul>
                      </details>
                    )}
                  </div>
                  {options !== null && (
                    <div role="group" aria-label={`Which ${options.name}?`} className="space-y-2 rounded-xl border border-line p-3">
                      <p className="text-[15px] font-semibold text-ink [overflow-wrap:anywhere]">{`Which ${options.name}?`}</p>
                      <div className="flex flex-wrap gap-2">
                        {options.variants.map((v) => (
                          <button key={v.id} type="button" onClick={() => add(options, v.id)} className={`${secondaryButton} min-w-0 [overflow-wrap:anywhere]`}>
                            {variantLabel(v.optionValues)}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                <div>
                  {draft.lines.length === 0 ? (
                    <p id="purchase-none" tabIndex={-1} className={`text-[14px] ${errors.lines ? "font-semibold text-ink" : "text-ink-muted"}`} role={errors.lines ? "alert" : undefined}>
                      {errors.lines ?? "No products yet. Scan or search to add one."}
                    </p>
                  ) : (
                    <>
                    <LineHeadings cost={cost} made={made} />
                    <ul aria-label="Products" className="divide-y divide-line-soft border-y border-line-soft">
                      {draft.lines.map((line, i) => (
                        <PurchaseLine
                          key={line.key}
                          line={line}
                          cost={cost}
                          made={made}
                          today={today}
                          error={errors[`line:${line.key}`]}
                          bad={bad[line.key]}
                          total={sums && sums.lines[i]!.value !== null ? amount(sums.lines[i]!.total) : null}
                          compare={sums ? compareText(line, sums.lines[i]!.value) : null}
                          canReprice={canReprice}
                          onChange={setLine}
                          onRemove={removeLine}
                          onReprice={reprice}
                        />
                      ))}
                    </ul>
                    </>
                  )}
                </div>

                {cost && !made && (
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                    {small("charges", "Other charges")}
                    {small("discount", "Discount")}
                    <div className="min-w-0 max-sm:col-span-2">
                      {small("typedTotal", "Their bill says")}
                      {editing?.amounts?.typedTotal && draft.typedTotal === "" && !retyped && <p className="mt-1.5 text-[13px] text-ink-muted">{"The figures changed: type their bill's total again."}</p>}
                    </div>
                  </div>
                )}
                {canPay && (
                  <div className="space-y-3">
                    <TextBox id="purchase-paid" label="Paid now (optional)" inputMode="decimal" autoComplete="off" value={paid} frozen={false} onChange={(v) => (setPaid(v), setErrors((e) => withoutKeys(e, ["paid", "payParts"])))} error={errors.paid} />
                    {paid.trim() !== "" && (
                      <>
                        {paying && (
                          <p className="num text-[14px] font-medium text-ink">
                            {[
                              paying.left > 0n ? `Left to pay on this bill ${amount(paying.left)}.` : "This bill will be paid.",
                              paying.others > 0n ? `${amount(paying.others)} goes to other bills.` : "",
                              paying.ahead > 0n ? `${amount(paying.ahead)} will be paid ahead.` : "",
                            ].filter(Boolean).join(" ")}
                          </p>
                        )}
                        <PayFields values={pay} onChange={(change) => (setPay((v) => ({ ...v, ...change })), setErrors((e) => withoutKeys(e, ["payParts"])))} here={here} amount={paid.trim()} error={errors.payParts} />
                        {here === null && <HereLoading error={hereError} onRetry={reload} />}
                        <DayField id="purchase-paidDate" label="Day it was paid" value={pay.date ?? today} today={today} min={firstDay(today)} onChange={(date) => setPay((v) => ({ ...v, date }))} />
                        <div id="purchase-cash" tabIndex={-1}>
                          <WhenQuestion values={pay} date={pay.date ?? today} here={here} when={when} />
                        </div>
                      </>
                    )}
                  </div>
                )}
                {!made && financial && <TextBox id="purchase-dueDate" label="Due date (optional)" type="date" min={draft.billDate} value={draft.dueDate} frozen={false} onChange={(dueDate) => set({ dueDate })} />}
                <div className="min-w-0">
                  <label htmlFor="purchase-note" className={labelClass}>
                    Note (optional)
                  </label>
                  <textarea id="purchase-note" rows={2} maxLength={200} value={draft.note} onChange={(e) => set({ note: e.target.value })} className={textareaClass} />
                </div>
                {!made && !editing && (
                  <div className="space-y-2">
                    <div className="flex flex-wrap gap-2">
                      {photos.map((photo, i) => (
                        <div key={photo.url} className="space-y-1">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={photo.url} alt={`Photo ${i + 1}`} width={80} height={80} className="h-20 w-20 rounded-xl object-cover" />
                          <button type="button" className="min-h-11 text-[13px] text-link" onClick={() => setPhotos((all) => all.filter((p) => p !== photo))}>
                            Remove
                          </button>
                        </div>
                      ))}
                    </div>
                    {photos.length < MAX_PURCHASE_PHOTOS && <PhotoPicker label="Photo of the bill (optional)" onPick={(blob) => setPhotos((all) => [...all, { blob, url: URL.createObjectURL(blob) }])} />}
                  </div>
                )}
              </fieldset>

              {/* The sum and Save stay at the foot, above what is scrolled. */}
              <div className="sticky -bottom-5 z-10 -mx-5 -mb-5 mt-auto space-y-2 border-t border-line bg-panel px-5 py-3">
                <p role="status" className={note === "" ? "sr-only" : "text-[14px] font-medium text-ink [overflow-wrap:anywhere]"}>
                  {note}
                </p>
                {canCreate && note === noProductHas(unknown) && frozen === null && !busy && (
                  <button type="button" aria-haspopup="dialog" onClick={(e) => (e.currentTarget.focus(), setProduct({ barcode: unknown }))} className={secondaryButton}>
                    New product with this barcode
                  </button>
                )}
                {frozen !== null && (
                  <FrozenLine frozen={frozen} busy={busy} lostAsk={asking === "lost"} close={requestClose} keepOpen={() => setAsking(null)} retry={() => void send(pending.current)} closeAfterLost={onClose} closeWarning="Your last try may have gone through. Close and check the purchases before you enter it again." />
                )}
                {failure !== null && (
                  <p role="alert" className={alertBox}>
                    {failure}
                  </p>
                )}
                {changedBy && editing && (
                  <button type="button" aria-haspopup="dialog" onClick={(e) => (e.currentTarget.focus(), setOther(editing.id))} className={secondaryButton}>
                    Look at what it says now
                  </button>
                )}
                {doubt && (
                  <p role="alert" className={alertBox}>
                    Your first try may have been saved. Check the purchases before you enter it again.
                  </p>
                )}
                {Object.keys(errors).length > 0 && (
                  <p role="alert" className="text-[14px] font-semibold text-ink [overflow-wrap:anywhere]">
                    {Object.values(errors)[0]}
                  </p>
                )}
                {question !== null && (
                  <div className={`space-y-2 ${alertBox}`}>
                    <p role="alert">
                      {question.text}
                    </p>
                    <div className="flex flex-wrap gap-2.5">
                      <button autoFocus type="button" onClick={() => setQuestion(null)} className={secondaryButton}>
                        Back
                      </button>
                      {question.other && (
                        <button type="button" aria-haspopup="dialog" onClick={(e) => (e.currentTarget.focus(), setOther(question.other!.id))} className={secondaryButton}>
                          {`Look at ${question.other.number}`}
                        </button>
                      )}
                      <button type="button" onClick={() => void send({ ...pending.current, ...question.patch })} className={primaryButton}>
                        Save anyway
                      </button>
                    </div>
                  </div>
                )}
                {asking === "unsaved" && (
                  <div className="space-y-3 rounded-xl border border-line p-3.5">
                    <p role="alert" className="text-[14px] font-semibold text-ink">
                      Close without saving? Your changes will be lost.
                    </p>
                    <div className="flex gap-2.5">
                      <button autoFocus type="button" onClick={() => setAsking(null)} className={`${secondaryButton} flex-1`}>
                        Keep editing
                      </button>
                      <button type="button" onClick={onClose} className={`${primaryButton} flex-1`}>
                        Close without saving
                      </button>
                    </div>
                  </div>
                )}
                {question === null && asking === null && frozen === null && (
                  <div className="flex flex-wrap items-center justify-end gap-x-4 gap-y-2">
                    {sums && (
                      <p className="num mr-auto min-w-0">
                        <span className="block text-[26px] leading-tight font-bold text-ink [overflow-wrap:anywhere]">{`Total ${amount(sums.owed)}`}</span>
                        {!sums.final && <span className="block text-[13px] text-ink-muted">{`Not final: a ${made ? "cost" : "price"} is missing.`}</span>}
                        {sums.off && <span className="block text-[13px] font-semibold text-ink">{`The lines add up to ${amount(sums.sum)}.`}</span>}
                        {sums.final && sums.rounding !== 0n && !sums.off && <span className="block text-[13px] text-ink-muted">{`Rounding ${formatSignedMoney(sums.rounding)}`}</span>}
                      </p>
                    )}
                    {/* A phone has the close button at the top, and the foot keeps to one row. */}
                    <button type="button" onClick={requestClose} disabled={busy} className={`${secondaryButton} max-sm:!hidden`}>
                      Cancel
                    </button>
                    <button type="button" onClick={save} aria-disabled={busy} className={`${primaryButton} aria-disabled:opacity-60`}>
                      {busy && <Loader2 size={16} className="animate-spin" aria-hidden />}
                      {editing ? "Save changes" : made ? "Save" : "Save purchase"}
                    </button>
                  </div>
                )}
              </div>
            </form>
          )}
        </Modal>
      </div>
      {newSupplier && (
        <SupplierForm
          onClose={() => setNewSupplier(false)}
          onSaved={(id, name) => {
            choosing(id, name);
            setNewSupplier(false);
          }}
          otherText="Use"
          onOther={(id, name) => void lookAlike(id, name)}
        />
      )}
      {away !== null && (
        <ActionDialog
          title={mayTakeBack ? `Take ${away.name} back?` : away.name}
          path={`/suppliers/${away.id}/archive`}
          check="the suppliers"
          submit={mayTakeBack ? "Take back" : null}
          dirty={false}
          draft={() => ({ archived: false })}
          onClose={() => setAway(null)}
          onSaved={() => {
            choosing(away.id, away.name);
            setAway(null);
          }}
        >
          <p className="text-[14px] text-ink [overflow-wrap:anywhere]">{`${away.name} is put away, so nothing can be bought from them.${mayTakeBack ? "" : " Someone who may take suppliers back has to do that first."}`}</p>
        </ActionDialog>
      )}
      {product !== null && (
        <ProductModal
          noOpening
          ownUse={!createsForSale}
          productId={product.id}
          barcode={product.barcode}
          onClose={() => setProduct(null)}
          onDone={() => {}}
          onSaved={(id) => {
            products.current.delete(id);
            // A new product is saved again after its photo failed: it is on its line by then.
            if (!product.id && !draft?.lines.some((l) => l.product.productId === id)) {
              // The barcode it was made with is no longer one that nobody has.
              if (product.barcode) setPicker((n) => n + 1);
              return void choose(id, null);
            }
            // A changed price: every line of the product shows it.
            void read(id).then(
              (d) => setDraft((now) => now && { ...now, lines: now.lines.map((l) => (l.product.productId === id ? { ...l, product: productOnLine(d, l.product.variantId, wholeUnit) } : l)) }),
              (failed: unknown) => setNote(messageOf(failed)),
            );
          }}
        />
      )}
      {other !== null && <PurchaseView id={other} onClose={() => setOther(null)} onChanged={() => {}} />}
    </>
  );
}
