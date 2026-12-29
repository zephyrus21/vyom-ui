"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { HereLoading } from "@/components/feature/cashbook/MoneyDialog.tsx";
import { ActionDialog } from "@/components/feature/customers/PaymentForm.tsx";
import { useFocusAfterDialog } from "@/components/feature/settings/focus.ts";
import { partTitle, dangerButton, primaryButton, secondaryButton } from "@/components/feature/settings/Field.tsx";
import { RetryNotice } from "@/components/feature/stock/RetryNotice.tsx";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { Modal } from "@/components/ui/Modal.tsx";
import { useWide } from "@/components/ui/Page.tsx";
import { api, messageOf } from "@/lib/api.ts";
import { useBranch } from "@/lib/branch-store.ts";
import type { PurchaseDetail } from "@/lib/purchase-form.ts";
import { dayText, money } from "@/lib/receipt-text.ts";
import { assetNo, STEPS, stepRight, type AssetState } from "@/shared/asset-rules.ts";
import { hasPermission, type PermissionKey } from "@/shared/permissions.ts";
import { AssetFiles } from "./AssetFiles.tsx";
import { AssetForm } from "./AssetForm.tsx";
import { AssetLabel } from "./AssetLabel.tsx";
import { BillForm, CancelBill } from "./BillForm.tsx";
import { JobForm, type JobKind } from "./JobForm.tsx";
import { SellForm, UndoSale } from "./SellForm.tsx";
import { StepForm, type StepKind } from "./StepForm.tsx";
import { CONDITION_TEXT, KIND_TEXT, nowText, stepText, tagClass, wrap, type AssetDetail, type AssetJob } from "./words.ts";

type Doing =
  | { what: "step"; step: StepKind }
  | { what: "job"; kind: JobKind; job?: AssetJob }
  | { what: "sell" | "undo" | "edit" | "label" | "delete" | "bill" | "cancelBill" };

// One asset: where it is and who has it, what may be done, what it cost, and its history.
export function AssetView({
  id,
  place = "window",
  notice = null,
  onClose,
  onChanged,
  onDeleted,
}: {
  id: string;
  place?: "window" | "beside";
  notice?: string | null;
  onClose: () => void;
  onChanged: () => void;
  onDeleted: () => void;
}) {
  const wide = useWide();
  const { me } = useSession();
  const { currency } = me.shop;
  const can = (key: PermissionKey) => hasPermission(me.user, key);
  // A sale of an archived branch is undone from the chosen one.
  const active = useBranch((s) => s.activeBranchId) ?? undefined;
  const [asset, setAsset] = useState<AssetDetail | null>(null);
  const [bill, setBill] = useState<PurchaseDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [stamp, setStamp] = useState(0);
  const [doing, setDoing] = useState<Doing | null>(null);
  const [said, setSaid] = useState(notice);
  const top = useRef<HTMLDivElement>(null);
  const saidRef = useRef<HTMLParagraphElement>(null);
  const reload = useCallback(() => setStamp((n) => n + 1), []);

  useEffect(() => {
    let newest = true;
    api<AssetDetail>("GET", `/assets/${id}`).then(
      (read) => newest && (setAsset(read), setError(null)),
      (failed: unknown) => newest && setError(messageOf(failed)),
    );
    return () => {
      newest = false;
    };
  }, [id, stamp]);

  const purchaseId = can("suppliers.view") ? (asset?.purchaseId ?? null) : null;
  useEffect(() => {
    if (purchaseId === null) return;
    let newest = true;
    // Without the bill the asset is still shown: one bought by a branch one doesn't work in stays closed.
    api<PurchaseDetail>("GET", `/purchases/${purchaseId}`).then(
      (read) => newest && setBill(read),
      // The bill shown before stays: a dialog about it may be open.
      () => {},
    );
    return () => {
      newest = false;
    };
  }, [purchaseId, stamp]);

  useFocusAfterDialog(doing !== null, top);
  const loaded = asset !== null;
  useEffect(() => {
    if (loaded && said !== null) saidRef.current?.focus();
  }, [loaded, said]);

  // What had the focus may be gone once the asset has been read again: the focus stays in the view, the page where it is.
  const asking = doing !== null;
  useEffect(() => {
    if (!asking && document.activeElement === document.body) top.current?.focus({ preventScroll: true });
  }, [asset, asking]);

  const changed = () => {
    reload();
    onChanged();
  };
  const close = () => setDoing(null);
  // Also the way out without saving: an answer that was lost may have been saved.
  const closeAndRead = () => {
    setDoing(null);
    changed();
  };
  const done = (message: string | null = null) => {
    setSaid(message);
    closeAndRead();
  };

  const a = asset;
  // Money and names belong to the asset's own branch; an archived one can't be acted in.
  const here = a !== null && me.branches.some((b) => b.id === a.branchId);
  // Staff record no money in a closed branch, and send nothing from it for repair.
  const shut = (branchId: string | undefined) => me.user.role !== "Owner" && me.branches.some((b) => b.id === branchId && !b.isOpen);
  const open_ = here && !shut(a?.branchId);
  // The branch a sale would be undone from: the asset's own, or for an archived one the chosen one.
  const undoFrom = here ? a.branchId : active;
  const mayUndo = a !== null && a.state === "gone" && !!a.sale && can("cashbook.entry") && can("assets.delete");
  const ask = (button: HTMLElement, next: Doing) => {
    button.focus();
    setDoing(next);
  };
  const act = (label: string, next: Doing, primary = false) => (
    <button key={label} type="button" aria-haspopup="dialog" onClick={(e) => ask(e.currentTarget, next)} className={`${primary ? primaryButton : next.what === "delete" ? dangerButton : secondaryButton} grow`}>
      {label}
    </button>
  );
  const step = (label: string, kind: StepKind, primary = false) => act(label, { what: "step", step: kind }, primary);

  // The buttons of where it is now.
  const actions = (x: AssetDetail): ReactNode[] => {
    const may = (to: AssetState) => STEPS[x.state].includes(to) && can(stepRight(x.state, to));
    const open = x.jobs.find((j) => j.backOn === null && j.kind === "repair");
    const why = x.steps.find((s) => s.to === "gone")?.why;
    const out: ReactNode[] = [];
    if (x.state === "shop" && may("person") && here) out.push(step("Give", "give", true));
    if (x.state === "person") {
      if (may("shop")) out.push(step("Take back", "back", true));
      if (may("person") && here) out.push(step("Pass on", "pass"));
    }
    if (x.state === "repair" && may("shop")) out.push(open ? act("It's back", { what: "job", kind: "back", job: open }, true) : step("Back in the shop", "works", true));
    if (x.state === "broken" && may("shop")) out.push(step("Back in the shop", "works", true));
    if (x.state === "lost" && may("shop")) out.push(step("Found", "found", true));
    if (x.state === "gone") {
      if (mayUndo && !shut(undoFrom)) out.push(act("Undo the sale", { what: "undo" }, true));
      if (!x.sale && why !== "sold" && why !== "cancelled" && bill?.cancelled !== true && may("shop")) out.push(step("Bring back", "bring", true));
      return out;
    }
    if (may("repair") && open_) out.push(act("Send for repair", { what: "job", kind: "send" }));
    if (can("assets.maintain") && open_) out.push(act("Record service", { what: "job", kind: "service" }));
    if (may("broken")) out.push(step("Out of order", "broken"));
    if (may("lost")) out.push(step("Lost", "lost"));
    if (may("gone")) {
      out.push(step("Gone", "gone"));
      if (can("cashbook.entry") && open_) out.push(act("Sell", { what: "sell" }));
    }
    return out;
  };

  let asked: ReactNode = null;
  if (a !== null && doing !== null) {
    const form = { asset: a, onClose: closeAndRead, onStale: changed };
    if (doing.what === "step") asked = <StepForm {...form} kind={doing.step} onSaved={() => done()} />;
    else if (doing.what === "job") asked = <JobForm {...form} kind={doing.kind} job={doing.job} onSaved={done} />;
    else if (doing.what === "sell") asked = <SellForm {...form} onSaved={() => done()} />;
    else if (doing.what === "undo") asked = <UndoSale {...form} onSaved={done} />;
    else if (doing.what === "edit") asked = <AssetForm editing={a} onClose={closeAndRead} onStale={changed} onSaved={(_id, message) => done(message)} />;
    else if (doing.what === "label") asked = <AssetLabel no={a.no} name={a.name} onClose={close} />;
    else if (doing.what === "bill" && bill) asked = <BillForm purchase={bill} onClose={closeAndRead} onStale={changed} onSaved={() => done()} />;
    else if (doing.what === "cancelBill" && bill)
      asked = (
        <CancelBill
          purchase={bill}
          onClose={closeAndRead}
          onStale={changed}
          onSaved={() => {
            // The asset may be gone with its purchase.
            setDoing(null);
            if (a.steps.length === 0 && a.jobs.length === 0 && a.files.length === 0) onDeleted();
            else changed();
          }}
        />
      );
    else if (doing.what === "delete")
      asked = (
        <ActionDialog<undefined> title={`Delete ${assetNo(a.no)}?`} method="DELETE" path={`/assets/${a.id}`} gone check="the assets" submit="Delete" dirty={false} draft={() => undefined} onClose={closeAndRead} onSaved={onDeleted}>
          <p className={`text-[15px] text-ink ${wrap}`}>{`${a.name} was entered by mistake. Its number is not used again.`}</p>
        </ActionDialog>
      );
  }

  const m = (amount: string) => money(amount, currency);
  const line = (label: string, value: ReactNode) => (
    <div className="flex flex-wrap justify-between gap-x-3">
      <dt className="text-ink-muted">{label}</dt>
      <dd className={`ml-auto min-w-0 text-right font-semibold text-ink ${wrap}`}>{value}</dd>
    </div>
  );
  const facts = (x: AssetDetail): [string, string][] => [
    ["Category", x.categoryName ?? ""],
    ["Condition", x.condition ? CONDITION_TEXT[x.condition] : ""],
    ["Make and model", x.make],
    ["Serial number", x.serial],
    ["Warranty until", x.warrantyUntil ? dayText(x.warrantyUntil) : ""],
    ["Service", x.serviceMonths ? `Every ${x.serviceMonths} months` : ""],
    ["Next service", x.nextService ? dayText(x.nextService) : ""],
    ["Bought", x.boughtOn ? dayText(x.boughtOn) : ""],
    ["Price", x.price != null ? m(x.price) : ""],
    ["Repairs and service", x.repairCost !== undefined && Number(x.repairCost) > 0 ? m(x.repairCost) : ""],
    ["Cost in all", x.totalCost !== undefined && Number(x.repairCost) > 0 ? m(x.totalCost) : ""],
    ["Note", x.note],
  ];

  const mayBill = bill !== null && !bill.cancelled && can("purchases.create") && me.branches.some((b) => b.id === bill.branchId) && !shut(bill.branchId);
  const mayDelete = a !== null && can("assets.delete") && a.purchaseId === null && a.steps.length === 0 && a.jobs.length === 0 && a.files.length === 0;

  // The question keeps its place in the tree, so turning the screen does not lose what was typed in it.
  return (
    <>
      {(asked === null || (place === "beside" && wide)) && (
        <Modal title={a ? a.name : "Asset"} onClose={onClose} place={place}>
          <div className="space-y-4">
            {said !== null && (
              <p ref={saidRef} tabIndex={-1} role="alert" className={`rounded-2xl bg-warn-bg px-3.5 py-2.5 text-[14px] font-semibold text-warn ${wrap}`}>
                {said}
              </p>
            )}
            {error !== null && a !== null && <RetryNotice message={error} onRetry={reload} />}
            {a === null ? (
              <HereLoading error={error} onRetry={reload} />
            ) : (
              <>
                <div ref={top} tabIndex={-1} className="space-y-1 outline-none">
                  <p>
                    <span className={tagClass}>{assetNo(a.no)}</span>
                  </p>
                  <p className={`text-[24px] leading-tight font-bold text-ink ${wrap}`}>{nowText(a)}</p>
                  <p className={`text-[14px] text-ink-muted ${wrap}`}>{[me.branches.length > 1 ? a.branchName : "", a.place].filter(Boolean).join(", ")}</p>
                </div>
                <div className="flex flex-wrap gap-2">{actions(a)}</div>
                {here && shut(a.branchId) && <p className={`text-[14px] text-ink-muted ${wrap}`}>{`${a.branchName} is closed. Ask the owner to open it for repairs, sales and costs.`}</p>}
                {!here && mayUndo && shut(undoFrom) && (
                  <p className={`text-[14px] text-ink-muted ${wrap}`}>{`${me.branches.find((b) => b.id === undoFrom)!.name} is closed. Ask the owner to open it to undo this sale.`}</p>
                )}

                <dl className="space-y-1.5 border-t border-line pt-3 text-[15px]">
                  {facts(a)
                    .filter(([, value]) => value !== "")
                    .map(([label, value]) => (
                      <div key={label}>{line(label, value)}</div>
                    ))}
                </dl>

                {a.sale && (
                  <p className={`text-[15px] font-semibold text-ink ${wrap}`}>
                    {`Sold${a.sale.buyer ? ` to ${a.sale.buyer}` : ""} on ${dayText(a.sale.onDay)}${a.sale.amount !== undefined ? ` for ${m(a.sale.amount)}` : ""}${a.sale.accountName ? `, into ${a.sale.accountName}` : ""}.`}
                  </p>
                )}

                {bill && (
                  <section aria-label="Purchase" className="space-y-2 border-t border-line pt-3 text-[14px]">
                    <h3 className={`mb-2 ${partTitle}`}>Purchase</h3>
                    <p className={`text-ink ${wrap}`}>{[bill.number, bill.supplierName, bill.billNo ? `bill ${bill.billNo}` : "", dayText(bill.billDate)].filter(Boolean).join(", ")}</p>
                    {bill.cancelled && <p className="font-semibold text-ink">Cancelled</p>}
                    {!bill.cancelled && bill.money && (
                      <p className="num font-semibold text-ink">
                        {bill.money.state === "paid" ? "Paid" : `${m(bill.money.left)} left to pay${bill.money.dueDate ? `, due ${dayText(bill.money.dueDate)}` : ""}`}
                      </p>
                    )}
                    {mayBill && (
                      <div className="flex flex-wrap gap-2">
                        {can("items.cost") && act("Correct the bill", { what: "bill" })}
                        {act("Cancel the purchase", { what: "cancelBill" })}
                      </div>
                    )}
                  </section>
                )}

                {a.jobs.length > 0 && (
                  <section aria-label="Repairs and service" className="border-t border-line pt-3 text-[14px]">
                    <h3 className={`mb-2 ${partTitle}`}>Repairs and service</h3>
                    <ul className="divide-y divide-line-soft">
                      {a.jobs.map((j) => (
                        <li key={j.id} className={`space-y-0.5 py-2 ${wrap}`}>
                          <p className="font-semibold text-ink">{`${KIND_TEXT[j.kind]}, ${dayText(j.sentOn)}${j.doneBy ? `, ${j.doneBy}` : ""}`}</p>
                          {[j.problem, j.done].filter(Boolean).map((t) => (
                            <p key={t} className="text-ink">
                              {t}
                            </p>
                          ))}
                          <p className="text-ink-muted">{j.backOn === null ? "Not back yet" : j.backOn !== j.sentOn ? `Back ${dayText(j.backOn)}` : ""}</p>
                          {j.expense && (
                            <p className="num text-ink-muted">
                              {[j.expense.amount !== undefined ? m(j.expense.amount) : "", j.expense.number, j.expense.state === "waiting" ? "waiting for approval" : "paid"].filter(Boolean).join(", ")}
                            </p>
                          )}
                          <div className="flex flex-wrap gap-2">
                            {j.backOn === null && can("assets.maintain") && !(a.state === "repair" && j.kind === "repair") && act("It's back", { what: "job", kind: "back", job: j })}
                            {j.expense === null && can("expense.create") && open_ && act("Add the cost", { what: "job", kind: "cost", job: j })}
                          </div>
                        </li>
                      ))}
                    </ul>
                  </section>
                )}

                <AssetFiles asset={a} onChanged={changed} />

                {a.steps.length > 0 && (
                  <section aria-label="History" className="border-t border-line pt-3 text-[14px]">
                    <h3 className={`mb-2 ${partTitle}`}>History</h3>
                    <ul className="divide-y divide-line-soft">
                      {a.steps.map((s, i) => (
                        <li key={i} className={`grid grid-cols-[88px_minmax(0,1fr)] gap-x-3 py-2 ${wrap}`}>
                          <span className="num text-ink-muted">{dayText(s.onDay)}</span>
                          <span className="min-w-0">
                            <span className="block font-medium text-ink">{stepText(s)}</span>
                            {s.note && <span className="block text-ink">{s.note}</span>}
                            <span className="block text-ink-muted">{`by ${s.actorName}`}</span>
                          </span>
                        </li>
                      ))}
                    </ul>
                  </section>
                )}

                <div className="flex flex-wrap gap-2 border-t border-line pt-3">
                  {can("assets.edit") && act("Edit", { what: "edit" })}
                  {act("Label", { what: "label" })}
                  {can("assets.assign") && a.state !== "person" && a.state !== "gone" && me.branches.some((b) => b.id !== a.branchId) && step("Move to another branch", "move")}
                  {mayDelete && act("Delete", { what: "delete" })}
                </div>
              </>
            )}
          </div>
        </Modal>
      )}
      {asked}
    </>
  );
}
