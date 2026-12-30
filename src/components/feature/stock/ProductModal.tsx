"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { primaryButton, secondaryButton } from "@/components/feature/settings/Field.tsx";
import { onRefused } from "@/components/feature/settings/form.ts";
import { Modal } from "@/components/ui/Modal.tsx";
import { ApiError, api, messageOf } from "@/lib/api.ts";
import { useBranch } from "@/lib/branch-store.ts";
import { blankDraft, canonical, draftFrom, savedAs, toBody, type Detail, type Draft } from "@/lib/product-form.ts";
import { hasProblems, problemsOf, stillThere, CHECK, type Problems } from "@/lib/product-problems.ts";
import { rightFor } from "@/lib/stock-form.ts";
import { addBack, commitTyped, isTable, patchRow, sentRows, unfinished, willDelete, FINISH_OPTIONS } from "@/lib/product-model.ts";
import { toast } from "@/lib/ui-store.ts";
import { hasPermission } from "@/shared/permissions.ts";
import { settingsResponse } from "@/shared/product-schemas.ts";
import type { z } from "zod";
import { ProductFields, type Lists, type Settings } from "./ProductFields.tsx";
import { findProducts, purchaseUse } from "./ProductPicker.tsx";
import { TYPED, useScanKeys } from "./scanKeys.ts";
import { ProductNotice, WillBeDeleted, type Notice, type Question } from "./ProductNotice.tsx";
import type { PhotoChange } from "./PhotoField.tsx";

type Loaded = { lists: Lists; settings: Settings; labels: string[] };
// Where focus goes after the screen changes: the first field with a problem, the notice, or the question.
type Focus = "problem" | "notice" | "question" | null;
// What the product was last saved as (the stored product, or the blank form for a new one).
type Base = { detail: Detail | null; form: Draft };
// One save, kept as it was sent: after a lost answer "Try again" sends exactly this. `body` is null when only the photo is to go.
type Attempt = { body: ReturnType<typeof toBody> | null; draft: Draft };
// A message of the API about something typed. It is shown while that text is unchanged.
type Refusal = { field: "name" | "unitId" | "options" | "barcode" | "form"; row?: string; message: string; was: string };

const LOST = "The connection dropped, so this may or may not have been saved. Press Try again. It won't be saved twice.";
const PHOTO_FAILED = "Product saved, but not the photo. Press Save changes to try the photo again.";
const NAME_TAKEN = "A product with that name already exists. Choose another name.";
const NO_PROBLEMS: Problems = { errors: {}, rows: {} };

// No answer, or "busy": the save may or may not have happened.
const answerLost = (failure: unknown) => failure instanceof ApiError && (failure.code === "INTERNAL" || failure.code === "BUSY");
const textOf = (r: Pick<Refusal, "field" | "row">, d: Draft, typed: Record<string, string>): string => {
  if (r.field === "name") return d.name;
  if (r.field === "unitId") return JSON.stringify([d.unitId, d.packsOn, d.packSize, d.pieceUnitId]);
  if (r.field === "barcode") return d.model.rows.find((x) => x.key === r.row)?.barcode ?? "";
  return JSON.stringify(r.field === "options" ? typed : sentRows(d.model).map((x) => [x.id, x.barcode]));
};
// True when the typed draft differs from the blank form in anything but the name (what a switch to another product would drop).
const typedBeyondName = (v: Draft, blank: Draft) => canonical({ ...v, name: "" }, { cost: true, opening: true }) !== canonical({ ...blank, name: "" }, { cost: true, opening: true });

// Adds a product, or edits one. Saves send the stored version; a conflict is shown until the product is reloaded.
// After a lost answer the form is frozen: only the same request again, or closing, goes on.
// `onSaved` hears which product was saved, for a form that puts it on a line.
// `barcode`: a new product starts with it.
// `noOpening`: from a purchase, which brings the stock itself: typed here too it would count twice.
export function ProductModal({ productId, onClose, onDone, onSaved, barcode, noOpening = false, ownUse = false }: { productId?: string; onClose: () => void; onDone: () => void; onSaved?: (id: string) => void; barcode?: string; noOpening?: boolean; ownUse?: boolean }) {
  const { me, refresh } = useSession();
  const activeBranchId = useBranch((state) => state.activeBranchId);
  const can = (key: Parameters<typeof hasPermission>[1]) => hasPermission(me.user, key);
  const [opener] = useState(() => (typeof document === "undefined" ? null : (document.activeElement as HTMLElement | null)));
  const [mode, setMode] = useState<string | undefined>(productId);
  const isEdit = mode !== undefined;
  const branch = me.branches.find((b) => b.id === activeBranchId);
  const closedHere = branch !== undefined && !branch.isOpen && me.user.role !== "Owner";
  const canCost = can("items.cost");
  const openingClosed = closedHere
    ? `Opening stock can't be added in ${branch.name}, because it is closed. Clear it, or switch to an open branch.`
    : "Opening stock can't be added here. Clear it, or ask someone who can add stock.";
  // The rights go by what the product is: the typed switch for a new one, the stored mark for a saved one.
  const [values, setValues] = useState<Draft | null>(null);
  const [base, setBase] = useState<Base | null>(null);
  const own = values?.ownUse ?? ownUse;
  const canEdit = can(rightFor(base?.detail?.ownUse ?? own, "edit"));
  const canOpening = !noOpening && !isEdit && can(rightFor(own, "in")) && !closedHere;
  // Changing the mark needs the right for both kinds.
  const canSwitchUse = can(rightFor(false, isEdit ? "edit" : "create")) && can(rightFor(true, isEdit ? "edit" : "create"));
  // What makes a draft differ from the saved one.
  const opts = { cost: canCost, opening: !isEdit };

  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [typed, setTyped] = useState<Record<string, string>>({});
  const [photo, setPhoto] = useState<PhotoChange>({ kind: "keep" });
  const [failed, setFailed] = useState<Problems | null>(null);
  const [refusal, setRefusal] = useState<Refusal | null>(null);
  // `ofOpen`: it is about opening the product of the typed name, and goes with that name.
  const [notice, setNotice] = useState<(NonNullable<Notice> & { ofOpen?: boolean }) | "check" | null>(null);
  const [question, setQuestion] = useState<Question>(null);
  const [lost, setLost] = useState<Attempt | null>(null);
  const [conflict, setConflict] = useState(false);
  const [busy, setBusy] = useState(false);
  // Grows when another stored product replaces the form, so the fields start afresh.
  const [epoch, setEpoch] = useState(0);
  const inFlight = useRef(false);
  const focusNow = useRef<Focus>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const noticeRef = useRef<HTMLParagraphElement>(null);
  const questionRef = useRef<HTMLDivElement>(null);
  const askedFrom = useRef<HTMLElement | null>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);

  // The product the form opened with, read once: a save that makes it a new product never reloads the form.
  const [initialId] = useState(productId);
  const load = useCallback(
    () =>
      Promise.all([
        api<Lists>("GET", "/lists"),
        api<z.infer<typeof settingsResponse>>("GET", "/shop/settings"),
        api<{ items: string[] }>("GET", "/product-details/labels"),
        initialId === undefined ? Promise.resolve(null) : api<Detail>("GET", `/products/${initialId}`),
      ]).then(
        ([lists, settings, labels, product]) => {
          setLoaded({ lists, settings, labels: labels.items });
          setLoadError(null);
          const form = product ? draftFrom(product) : blankDraft(lists.units[0]?.id ?? "", ownUse);
          setBase({ detail: product, form });
          setValues(barcode ? { ...form, model: patchRow(form.model, form.model.rows[0]!.key, { barcode }) } : form);
        },
        (failure: unknown) => setLoadError(messageOf(failure)),
      ),
    [initialId, ownUse, barcode, setBase, setLoadError, setLoaded, setValues],
  );
  useEffect(() => {
    void load();
  }, [load]);

  // Moves focus after a change of screen; runs once per request.
  useEffect(() => {
    const want = focusNow.current;
    if (want === null) return;
    focusNow.current = null;
    if (want === "question") return questionRef.current?.focus();
    if (want === "problem") {
      const bad = formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]');
      if (bad) return bad.focus();
    }
    noticeRef.current?.focus();
  });

  const frozen = busy || lost !== null;
  const differs = (d: Draft) => base !== null && (canonical(d, opts) !== canonical(base.form, opts) || willDelete(d.model).length > 0);
  const dirty = values !== null && (photo.kind !== "keep" || differs(values) || Object.values(typed).some((t) => t.trim() !== ""));
  const allowed = { cost: canCost, opening: canOpening, closed: openingClosed };

  // What is wrong, as far as it still is.
  const shown: Problems = failed && values && loaded ? stillThere(failed, problemsOf(values, loaded.lists.units, allowed)) : { ...NO_PROBLEMS };
  const refused = refusal && values && textOf(refusal, values, typed) === refusal.was ? refusal : null;
  if (refused) {
    if (refused.field === "barcode") shown.rows = { ...shown.rows, [refused.row!]: { ...shown.rows[refused.row!], barcode: refused.message } };
    else shown.errors = { ...shown.errors, [refused.field]: refused.message };
  }

  const dropOpenError = () => setNotice((n) => (n !== "check" && n?.ofOpen ? null : n));
  const set = (patch: Partial<Draft>) => {
    if (frozen) return;
    if (patch.name !== undefined) dropOpenError();
    setValues((v) => (v === null ? v : { ...v, ...patch }));
  };
  // A scan is the product's barcode, whatever has the focus. With several combinations it is that of the one it was made in.
  useScanKeys({
    held: () => !document.activeElement?.matches(TYPED),
    judgeAtEnter: (at) => !at.id.startsWith("barcode-"),
    onScan: (code) => {
      if (values === null || frozen || question !== null || code.length < 4) return;
      const card = document.activeElement?.closest('[aria-labelledby^="card-"]')?.getAttribute("aria-labelledby")?.slice("card-".length);
      const row = isTable(values.model) ? card : values.model.rows[0]!.key;
      if (row === undefined) return toast(`${code} was not used. Press the barcode box of a combination, then scan it again.`, "info");
      set({ model: patchRow(values.model, row, { barcode: code }) });
      toast(`Barcode ${code} filled in.`, "info");
    },
  });
  // A picture that is dropped takes the message about saving it along.
  const choosePhoto = (next: PhotoChange) => {
    if (frozen) return;
    if (next.kind === "keep") setNotice((n) => (n !== "check" && n?.text === PHOTO_FAILED ? null : n));
    setPhoto(next);
  };
  const show = (tone: "alert" | "status", text: string, ofOpen?: boolean) => {
    setNotice({ tone, text, ofOpen });
    focusNow.current = "notice";
  };
  const ask = (next: Exclude<Question, null>) => {
    askedFrom.current = document.activeElement as HTMLElement | null;
    setQuestion(next);
    focusNow.current = "question";
  };

  // Closes the form and gives focus back: the button that opened it, else this product's actions button, else the search box.
  const finish = () => {
    const name = base?.form.name || values?.name || "";
    const actions = [...document.querySelectorAll<HTMLButtonElement>("button[aria-label]")].find((b) => b.getAttribute("aria-label") === `Actions for ${name}`);
    const target = [opener, actions, document.getElementById("stock-search")].find((el): el is HTMLElement => el instanceof HTMLElement && el !== document.body && el.isConnected);
    target?.focus();
    onClose();
  };
  const requestClose = () => {
    if (busy) return;
    if (lost !== null) {
      ask({
        text: "Your last save may have gone through. Close and check the product before you enter it again.",
        stay: "Keep open",
        go: "Close",
        run: () => {
          onDone();
          finish();
        },
      });
    } else if (dirty) ask({ text: "Close without saving? Your changes will be lost.", stay: "Keep editing", go: "Close without saving", run: finish });
    else finish();
  };

  // "Keep editing": focus goes back to where the question was asked from, else to Cancel.
  const stay = () => {
    const from = askedFrom.current;
    const back = from && from !== document.body && formRef.current?.parentElement?.contains(from) ? from : cancelRef.current;
    back?.focus();
    setQuestion(null);
    dropOpenError();
  };

  const readStored = (id: string) => api<Detail>("GET", `/products/${id}`);
  // The stored product replaces what was saved and what is typed.
  const adopt = (fresh: Detail) => {
    setBase({ detail: fresh, form: draftFrom(fresh) });
    setValues(draftFrom(fresh));
    setTyped({});
    setPhoto({ kind: "keep" });
    setConflict(false);
    setFailed(null);
    setRefusal(null);
    setNotice(null);
    setQuestion(null);
  };

  const send = async (attempt: Attempt) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setQuestion(null);
    setFailed(null);
    setRefusal(null);
    if (lost === null) setNotice(null);
    const { body, draft } = attempt;
    try {
      let id = mode;
      if (id === undefined) {
        id = (await api<{ id: string }>("POST", "/products", body)).id;
        setMode(id);
      } else if (body !== null) {
        try {
          await api<null>("PUT", `/products/${id}`, body);
        } catch (failure) {
          if (!(failure instanceof ApiError) || failure.code !== "PRODUCT_CHANGED") throw failure;
          // An answer lost earlier may have saved it. If the stored product is what was sent, the save is done.
          if (!savedAs(body, await readStored(id))) {
            setLost(null);
            setConflict(true);
            show("alert", failure.message);
            return;
          }
        }
      }
      setLost(null);
      setNotice(null);

      if (photo.kind !== "keep") {
        try {
          if (photo.kind === "set") await api<null>("PUT", `/products/${id}/photo`, photo.blob);
          else await api<null>("DELETE", `/products/${id}/photo`);
        } catch {
          // The product is saved already: the form becomes its edit form, so another Save sends only the photo.
          onSaved?.(id);
          onDone();
          const fresh = await readStored(id).catch(() => null);
          if (fresh === null) {
            toast("Product saved, but not the photo. Open it and choose the photo again.", "error");
            finish();
            return;
          }
          adopt(fresh);
          setPhoto(photo);
          show("alert", PHOTO_FAILED);
          return;
        }
      }
      const noun = draft.ownUse ? "Consumable" : "Product";
      toast(`${noun} ${isEdit ? "saved" : "added"}`, "success");
      onSaved?.(id);
      onDone();
      finish();
    } catch (failure) {
      if (answerLost(failure)) {
        setLost(attempt);
        show("alert", LOST);
        return;
      }
      setLost(null);
      setNotice(null);
      refuse(failure, draft);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };

  // Puts the API's message beside what it is about, or else above the buttons.
  const refuse = (failure: unknown, draft: Draft) => {
    const code = failure instanceof ApiError ? failure.code : null;
    const message = messageOf(failure);
    const beside = (r: Omit<Refusal, "was">) => {
      setRefusal({ ...r, was: textOf(r, draft, {}) });
      focusNow.current = "problem";
    };
    if (code === "PRODUCT_NAME_TAKEN") return beside({ field: "name", message: canEdit ? message : NAME_TAKEN });
    if (code === "HAS_STOCK" && message.startsWith("Can't change the")) return beside({ field: "unitId", message });
    // About the combinations or barcodes sent: it stays above the buttons until those change.
    const above = () => {
      beside({ field: "form", message });
      setNotice("check");
    };
    if (code === "HAS_STOCK") return above();
    if (code === "BARCODE_TAKEN") {
      // The answer names the barcode, unless two people saved at once.
      const rows = sentRows(draft.model).filter((r) => message.includes(`barcode ${r.barcode.trim()} belongs`));
      return rows.length === 1 ? beside({ field: "barcode", row: rows[0]!.key, message }) : above();
    }
    show("alert", message);
    onRefused(failure, refresh);
  };

  const save = () => {
    if (inFlight.current || loaded === null || base === null || values === null || conflict || lost !== null) return;
    const committed = commitTyped(values.model, typed);
    if ("error" in committed) {
      setRefusal({ field: "options", message: committed.error, was: JSON.stringify(typed) });
      setNotice("check");
      focusNow.current = "problem";
      return;
    }
    const draft: Draft = { ...values, model: committed.model };
    const changed = differs(draft);
    if (isEdit && !changed && photo.kind === "keep" && !unfinished(draft.model)) return;
    setValues(draft);
    setTyped({});

    const problems = problemsOf(draft, loaded.lists.units, allowed);
    if (hasProblems(problems)) {
      setFailed(problems);
      setRefusal(null);
      setQuestion(null);
      setNotice("check");
      focusNow.current = "problem";
      return;
    }
    let body: Attempt["body"] = null;
    // Each new save of a new product is a new request: only "Try again" repeats a key.
    if (!isEdit) body = toBody(draft, { mode: "create", cost: canCost, opening: canOpening, requestKey: crypto.randomUUID() });
    else if (changed) {
      body = toBody(draft, { mode: "update", cost: canCost, version: base.detail?.version ?? 0 });
    }
    void send({ body, draft });
  };

  const reload = async () => {
    if (mode === undefined) return;
    try {
      adopt(await readStored(mode));
      setEpoch((n) => n + 1);
    } catch (failure) {
      show("alert", messageOf(failure));
    }
  };

  // A failure leaves the question, if any, so it can be pressed again.
  const openProduct = async (id: string) => {
    try {
      const fresh = await readStored(id);
      setMode(id);
      adopt(fresh);
      setEpoch((n) => n + 1);
      setNotice({ tone: "status", text: "You are now editing the existing product." });
    } catch (failure) {
      show("alert", messageOf(failure), true);
    }
  };

  // The name in the form is searched for exactly, ignoring case and outer spaces. Nothing is opened without a match.
  const openExisting = async () => {
    if (values === null || base === null) return;
    const name = values.name.trim();
    try {
      // The name may be taken by one of the other kind.
      const items = await findProducts({ search: name, sort: "name", offset: "0" }, purchaseUse(me.user));
      const match = items.find((item) => item.name.trim().toLowerCase() === name.toLowerCase());
      if (!match) return show("alert", "No product with that name was found. Check the name, or choose another.", true);
      setNotice(null);
      if (!typedBeyondName(values, base.form)) return void openProduct(match.id);
      ask({ text: `Open "${match.name}" instead? What you typed here will be dropped.`, stay: "Keep editing", go: "Open it", run: () => void openProduct(match.id) });
    } catch (failure) {
      show("alert", messageOf(failure), true);
    }
  };

  const noun = own ? "consumable" : "product";
  const title = isEdit ? `Edit ${noun}` : `New ${noun}`;
  const blocked = frozen || conflict || values === null || (isEdit && !dirty && !unfinished(values.model));
  const action =
    lost !== null
      ? { label: "Try again", run: () => void send(lost) }
      : conflict
        ? { label: "Reload the product", run: () => ask({ text: "Reload the product? What you typed will be dropped.", stay: "Keep editing", go: "Reload", run: () => void reload() }) }
        : refused?.field === "name" && canEdit
          ? { label: "Open the existing product", run: () => void openExisting() }
          : null;
  // An unfinished option has its one message at the option; nothing more is said below.
  const onlyOption = shown.errors.options === FINISH_OPTIONS && Object.keys(shown.errors).length === 1 && Object.keys(shown.rows).length === 0;
  const banner: Notice = notice !== "check" ? notice : hasProblems(shown) && !onlyOption ? { tone: "alert", text: shown.errors.form ?? CHECK } : null;

  return (
    <Modal title={title} onClose={requestClose} busy={busy}>
      {loadError !== null && (
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <p role="alert" className="text-[14px] font-semibold text-ink">
            {loadError}
          </p>
          <button type="button" onClick={() => void load()} className={secondaryButton}>
            Try again
          </button>
        </div>
      )}
      {loaded === null && loadError === null && (
        <p className="flex items-center gap-2 text-[14px] text-ink-muted">
          <Loader2 size={16} className="animate-spin" aria-hidden /> Loading…
        </p>
      )}

      {loaded !== null && values !== null && (
        <form
          ref={formRef}
          onSubmit={(event) => {
            event.preventDefault();
            save();
          }}
          noValidate
          className="space-y-5"
        >
          {isEdit && me.branches.length > 1 && <p className="text-[14px] text-ink-muted">{`This changes the ${noun} in all branches.`}</p>}

          <div className={lost ? "opacity-70" : undefined}>
            <ProductFields
              key={epoch}
              values={values}
              set={set}
              typed={typed}
              setTyped={(next) => !frozen && setTyped(next)}
              errors={shown.errors}
              rowErrors={shown.rows}
              lists={loaded.lists}
              settings={loaded.settings}
              labels={loaded.labels}
              canCost={canCost}
              canOpening={canOpening}
              openingClosed={openingClosed}
              openingBranch={canOpening && branch ? branch.name : null}
              canPhoto={canEdit}
              photo={photo}
              setPhoto={choosePhoto}
              stored={base?.detail ? { productId: base.detail.id, photoVersion: base.detail.photoVersion } : null}
              name={values.name}
              frozen={frozen}
              canSwitchUse={canSwitchUse}
            />
          </div>

          <WillBeDeleted model={values.model} frozen={frozen} onAddBack={(key) => set({ model: addBack(values.model, key) })} />
          <ProductNotice notice={banner} action={action} question={question} noticeRef={noticeRef} questionRef={questionRef} onStay={stay} />

          <div className="flex gap-2.5 pt-1">
            <button type="submit" aria-disabled={blocked} className={`${primaryButton} flex-1 aria-disabled:opacity-60`}>
              {busy && <Loader2 size={16} className="animate-spin" aria-hidden />}
              {isEdit ? "Save changes" : `Add ${noun}`}
            </button>
            <button ref={cancelRef} type="button" onClick={requestClose} disabled={busy} className={`${secondaryButton} flex-1`}>
              Cancel
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}

