"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Loader2 } from "lucide-react";
import type { z } from "zod";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { primaryButton, secondaryButton } from "@/components/feature/settings/Field.tsx";
import { fieldErrors, onRefused, withoutKeys, type Errors } from "@/components/feature/settings/form.ts";
import { Modal } from "@/components/ui/Modal.tsx";
import { ApiError, api, messageOf } from "@/lib/api.ts";
import { useBranch } from "@/lib/branch-store.ts";
import { BLANK_FIELDS, PAST_DATE, amountProblem, chooseText, isLossNow, isPast, lostAnswer, measureOf, normalizedQty, rightFor, savedMessage, variantLabel, type Fields, type Reason, type Unit } from "@/lib/stock-form.ts";
import { toast } from "@/lib/ui-store.ts";
import { todayIn } from "@/shared/stock-rules.ts";
import { useBody, type UseBody } from "@/shared/consumable-schemas.ts";
import { hasPermission } from "@/shared/permissions.ts";
import { stockInBody, stockOutBody, type StockInBody, type StockOutBody, type productRow } from "@/shared/product-schemas.ts";
import { FrozenLine, LOST } from "./FrozenLine.tsx";
import { RetryNotice } from "./RetryNotice.tsx";
import { useScanKeys } from "./scanKeys.ts";
import { ProductModal } from "./ProductModal.tsx";
import { ProductPicker, type PickerStart } from "./ProductPicker.tsx";
import { StockMovementFields, type Detail } from "./StockMovementFields.tsx";

type Row = z.infer<typeof productRow>;
type Lists = { units: Unit[]; reasons: Reason[] };
type Answer = { variantId: string; stock: { packs: string; loose: string }; status: string };
export type Mode = "in" | "out" | "use";
type Body = StockInBody | StockOutBody | UseBody;
const BODY = { in: stockInBody, out: stockOutBody, use: useBody } as const;
const PATH: Record<Mode, string> = { in: "/stock/in", out: "/stock/out", use: "/consumables/use" };

// Where focus goes after a refused save: the first field, in form order, that has a problem.
const FIELD_ORDER: [keyof Errors, string][] = [
  ["variantId", "stock-variant"],
  ["qty", "stock-qty"],
  ["expiryDate", "stock-date"],
  ["reasonId", "stock-reason"],
  ["source", "stock-source"],
  ["notes", "stock-notes"],
];
const TITLE: Record<Mode, string> = { in: "Stock in", out: "Stock out", use: "Use" };
const SAVE: Record<Mode, string> = { in: "Save stock in", out: "Save stock out", use: "Save use" };
// Refusals the API gives after it has looked for the request's key: a saved first try would have answered with success
// instead. Any other refusal can come before that look, so it says nothing about the first try.
const AFTER_KEY_CHECK = ["NOT_ENOUGH_STOCK", "NOT_FOUND", "VALIDATION"];

// One stock-in, stock-out or use line, for a product chosen here or given. Open from the header it stays open after each save,
// with the search box ready; opened for a product it closes after a save. A lost answer freezes the line: the same
// request is sent again with Try again, and it is never sent with a new key until the answer is a save or a refusal.
// `onScanned` takes a scan made while a line opened for a product was saving: this dialog has no search box for it.
export function StockMovementModal({
  mode,
  productId,
  onClose,
  onDone,
  onScanned,
  note,
}: {
  mode: Mode;
  productId?: string;
  onClose: () => void;
  onDone: () => void;
  onScanned?: (text: string, complete: boolean) => void;
  // A line over the form while nothing is typed in it.
  note?: ReactNode;
}) {
  const { me, refresh } = useSession();
  const activeBranchId = useBranch((state) => state.activeBranchId);
  const [openedBranch] = useState(activeBranchId);
  const branch = me.branches.find((b) => b.id === activeBranchId);
  const title = `${TITLE[mode]}${me.branches.length > 1 && branch ? ` · ${branch.name}` : ""}`;
  const today = todayIn(me.shop.timezone);
  const [lists, setLists] = useState<Lists | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  // Who can be named as taking what is used. Only a help: without it the use is saved with no name.
  const [people, setPeople] = useState<{ id: string; name: string }[]>([]);
  // The chosen product; `locked` when a scanned barcode chose the variant.
  const [chosen, setChosen] = useState<{ detail: Detail; locked: boolean } | null>(null);
  const product = chosen?.detail ?? null;
  const variantLocked = chosen?.locked ?? false;
  const [loadingProduct, setLoadingProduct] = useState(productId !== undefined);
  const [productError, setProductError] = useState<{ id: string; message: string } | null>(null);
  const [pickerStart, setPickerStart] = useState<PickerStart>({ text: "", mode: "keep" });
  const [baseline, setBaseline] = useState<Fields>(BLANK_FIELDS);
  const [fields, setFields] = useState<Fields>(BLANK_FIELDS);
  const [errors, setErrors] = useState<Errors>({});
  const [refusedQty, setRefusedQty] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  // The message of a frozen line (a lost answer or BUSY); null while the form is free.
  const [frozen, setFrozen] = useState<string | null>(null);
  const [lostAsk, setLostAsk] = useState(false);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  // A line was refused after a lost answer, and may have been saved all the same.
  const [doubt, setDoubt] = useState(false);
  // The last line saved from the header, and a scan that a failed save left unused.
  const [saved, setSaved] = useState<string | null>(null);
  const [unused, setUnused] = useState<string | null>(null);
  // The barcode of the product being made, for a scan that no product has.
  const [making, setMaking] = useState<string | null>(null);
  const pending = useRef<Body | null>(null);
  const queued = useRef<string | null>(null);
  // An answer for the pending line was lost, or was BUSY, which can also mean a connection lost while saving.
  const maybeSaved = useRef(false);
  const focusProblem = useRef(false);
  const focusFirst = useRef(false);
  const chooseSeq = useRef(0);
  const cameFrom = useRef<Element | null>(null);
  const saveRef = useRef<HTMLButtonElement>(null);
  const noteRef = useRef<HTMLParagraphElement>(null);
  const inFlight = useRef(false);
  const fixed = productId !== undefined;

  // The newest choice wins: an older answer, a failure included, is dropped.
  const fetchProduct = (id: string, variantId: string | null, seq: number) => {
    const kept = mode === "in" ? fields.source : "";
    api<Detail>("GET", `/products/${id}`).then(
      (d) => {
        if (seq !== chooseSeq.current) return;
        const start: Fields = { ...BLANK_FIELDS, source: kept, variantId: variantId ?? (d.variants.length === 1 ? d.variants[0].id : "") };
        setLoadingProduct(false);
        setChosen({ detail: d, locked: variantId !== null });
        setFields(start);
        setBaseline(start);
        focusFirst.current = true;
      },
      (failed: unknown) => {
        if (seq !== chooseSeq.current) return;
        setLoadingProduct(false);
        setProductError({ id, message: messageOf(failed) });
      },
    );
  };
  const chooseProduct = (id: string, variantId: string | null = null) => {
    setLoadingProduct(true);
    setProductError(null);
    fetchProduct(id, variantId, ++chooseSeq.current);
  };
  // Something new is typed or scanned: a product still on its way is no longer wanted.
  const dropChoice = () => {
    chooseSeq.current++;
    setLoadingProduct(false);
    setProductError(null);
  };

  useEffect(() => {
    api<Lists>("GET", "/lists").then(setLists, (failed: unknown) => setListError(messageOf(failed)));
  }, [attempt]);

  useEffect(() => {
    if (mode !== "use") return;
    api<{ people: { id: string; name: string }[] }>("GET", "/assets/people").then(
      (read) => setPeople(read.people),
      () => {},
    );
  }, [mode]);

  useEffect(() => {
    if (productId !== undefined) fetchProduct(productId, null, ++chooseSeq.current);
    // chooseProduct only reads the form's source, which is empty when a product is first given.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [productId]);

  // A branch change while the form is open closes it: the stock it shows belongs to the other branch.
  useEffect(() => {
    if (activeBranchId === openedBranch) return;
    toast("Branch changed. Please start again.", "info");
    onClose();
  }, [activeBranchId, openedBranch, onClose]);

  const reasonIsLoss = lists?.reasons.find((r) => r.id === fields.reasonId)?.isLoss ?? false;
  // What the form sends. A repeat after a lost answer sends the stored body, so this is only read for a new line.
  const payload = () => {
    const base = {
      variantId: fields.variantId,
      qty: normalizedQty(fields.qty),
      inPieces: product?.packSize != null && fields.count === "pieces",
    };
    if (mode === "in") {
      return { ...base, expiryDate: product?.tracksExpiry && !fields.noDate ? fields.date : null, source: fields.source, notes: fields.notes };
    }
    if (mode === "use") return { ...base, personId: fields.personId || null, notes: fields.notes };
    return { ...base, reasonId: fields.reasonId, isLoss: isLossNow(fields.loss, reasonIsLoss), notes: fields.notes };
  };
  const dirty = product !== null && JSON.stringify(fields) !== JSON.stringify(baseline);

  const finish = () => onClose();
  const requestClose = () => {
    if (busy) return;
    if (frozen === null && !dirty) return finish();
    if (!asking && !lostAsk) cameFrom.current = document.activeElement;
    if (frozen !== null) setLostAsk(true);
    else setAsking(true);
  };
  const closeAfterLost = () => {
    onDone();
    finish();
  };

  // What to check a typed quantity against.
  const amountCheck = () => {
    const measured = measureOf(product!, fields.count, lists?.units ?? null);
    return amountProblem(fields.qty, { unit: measured.name, wholeUnit: measured.wholeUnit, pieces: measured.pack ? product!.pieceUnitName ?? "pieces" : null });
  };

  const keys = useScanKeys({
    off: making !== null,
    held: () => inFlight.current || frozen !== null,
    onScan: (text) => {
      if (inFlight.current) queued.current = text;
      else setUnused(text);
    },
    // Enter in the quantity checks it and moves on to Save. In any other field it does nothing: there it may end a scan.
    onFieldEnter: (input) => {
      if (input.id !== "stock-qty") return;
      const problem = fields.qty.trim() !== "" ? amountCheck() : null;
      if (problem === null) return saveRef.current?.focus();
      setErrors((e) => ({ ...e, qty: problem }));
      input.select();
    },
  });

  // Declared before the next effect, so a problem found by a save takes the focus over this.
  useEffect(() => {
    if (asking || lostAsk || !(cameFrom.current instanceof HTMLElement)) return;
    cameFrom.current.focus();
    cameFrom.current = null;
  }, [asking, lostAsk]);
  // After a refused save: the first field with a problem, its text selected. If Try again took the focus with it, Save.
  useEffect(() => {
    if (!focusProblem.current) return;
    focusProblem.current = false;
    const first = FIELD_ORDER.find(([key]) => errors[key] !== undefined || (key === "qty" && refusedQty !== null));
    const target = first ? document.getElementById(first[1]) : document.activeElement === document.body ? saveRef.current : null;
    target?.focus();
    if (target instanceof HTMLInputElement) target.select();
  }, [errors, refusedQty, formError]);
  useEffect(() => {
    if (unused !== null) noteRef.current?.scrollIntoView?.({ block: "nearest" });
  }, [unused]);
  // A product that has arrived: its first open question gets focus, the variant else the quantity.
  useEffect(() => {
    if (product === null || !focusFirst.current) return;
    focusFirst.current = false;
    (document.getElementById("stock-variant") ?? document.getElementById("stock-qty"))?.focus();
  }, [product]);
  const set = (patch: Partial<Fields>) => {
    setFields((f) => ({ ...f, ...patch }));
    setErrors((e) => withoutKeys(e, Object.keys(patch)));
    if ("qty" in patch || "variantId" in patch || "count" in patch) setRefusedQty(null);
  };

  // Back to choosing a product.
  const leaveLine = () => {
    setChosen(null);
    setErrors({});
    setRefusedQty(null);
    setFormError(null);
    setUnused(null);
  };

  const reloadProduct = (id: string) =>
    api<Detail>("GET", `/products/${id}`).then(
      (detail) => setChosen((c) => c && { ...c, detail }),
      (failed: unknown) => setFormError(messageOf(failed)),
    );

  // One request. A lost answer or BUSY freezes the line with the same body, and so the same key, until a true answer.
  // A scan that arrived while it ran is searched after a save, and otherwise named as not used.
  const send = async (sent: Body) => {
    if (product === null) return;
    const line = product;
    inFlight.current = true;
    queued.current = null;
    cameFrom.current = null;
    setLostAsk(false);
    setBusy(true);
    setErrors({});
    setRefusedQty(null);
    setFormError(null);
    setUnused(null);
    try {
      const answer = await api<Answer>("POST", PATH[mode], sent);
      pending.current = null;
      setFrozen(null);
      setDoubt(false);
      const v = line.variants.find((x) => x.id === answer.variantId) ?? line.variants[0];
      const message = savedMessage(mode, sent, line, v.optionValues, answer.stock);
      // A scan still coming in moves to the search box with what it has so far.
      const half = keys.takePartial();
      const scanned = half || queued.current;
      onDone();
      if (fixed) {
        toast(message, "success");
        if (scanned) onScanned?.(scanned, half === "");
        finish();
      } else {
        setSaved(message);
        setPickerStart(scanned ? { text: scanned, mode: half ? "typing" : "search" } : { ...pickerStart, mode: "keep" });
        leaveLine();
        setFields((f) => ({ ...BLANK_FIELDS, source: mode === "in" ? f.source : "" }));
      }
    } catch (failure) {
      setUnused(queued.current);
      if (lostAnswer(failure)) {
        maybeSaved.current = true;
        setFrozen(LOST);
      } else if (failure instanceof ApiError && failure.code === "BUSY") {
        maybeSaved.current = true;
        setFrozen(failure.message);
      } else {
        // A definite answer: the line is free again, and the next Save has a new key.
        pending.current = null;
        setFrozen(null);
        focusProblem.current = true;
        if (maybeSaved.current && !(failure instanceof ApiError && AFTER_KEY_CHECK.includes(failure.code))) setDoubt(true);
        if (failure instanceof ApiError && failure.code === "NOT_ENOUGH_STOCK") {
          setRefusedQty(failure.message);
          void reloadProduct(line.id);
        } else if (failure instanceof ApiError && (failure.code === "FORBIDDEN" || failure.code === "NOT_FOUND")) {
          setFormError(failure.message);
          onRefused(failure, refresh);
        } else {
          setFormError(messageOf(failure));
        }
      }
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };

  const submit = () => {
    if (frozen !== null || inFlight.current || busy || product === null || lists === null) return;
    const problems: Errors = {};
    if (product.variants.length > 1 && !variantLocked && fields.variantId === "") problems.variantId = chooseText(product.optionNames);
    const qtyProblem = amountCheck();
    if (qtyProblem) problems.qty = qtyProblem;
    if (mode === "in" && product.tracksExpiry && !fields.noDate) {
      if (fields.date === "") problems.expiryDate = "Enter an expiry date, or choose no expiry date.";
      else if (isPast(fields.date, today)) problems.expiryDate = PAST_DATE;
    }
    if (mode === "out" && fields.reasonId === "") problems.reasonId = "Choose a reason.";
    if (Object.keys(problems).length > 0) {
      setRefusedQty(null);
      setErrors(problems);
      focusProblem.current = true;
      return;
    }
    const body = { requestKey: crypto.randomUUID(), ...payload() };
    const parsed = BODY[mode].safeParse(body);
    if (!parsed.success) {
      setErrors(fieldErrors(parsed.error));
      focusProblem.current = true;
      return;
    }
    pending.current = parsed.data;
    maybeSaved.current = false;
    void send(parsed.data);
  };

  const retry = () => {
    if (busy || pending.current === null) return;
    void send(pending.current);
  };

  // A reason that says "used in the shop" is a use: for own use that takes the right to use, any other reason the right to count.
  const reasons = lists?.reasons.filter((r) => !product?.ownUse || hasPermission(me.user, r.isUse ? "consumables.issue" : "consumables.adjust")) ?? [];
  const loading = (lists === null && listError === null) || loadingProduct;
  const sendable = product !== null && lists !== null && !busy && frozen === null;
  return (
    <>
      <Modal title={title} onClose={requestClose} busy={busy}>
        {!dirty && frozen === null && !busy && note}
        {listError !== null && (
          <RetryNotice
            message={listError}
            onRetry={() => {
              setListError(null);
              setAttempt((n) => n + 1);
            }}
          />
        )}
        {loading && (
          <p className="flex items-center gap-2 text-[14px] text-ink-muted">
            <Loader2 size={16} className="animate-spin" aria-hidden /> Loading…
          </p>
        )}
        {productError !== null && <RetryNotice message={productError.message} onRetry={() => chooseProduct(productError.id)} />}

        {lists !== null && (
          <form
            noValidate
            onSubmit={(event) => {
              event.preventDefault();
              submit();
            }}
            className="space-y-5"
          >
            {!fixed && (
              <p role="status" className={saved === null ? "sr-only" : "rounded-xl border border-line bg-surface px-3.5 py-2.5 text-[14px] font-semibold text-ink [overflow-wrap:anywhere]"}>
                {saved}
              </p>
            )}

            {product === null && !fixed && (
              <ProductPicker
                use={mode === "use" ? "own" : "sale"}
                start={pickerStart}
                onNewInput={dropChoice}
                onNew={mode === "in" && hasPermission(me.user, rightFor(false, "create")) ? setMaking : undefined}
                onChoose={(row: Row, variantId, text) => {
                  setPickerStart({ text, mode: "keep" });
                  chooseProduct(row.id, variantId);
                }}
              />
            )}

            {product !== null && (
              <fieldset disabled={frozen !== null || busy} className="min-w-0 space-y-5 border-0 p-0">
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-surface px-3.5 py-2.5">
                  <p className="min-w-0 text-[15px] font-bold text-ink [overflow-wrap:anywhere]">
                    {product.name}
                    {variantLocked && product.variants.length > 1 && (
                      <span className="font-semibold text-ink-muted">{`, ${variantLabel(product.variants.find((v) => v.id === fields.variantId)?.optionValues ?? [])}`}</span>
                    )}
                  </p>
                  {!fixed && (
                    <button
                      type="button"
                      onClick={leaveLine}
                      className={secondaryButton}
                    >
                      Change product
                    </button>
                  )}
                </div>

                <StockMovementFields
                  mode={mode}
                  product={product}
                  fields={fields}
                  set={set}
                  errors={errors}
                  reasons={reasons}
                  people={people}
                  variantLocked={variantLocked}
                  today={today}
                  refusedQty={refusedQty}
                />
              </fieldset>
            )}

            <FrozenLine
              frozen={frozen}
              busy={busy}
              lostAsk={lostAsk}
              close={requestClose}
              keepOpen={() => setLostAsk(false)}
              retry={retry}
              closeAfterLost={closeAfterLost}
            />
            {formError !== null && (
              <p role="alert" className="rounded-xl border border-danger bg-danger-bg px-3.5 py-2.5 text-[14px] font-semibold text-ink">
                {formError}
              </p>
            )}

            {doubt && (
              <p role="alert" className="rounded-xl border border-danger bg-danger-bg px-3.5 py-2.5 text-[14px] font-semibold text-ink">
                Your first try may have been saved. Check the stock before you enter it again.
              </p>
            )}

            {unused !== null && (
              <p ref={noteRef} role="alert" className="rounded-xl border border-danger bg-danger-bg px-3.5 py-2.5 text-[14px] font-semibold text-ink [overflow-wrap:anywhere]">
                {`“${unused}” was scanned but not used. Finish this line first, then scan it again.`}
              </p>
            )}

            {asking && (
              <div className="space-y-3 rounded-xl border border-line bg-surface p-3.5">
                <p role="alert" className="text-[14px] font-semibold text-ink">
                  Close without saving? Your changes will be lost.
                </p>
                <div className="flex gap-2.5">
                  <button autoFocus type="button" onClick={() => setAsking(false)} className={`${secondaryButton} flex-1`}>
                    Keep editing
                  </button>
                  <button type="button" onClick={finish} className={`${primaryButton} flex-1`}>
                    Close without saving
                  </button>
                </div>
              </div>
            )}

            <div className="flex gap-2.5 pt-1">
              {product !== null && (
                <button ref={saveRef} type="submit" aria-disabled={!sendable} className={`${primaryButton} flex-1 aria-disabled:opacity-60`}>
                  {busy && <Loader2 size={16} className="animate-spin" aria-hidden />}
                  {SAVE[mode]}
                </button>
              )}
              {frozen === null && (
                <button type="button" onClick={requestClose} disabled={busy} className={`${secondaryButton} flex-1`}>
                  Cancel
                </button>
              )}
            </div>
          </form>
        )}
      </Modal>
      {making !== null && <ProductModal noOpening barcode={making} onClose={() => setMaking(null)} onDone={onDone} onSaved={(id) => chooseProduct(id)} />}
    </>
  );
}
