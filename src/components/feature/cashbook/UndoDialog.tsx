"use client";

import { useState } from "react";
import { TextBox } from "@/components/feature/stock/TextBox.tsx";
import { ActionDialog, paiseOf } from "@/components/feature/customers/PaymentForm.tsx";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { useBranch } from "@/lib/branch-store.ts";
import { kindText, signedMoneyText } from "@/lib/cashbook.ts";
import { money } from "@/lib/receipt-text.ts";
import { toast } from "@/lib/ui-store.ts";
import { formatMoney } from "@/shared/decimal.ts";
import type { CashLineRow } from "@/shared/cashbook-schemas.ts";
import { useCashBack } from "./CashQuestion.tsx";
import type { Written } from "./MoneyDialog.tsx";

// What the undo did to drawers of other branches, each named.
function otherDrawers(lines: CashLineRow[], active: string | null, currency: string): string[] {
  const net = new Map<string, bigint>();
  for (const l of lines) if (l.accountId === null && l.branchId !== active) net.set(l.branchName, (net.get(l.branchName) ?? 0n) + paiseOf(l.amount));
  return [...net].map(([name, sum]) =>
    sum === 0n ? `The drawer of ${name} is unchanged` : `${money(formatMoney(sum < 0n ? -sum : sum), currency)} ${sum < 0n ? "out of" : "into"} the drawer of ${name}`,
  );
}

// Undo adds the opposite line. When a count already covered the cash, the server asks what happened to it.
export function UndoDialog({ line, onClose, onSaved, onRefused }: { line: CashLineRow; onClose: () => void; onSaved: (written: Written) => void; onRefused: () => void }) {
  const { me } = useSession();
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string>();
  const cashBack = useCashBack(undefined, line.moveId !== null ? "at" : line.amount.startsWith("-") ? "to" : "from");
  const active = useBranch((state) => state.activeBranchId);
  return (
    <ActionDialog<Written>
      title={`Undo · ${kindText(line.kind, line.amount)} ${signedMoneyText(line.amount, me.shop.currency)}`}
      path={`/cashbook/lines/${line.id}/undo`}
      keyed
      submit="Undo"
      check="the cash book"
      dirty={reason !== "" || cashBack.answered}
      draft={() => {
        if (reason.trim() === "") {
          setError("Please give a reason.");
          document.getElementById("undo-line-reason")?.focus();
          return null;
        }
        if (cashBack.missing()) return null;
        return { reason: reason.trim(), ...cashBack.body };
      }}
      onClose={onClose}
      onRefused={(failure) => {
        if (!cashBack.refused(failure)) onRefused();
      }}
      onSaved={(written) => {
        if (!written?.lines) throw new Error("no lines");
        toast(["Undone", ...otherDrawers(written.lines, active, me.shop.currency)].join(". "), "success");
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
      {cashBack.question}
    </ActionDialog>
  );
}
