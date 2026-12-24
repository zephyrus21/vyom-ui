"use client";

import { useState } from "react";
import { TextBox } from "@/components/feature/stock/TextBox.tsx";
import { ActionDialog } from "@/components/feature/customers/PaymentForm.tsx";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { kindText, signedMoneyText } from "@/lib/cashbook.ts";
import { toast } from "@/lib/ui-store.ts";
import type { CashLineRow } from "@/shared/cashbook-schemas.ts";
import { CashQuestion } from "./CashQuestion.tsx";
import type { Written } from "./MoneyDialog.tsx";

// Undo adds the opposite line. When a count already covered the cash, the server asks what happened to it.
export function UndoDialog({ line, onClose, onSaved, onRefused }: { line: CashLineRow; onClose: () => void; onSaved: (written: Written) => void; onRefused: () => void }) {
  const { me } = useSession();
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string>();
  const [asked, setAsked] = useState<{ lastCountAt: string | null } | null>(null);
  const [cashBack, setCashBack] = useState<"now" | "wrong" | null>(null);
  const [unanswered, setUnanswered] = useState(false);
  return (
    <ActionDialog<Written>
      title={`Undo · ${kindText(line.kind, line.amount)} ${signedMoneyText(line.amount, me.shop.currency)}`}
      path={`/cashbook/lines/${line.id}/undo`}
      keyed
      submit="Undo"
      check="the cash book"
      dirty={reason !== "" || cashBack !== null}
      draft={() => {
        if (reason.trim() === "") {
          setError("Please give a reason.");
          document.getElementById("undo-line-reason")?.focus();
          return null;
        }
        if (asked && cashBack === null) return (setUnanswered(true), null);
        return { reason: reason.trim(), ...(asked && { cashBack }) };
      }}
      onClose={onClose}
      onRefused={(failure) => {
        if (failure.code === "CASH_QUESTION") setAsked({ lastCountAt: (failure.details?.lastCountAt as string | undefined) ?? null });
        else onRefused();
      }}
      say={(failure) => (failure.code === "CASH_QUESTION" ? "The drawer was counted after this was recorded. Answer the question above, then press Undo again." : undefined)}
      onSaved={(written) => {
        if (!written?.lines) throw new Error("no lines");
        toast("Undone", "success");
        onSaved(written);
      }}
    >
      <p className="text-[14px] text-ink-muted">
        {line.moveId !== null ? "Both sides of the move are undone, with today's date. The book keeps all of it." : "An opposite entry is added, with today's date. The book keeps both."}
      </p>
      <TextBox
        id="undo-line-reason"
        label="Reason"
        maxLength={200}
        autoComplete="off"
        value={reason}
        frozen={false}
        onChange={(text) => {
          setReason(text);
          setError(undefined);
        }}
        error={error}
      />
      {asked !== null && (
        <CashQuestion
          kind="undo"
          lastCountAt={asked.lastCountAt}
          value={cashBack}
          onChange={(value) => {
            setCashBack(value);
            setUnanswered(false);
          }}
        />
      )}
      {unanswered && (
        <p role="alert" className="text-[13px] font-semibold text-ink">
          Say whether the cash was handed over now.
        </p>
      )}
    </ActionDialog>
  );
}
