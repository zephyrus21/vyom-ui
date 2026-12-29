"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import type { z } from "zod";
import { inputClass, primaryButton, secondaryButton } from "@/components/feature/settings/Field.tsx";
import { onRefused } from "@/components/feature/settings/form.ts";
import { FrozenLine, LOST, LOST_CLOSE } from "@/components/feature/stock/FrozenLine.tsx";
import { RetryNotice } from "@/components/feature/stock/RetryNotice.tsx";
import { useScanKeys } from "@/components/feature/stock/scanKeys.ts";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { Modal } from "@/components/ui/Modal.tsx";
import { ApiError, api, messageOf, sessionHasEnded } from "@/lib/api.ts";
import { useBranch } from "@/lib/branch-store.ts";
import { barcodeProblem, fractionProblem, lostAnswer, normalizedQty } from "@/lib/stock-form.ts";
import { toast } from "@/lib/ui-store.ts";
import { countBody, type countListResponse, type CountBody, type countResponse } from "@/shared/consumable-schemas.ts";
import { formatQty, parseQty } from "@/shared/decimal.ts";
import { stockText } from "@/shared/stock-rules.ts";

type Item = z.infer<typeof countListResponse>["items"][number];
type Typed = { packs: string; loose: string };
type Side = keyof Typed;
type Line = { id: string; name: string };
const NOTHING: Typed = { packs: "", loose: "" };
// The most the API takes in one save.
const BATCH = 200;
const alertBox = "rounded-xl border border-danger bg-danger-bg px-3.5 py-2.5 text-[14px] font-semibold text-ink [overflow-wrap:anywhere]";

const touched = (t: Typed | undefined): t is Typed => t !== undefined && (t.packs.trim() !== "" || t.loose.trim() !== "");
const unitOf = (i: Item, side: Side) => (side === "packs" ? i.unitName : i.pieceName!);
const fieldId = (variantId: string, side: Side) => `count-${side}-${variantId}`;

// What one line found, or what is wrong with it. An empty box beside a typed one is 0 only when nothing is expected
// there: loose pieces are never used up because a box was left empty.
function read(item: Item, typed: Typed): { found: Typed } | { problem: string; side: Side } {
  const found: Typed = { packs: "0", loose: "0" };
  for (const side of item.pieceName === null ? (["packs"] as const) : (["packs", "loose"] as const)) {
    const text = typed[side].trim();
    if (text === "") {
      if (parseQty(item[side]) !== 0n) return { side, problem: `Enter the ${unitOf(item, side)} too, 0 if there are none.` };
      continue;
    }
    const whole = side === "packs" ? item.packSize !== null || !item.unitDecimals : !item.pieceDecimals;
    const problem =
      barcodeProblem(text) ??
      (!/^\d+(\.\d{1,3})?$/.test(text)
        ? "Enter a quantity such as 2 or 2.5."
        : whole
          ? fractionProblem(text, { unit: unitOf(item, side), wholeUnit: true, pieces: side === "packs" ? item.pieceName : null })
          : null);
    if (problem !== null) return { side, problem };
    found[side] = normalizedQty(text);
  }
  return { found };
}

// "3 pcs less", "1 box 20 pcs more" or "As expected"; nothing while the line can't be read.
function differenceText(item: Item, typed: Typed): string | null {
  const line = read(item, typed);
  if (!("found" in line)) return null;
  const size = item.packSize === null ? null : parseQty(item.packSize);
  const base = (a: Typed) => (size === null ? parseQty(a.packs) : (parseQty(a.packs) * size) / 1000n + parseQty(a.loose));
  const difference = base(line.found) - base(item);
  if (difference === 0n) return "As expected";
  const by = difference < 0n ? -difference : difference;
  const amount = size === null ? { packs: formatQty(by), loose: "0" } : { packs: formatQty((by / size) * 1000n), loose: formatQty(by % size) };
  return `${stockText(amount, item.unitName, item.pieceName)} ${difference < 0n ? "less" : "more"}`;
}

// Counting what is for own use in this branch: type what is there, leave the rest empty, save all at once. A line whose
// stock changed meanwhile stays, with the new figure. A lost answer keeps the request, key and all, for Try again.
export function CountForm({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const { refresh } = useSession();
  const activeBranchId = useBranch((state) => state.activeBranchId);
  const [openedBranch] = useState(activeBranchId);
  const [items, setItems] = useState<Item[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reads, setReads] = useState(0);
  // The list on screen is from before the last save.
  const [stale, setStale] = useState(false);
  const [typed, setTyped] = useState<Record<string, Typed>>({});
  const [problems, setProblems] = useState<Record<string, string>>({});
  const [find, setFind] = useState("");
  const [note, setNote] = useState<string | null>(null);
  // The answer to a save that left lines typed: those that changed meanwhile, and those over one save's limit.
  const [result, setResult] = useState<{ saved: number; changed: Line[]; left: Line[] } | null>(null);
  const [busy, setBusy] = useState(false);
  // How many lines the request on its way, or lost, holds.
  const [sending, setSending] = useState(0);
  const [frozen, setFrozen] = useState<string | null>(null);
  const [asking, setAsking] = useState<null | "unsaved" | "lost">(null);
  const pending = useRef<CountBody | null>(null);
  const inFlight = useRef(false);
  const noteRef = useRef<HTMLParagraphElement>(null);
  const focus = useRef<string | null>(null);
  const saved = useRef(new Set<string>());
  // Lines not sent yet keep the figure they were counted against, so that a change meanwhile is still caught.
  const unsent = useRef(new Set<string>());

  useEffect(() => {
    let newest = true;
    api<z.infer<typeof countListResponse>>("GET", "/consumables/count").then(
      (read) => {
        if (!newest) return;
        setItems((old) => read.items.map((i) => (unsent.current.has(i.variantId) && old?.find((o) => o.variantId === i.variantId)) || i));
        // What was typed for an item that is gone can't be saved.
        setTyped((t) => Object.fromEntries(Object.entries(t).filter(([id]) => read.items.some((i) => i.variantId === id))));
        setStale(false);
        setLoadError(null);
      },
      (failed: unknown) => newest && setLoadError(messageOf(failed)),
    );
    return () => {
      newest = false;
    };
  }, [reads]);

  useEffect(() => {
    if (activeBranchId === openedBranch) return;
    toast(inFlight.current || pending.current !== null ? "Branch changed. Check the stock before you count it again." : "Branch changed. Please start again.", "info");
    onClose();
  }, [activeBranchId, openedBranch, onClose]);

  const counts = Object.values(typed).filter(touched).length;
  const atRisk = counts > 0 || busy || frozen !== null;
  useEffect(() => {
    if (!atRisk) return;
    const warn = (event: BeforeUnloadEvent) => {
      if (!sessionHasEnded()) event.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [atRisk]);

  // What was just said, or the field that is wrong, comes into view.
  useEffect(() => {
    if (focus.current === null) return;
    const target = focus.current === "note" ? noteRef.current : document.getElementById(focus.current);
    focus.current = null;
    target?.focus();
    target?.scrollIntoView?.({ block: "center" });
  });

  const needle = find.trim().toLowerCase();
  const shown = (items ?? []).filter((i) => needle === "" || [i.name, i.categoryName ?? "", i.barcode ?? ""].some((t) => t.toLowerCase().includes(needle)));

  // A barcode goes to its line.
  const jump = (code: string) => {
    const item = items?.find((i) => i.barcode === code);
    if (!item) return setNote(`Nothing here has the barcode ${code}.`);
    setNote(null);
    setFind("");
    focus.current = fieldId(item.variantId, "packs");
  };
  useScanKeys({
    held: () => inFlight.current || frozen !== null,
    judgeAtEnter: (field) => field.id !== "count-find",
    onScan: jump,
    // Enter moves on to the next box.
    onFieldEnter: (field) => {
      const boxes = [...document.querySelectorAll<HTMLInputElement>("[data-count]")];
      const next = boxes[boxes.indexOf(field) + 1];
      next?.focus();
    },
  });

  const type = (variantId: string, side: Side, value: string) => {
    setTyped((t) => ({ ...t, [variantId]: { ...(t[variantId] ?? NOTHING), [side]: value } }));
    setProblems((p) => ({ ...p, [variantId]: "" }));
    setNote(null);
  };

  const send = async (body: CountBody) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setSending(body.lines.length);
    setNote(null);
    setAsking(null);
    try {
      const answer = await api<z.infer<typeof countResponse>>("POST", "/consumables/count", body);
      pending.current = null;
      setFrozen(null);
      const changed = answer.lines.filter((l) => l.state === "changed").map((l) => l.variantId);
      for (const l of answer.lines) if (l.state !== "changed") saved.current.add(l.variantId);
      onSaved();
      const sent = new Set(body.lines.map((l) => l.variantId));
      const kept = Object.entries(typed).filter(([id, t]) => touched(t) && (!sent.has(id) || changed.includes(id)));
      if (kept.length === 0) {
        toast(`Count saved for ${saved.current.size} ${saved.current.size === 1 ? "item" : "items"}.`, "success");
        return onClose();
      }
      const line = (id: string) => ({ id, name: items!.find((i) => i.variantId === id)!.name });
      const left = kept.map(([id]) => id).filter((id) => !sent.has(id));
      unsent.current = new Set(left);
      setTyped(Object.fromEntries(kept));
      setResult({ saved: saved.current.size, changed: changed.map(line), left: left.map(line) });
      setFind("");
      setStale(true);
      setReads((n) => n + 1);
      focus.current = "note";
    } catch (failure) {
      if (lostAnswer(failure) || (failure instanceof ApiError && failure.code === "BUSY")) {
        setFrozen(failure instanceof ApiError && failure.code === "BUSY" ? failure.message : LOST);
      } else {
        pending.current = null;
        setFrozen(null);
        setNote(messageOf(failure));
        focus.current = "note";
        if (failure instanceof ApiError) onRefused(failure, refresh);
      }
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };

  const save = () => {
    if (inFlight.current || frozen !== null || items === null || stale) return;
    const lines: CountBody["lines"] = [];
    const wrong: Record<string, string> = {};
    for (const item of items) {
      const mine = typed[item.variantId];
      if (!touched(mine)) continue;
      const line = read(item, mine);
      if ("found" in line) {
        lines.push({ variantId: item.variantId, seen: { packs: item.packs, loose: item.loose }, found: line.found });
      } else {
        if (Object.keys(wrong).length === 0) focus.current = fieldId(item.variantId, line.side);
        wrong[item.variantId] = line.problem;
      }
    }
    setProblems(wrong);
    setResult(null);
    if (Object.keys(wrong).length > 0) return setFind("");
    const parsed = countBody.safeParse({ requestKey: crypto.randomUUID(), lines: lines.slice(0, BATCH) });
    if (!parsed.success) {
      focus.current = "note";
      return setNote(parsed.error.issues[0]!.message);
    }
    pending.current = parsed.data;
    void send(parsed.data);
  };

  const requestClose = () => {
    if (inFlight.current) return;
    if (frozen !== null) setAsking("lost");
    else if (counts > 0) setAsking("unsaved");
    else onClose();
  };

  // Typed lines that the lost request does not hold: closing drops them.
  const unsentCount = counts - sending;

  // A line that is still there keeps what was typed; one that isn't is said to be gone.
  const there = (l: Line) => items?.some((i) => i.variantId === l.id) ?? false;
  const gone = result && !stale ? [...result.changed, ...result.left].filter((l) => !there(l)) : [];
  let summary = "";
  if (result !== null) {
    const still = (lines: Line[]) => lines.filter((l) => !gone.includes(l)).length;
    const parts = [`${result.saved} saved`, result.changed.length && `${result.changed.length} changed meanwhile`, still(result.left) && `${still(result.left)} still to save`];
    const next = still(result.changed) ? " Check the new figure and save again." : still(result.left) ? " Press Save count again." : "";
    summary = `${parts.filter(Boolean).join(", ")}.${next}`;
  }

  return (
    <Modal title="Count" onClose={requestClose} busy={busy}>
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          save();
        }}
        className="space-y-4"
      >
        <div className="space-y-1 text-[13px] text-ink-muted">
          <p>Type what is there. Leave the rest empty.</p>
          <p>Less than expected counts as used. More puts recent uses back first, and any extra is added as found stock.</p>
          <p>Typed too much? Count again today. Tomorrow the difference would count as used.</p>
        </div>

        {loadError !== null && <RetryNotice message={loadError} onRetry={() => setReads((n) => n + 1)} />}
        {items === null && loadError === null && (
          <p className="flex items-center gap-2 text-[14px] text-ink-muted">
            <Loader2 size={16} className="animate-spin" aria-hidden /> Loading…
          </p>
        )}
        {items?.length === 0 && <p className="text-[14px] text-ink-muted">There is nothing to count yet.</p>}

        {result !== null && (
          <p ref={noteRef} tabIndex={-1} role="alert" className={alertBox}>
            {summary}
            {gone.map((c) => (
              <span key={c.id} className="block">{`${c.name} is no longer on this list, so its count was not saved.`}</span>
            ))}
          </p>
        )}

        {items !== null && items.length > 0 && (
          <>
            <div>
              <label htmlFor="count-find" className="sr-only">
                Find by name or barcode
              </label>
              <input
                id="count-find"
                type="search"
                autoFocus
                value={find}
                onChange={(e) => setFind(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key !== "Enter") return;
                  e.preventDefault();
                  if (items.some((i) => i.barcode === find.trim())) jump(find.trim());
                }}
                placeholder="Find or scan…"
                autoComplete="off"
                className={`${inputClass} w-full`}
              />
            </div>
            <fieldset disabled={busy || frozen !== null} className="min-w-0 border-0 p-0">
              <ul className="divide-y divide-line-soft">
                {shown.map((item) => {
                  const mine = typed[item.variantId] ?? NOTHING;
                  const difference = touched(mine) ? differenceText(item, mine) : null;
                  const problem = problems[item.variantId];
                  return (
                    <li key={item.variantId} className="space-y-1.5 py-3">
                      <p className="text-[15px] font-semibold text-ink [overflow-wrap:anywhere]">
                        {item.name}
                        {item.categoryName !== null && <span className="font-normal text-ink-muted">{`, ${item.categoryName}`}</span>}
                      </p>
                      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
                        <p className="num text-[14px] text-ink-muted [overflow-wrap:anywhere]">{`Expected ${stockText(item, item.unitName, item.pieceName)}`}</p>
                        <div className="flex flex-wrap justify-end gap-x-3 gap-y-2">
                          {(item.pieceName === null ? (["packs"] as const) : (["packs", "loose"] as const)).map((side) => (
                            <label key={side} className="flex min-w-0 items-center gap-2 text-[14px] text-ink-muted">
                              <input
                                id={fieldId(item.variantId, side)}
                                data-count
                                value={mine[side]}
                                onChange={(e) => type(item.variantId, side, e.target.value)}
                                inputMode="decimal"
                                autoComplete="off"
                                aria-label={`Counted ${unitOf(item, side)} of ${item.name}`}
                                aria-invalid={problem ? true : undefined}
                                className={`${inputClass} num !w-24 text-right`}
                              />
                              <span aria-hidden className="max-w-24 [overflow-wrap:anywhere]">
                                {unitOf(item, side)}
                              </span>
                            </label>
                          ))}
                        </div>
                      </div>
                      {difference !== null && <p className="num text-right text-[14px] font-semibold text-ink">{difference}</p>}
                      {problem && (
                        <p role="alert" className="text-[13px] font-semibold text-ink [overflow-wrap:anywhere]">
                          {problem}
                        </p>
                      )}
                    </li>
                  );
                })}
              </ul>
              {shown.length === 0 && <p className="text-[14px] text-ink-muted">Nothing matches.</p>}
            </fieldset>
          </>
        )}

        {/* In view however long the list is. */}
        <div className="sticky -bottom-5 -mx-5 -mb-5 space-y-3 border-t border-line-soft bg-panel px-5 py-3">
          <FrozenLine
            frozen={frozen}
            busy={busy}
            lostAsk={asking === "lost"}
            closeWarning={unsentCount > 0 ? `${LOST_CLOSE} ${unsentCount} ${unsentCount === 1 ? "count" : "counts"} not sent yet will be dropped.` : undefined}
            close={requestClose}
            keepOpen={() => setAsking(null)}
            retry={() => pending.current && void send(pending.current)}
            closeAfterLost={() => {
              onSaved();
              onClose();
            }}
          />
          {note !== null && (
            <p ref={result === null ? noteRef : undefined} tabIndex={-1} role="alert" className={alertBox}>
              {note}
            </p>
          )}
          {asking === "unsaved" && (
            <div className="space-y-3 rounded-xl border border-line bg-surface p-3.5">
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
          {frozen === null && (
            <div className="flex gap-2.5">
              <button type="submit" aria-disabled={busy || stale || counts === 0} className={`${primaryButton} flex-1 aria-disabled:opacity-60`}>
                {busy && <Loader2 size={16} className="animate-spin" aria-hidden />}
                Save count
              </button>
              <button type="button" onClick={requestClose} disabled={busy} className={`${secondaryButton} flex-1`}>
                Cancel
              </button>
            </div>
          )}
        </div>
      </form>
    </Modal>
  );
}
