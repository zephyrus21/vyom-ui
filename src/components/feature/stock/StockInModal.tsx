"use client";

import { useState, type ComponentProps } from "react";
import type { Unsent } from "@/components/feature/expenses/ExpenseForm.tsx";
import { PurchaseForm } from "@/components/feature/purchases/PurchaseForm.tsx";
import { PurchaseView } from "@/components/feature/purchases/PurchaseView.tsx";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { mayRecordPurchases } from "@/lib/purchase-form.ts";
import { toast } from "@/lib/ui-store.ts";
import { StockMovementModal } from "./StockMovementModal.tsx";

// Stock in: a delivery or an opening count. See StockMovementModal. What was bought is better recorded as a purchase.
export function StockInModal(props: Omit<ComponentProps<typeof StockMovementModal>, "mode" | "note">) {
  const { me } = useSession();
  const [buying, setBuying] = useState(false);
  // A saved purchase with something to say about it.
  const [saved, setSaved] = useState<{ id: string; notice: string | null; unsent?: Unsent[] } | null>(null);
  if (saved) return <PurchaseView id={saved.id} notice={saved.notice} unsent={saved.unsent} onClose={props.onClose} onChanged={props.onDone} />;
  if (buying) {
    return (
      <PurchaseForm
        kind="purchase"
        onClose={props.onClose}
        onSaved={(purchase, notice, unsent) => {
          props.onDone();
          if (notice !== null || unsent?.length) return setSaved({ id: purchase.id, notice, unsent });
          toast(`${purchase.number} saved.`, "success");
          props.onClose();
        }}
      />
    );
  }
  return (
    <StockMovementModal
      mode="in"
      {...props}
      note={
        mayRecordPurchases(me.user) && (
          <p className="mb-4 flex flex-wrap items-center gap-x-2 text-[14px] text-ink-muted">
            Bought from a supplier?
            <button type="button" onClick={() => setBuying(true)} className="min-h-11 font-medium text-primary-ink underline">
              Record a purchase
            </button>
          </p>
        )
      }
    />
  );
}
