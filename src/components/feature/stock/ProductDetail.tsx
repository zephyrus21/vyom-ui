"use client";

import { useEffect, useState, type ReactNode } from "react";
import { Loader2 } from "lucide-react";
import type { z } from "zod";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { secondaryButton } from "@/components/feature/settings/Field.tsx";
import { Modal } from "@/components/ui/Modal.tsx";
import { api, messageOf } from "@/lib/api.ts";
import { useBranch } from "@/lib/branch-store.ts";
import { moneyText } from "@/lib/money.ts";
import { rightFor, shortText, variantLabel } from "@/lib/stock-form.ts";
import { hasPermission } from "@/shared/permissions.ts";
import { stockText, todayIn } from "@/shared/stock-rules.ts";
import type { productDetail } from "@/shared/product-schemas.ts";
import { BatchList } from "./BatchList.tsx";
import { Deliveries } from "./Deliveries.tsx";
import { HistoryList } from "./HistoryList.tsx";
import { CorrectCountPanel } from "./CorrectCount.tsx";

type Detail = z.infer<typeof productDetail>;
const STATUS = { out: "Out", low: "Low", ok: "In stock" } as const;

// What the product holds in the active branch, and in the person's other branches: stock by variant, the batches, and the
// history. Cost is shown only when the server sent it. Changing a batch reloads the stock behind the dialog.
export function ProductDetail({
  productId,
  reloadKey = 0,
  onClose,
  onDone,
  extra,
}: {
  productId: string;
  /** Changes when the list behind has been read again, so what is shown here is too. */
  reloadKey?: number;
  onClose: () => void;
  onDone: () => void;
  /** More sections for one item, over the history. `stamp` changes when the stock did. */
  extra?: (product: Detail, stamp: number, changed: () => void, closed: boolean) => ReactNode;
}) {
  const { me } = useSession();
  const [product, setProduct] = useState<Detail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [changes, setChanges] = useState(0);
  const activeBranchId = useBranch((state) => state.activeBranchId);
  const branch = me.branches.find((b) => b.id === activeBranchId);
  // A closed branch takes no changes from staff: its stock is read only, as the stock screen says.
  const closed = branch !== undefined && !branch.isOpen && me.user.role !== "Owner";
  const own = product?.ownUse ?? false;
  const canExpiry = hasPermission(me.user, rightFor(own, "expiry")) && !closed;
  const canHistory = hasPermission(me.user, "activity.view");
  const today = todayIn(me.shop.timezone);
  const canCount = hasPermission(me.user, rightFor(own, "out")) && !closed;
  const [correcting, setCorrecting] = useState<string | null>(null);
  // A save that is running keeps the detail where it is until its answer is shown.
  const [counting, setCounting] = useState(false);
  const [batchBusy, setBatchBusy] = useState(false);
  const changed = () => {
    setChanges((n) => n + 1);
    onDone();
  };

  useEffect(() => {
    // An older read that answers late is dropped.
    let live = true;
    api<Detail>("GET", `/products/${productId}`).then(
      (read) => {
        if (!live) return;
        setProduct(read);
        setError(null);
      },
      (failed: unknown) => {
        if (live) setError(messageOf(failed));
      },
    );
    return () => {
      live = false;
    };
  }, [productId, attempt, changes, reloadKey]);

  const label = (v: Detail["variants"][number]) => (v.optionValues.length > 0 ? variantLabel(v.optionValues) : (product?.name ?? ""));

  return (
    <Modal place="beside" title={product?.name ?? "Details"} busy={counting || batchBusy} onClose={onClose}>
      {error !== null && (
        <div className="flex flex-wrap items-center gap-3">
          <p role="alert" className="text-[14px] font-semibold text-ink">
            {error}
          </p>
          <button
            type="button"
            onClick={() => {
              setError(null);
              setAttempt((n) => n + 1);
            }}
            className={secondaryButton}
          >
            Try again
          </button>
        </div>
      )}
      {product === null && error === null && (
        <p className="flex items-center gap-2 text-[14px] text-ink-muted">
          <Loader2 size={16} className="animate-spin" aria-hidden /> Loading…
        </p>
      )}
      {product !== null && (
        <div className="space-y-6">
          <section aria-labelledby="stock-title" className="space-y-3">
            <h3 id="stock-title" className="text-[15px] font-semibold text-ink">
              {!product.countsStock ? "Price" : product.optionNames.length > 0 ? `Stock by ${product.optionNames.join(" and ")}` : "In this branch"}
            </h3>
            {!product.countsStock && <p className="text-[14px] text-ink-muted">{"Stock isn't counted for this product."}</p>}
            <ul className="divide-y divide-line-soft">
              {product.variants.map((v) => (
                <li key={v.id} className="space-y-1 py-2.5">
                  <p className="text-[14px] font-semibold text-ink [overflow-wrap:anywhere]">{label(v)}</p>
                  {product.countsStock && (
                    <p className="num text-[14px] text-ink">
                      {stockText(v.stock, product.unitName, product.pieceUnitName)}
                      {v.status && ` · ${STATUS[v.status]}`}
                    </p>
                  )}
                  {(!own || v.costPrice != null) && (
                    <p className="num text-[13px] text-ink-muted">
                      {[own ? null : `Price ${moneyText(v.price, me.shop.currency)}`, v.costPrice != null ? `Cost ${moneyText(v.costPrice, me.shop.currency)}` : null].filter(Boolean).join(" · ")}
                    </p>
                  )}
                  {shortText(v.short, product.unitName, product.pieceUnitName) && correcting !== v.id && (
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-[13px] font-semibold text-warn [overflow-wrap:anywhere]">{`${shortText(v.short, product.unitName, product.pieceUnitName)} sold without stock`}</p>
                      {canCount && (
                        <button type="button" onClick={() => setCorrecting(v.id)} className={secondaryButton}>
                          Correct the count
                        </button>
                      )}
                    </div>
                  )}
                  {correcting === v.id && (
                    <CorrectCountPanel
                      product={product}
                      variantId={v.id}
                      onSaved={() => {
                        setCorrecting(null);
                        changed();
                      }}
                      onBusy={setCounting}
                      onStale={changed}
                      onClose={() => {
                        setCorrecting(null);
                        changed();
                      }}
                    />
                  )}
                </li>
              ))}
            </ul>
          </section>

          {product.countsStock && product.otherBranches.length > 0 && (
            <section aria-labelledby="other-title" className="space-y-3">
              <h3 id="other-title" className="text-[15px] font-semibold text-ink">
                Other branches
              </h3>
              <ul className="divide-y divide-line-soft">
                {product.otherBranches.map((b) => {
                  const v = product.variants.find((x) => x.id === b.variantId);
                  return (
                    <li key={`${b.branchName}-${b.variantId}`} className="py-2.5 text-[14px] text-ink [overflow-wrap:anywhere]">
                      <span className="font-semibold">{b.branchName}</span>
                      {v && v.optionValues.length > 0 && <span className="text-ink-muted"> · {label(v)}</span>}
                      <span className="num block">{stockText({ packs: b.packs, loose: b.loose }, product.unitName, product.pieceUnitName)}</span>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}

          {product.countsStock && <BatchList product={product} reloadKey={reloadKey} today={today} canExpiry={canExpiry} onChanged={changed} onBusy={setBatchBusy} />}

          {product.countsStock && <Deliveries productId={product.id} stamp={changes + reloadKey} onChanged={changed} />}

          {extra?.(product, changes + reloadKey, changed, closed)}

          {canHistory && (
            <HistoryList
              productId={product.id}
              productName={product.name}
              unit={product.unitName}
              pieceUnit={product.pieceUnitName}
              currency={me.shop.currency}
              timezone={me.shop.timezone}
              reloadKey={changes + reloadKey}
              // What is for own use is put back from its uses, above.
              putBack={!own && !closed && hasPermission(me.user, "stock.out")}
              onChanged={changed}
            />
          )}
        </div>
      )}
    </Modal>
  );
}
