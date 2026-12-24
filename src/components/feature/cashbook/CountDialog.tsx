"use client";

// Counting the drawer. Nothing here shows, or asks for, what should be there until the count is saved.
import { useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import type { z } from "zod";
import { primaryButton, secondaryButton } from "@/components/feature/settings/Field.tsx";
import { RetryNotice } from "@/components/feature/stock/RetryNotice.tsx";
import { TextBox } from "@/components/feature/stock/TextBox.tsx";
import { ActionDialog } from "@/components/feature/customers/PaymentForm.tsx";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { Modal } from "@/components/ui/Modal.tsx";
import { balanceText, signedMoneyText, useHere } from "@/lib/cashbook.ts";
import { countBody, type countResponse } from "@/shared/cashbook-schemas.ts";
import { CountFigures } from "./Counts.tsx";
import { LineRows } from "./Lines.tsx";

type Count = z.infer<typeof countResponse>;

export function CountDialog({ onClose, onDone, onTakeOut }: { onClose: () => void; onDone: () => void; onTakeOut?: () => void }) {
  // Asked as the form opens: its `now` says from when money recorded meanwhile is named.
  const { here, error: hereError, reload } = useHere();
  const [counted, setCounted] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string>();
  const [done, setDone] = useState<Count | null>(null);

  if (done !== null) return <Result count={done} onClose={onClose} onTakeOut={onTakeOut} />;
  return (
    <ActionDialog<Count>
      title="Count the drawer"
      path="/cashbook/counts"
      keyed
      submit={here === null ? null : "Save count"}
      check="the Counts tab"
      dirty={counted !== "" || note !== ""}
      draft={() => {
        const amount = countBody.shape.counted.safeParse(counted);
        if (!amount.success) {
          setError(counted.trim() === "" ? "Type the cash you counted." : amount.error.issues[0]!.message);
          document.getElementById("count-cash")?.focus();
          return null;
        }
        return { counted: amount.data, note: note.trim(), openedAt: here!.now };
      }}
      onClose={onClose}
      onRefused={onDone}
      onSaved={(count) => {
        // Without a result it is not known what was saved: the form freezes, and Try again asks again.
        if (!count?.no) throw new Error("no count");
        setDone(count);
        onDone();
      }}
    >
      {here === null && hereError !== null && <RetryNotice message={hereError} onRetry={reload} />}
      {here === null && hereError === null && (
        <p className="flex items-center gap-2 text-[14px] text-ink-muted">
          <Loader2 size={16} className="animate-spin" aria-hidden /> Loading…
        </p>
      )}
      <TextBox
        id="count-cash"
        label="Cash in the drawer"
        inputMode="decimal"
        autoComplete="off"
        value={counted}
        frozen={false}
        onChange={(text) => {
          setCounted(text);
          setError(undefined);
        }}
        error={error}
      />
      <TextBox id="count-note" label="Note (optional)" maxLength={200} autoComplete="off" value={note} frozen={false} onChange={setNote} />
    </ActionDialog>
  );
}

function Result({ count, onClose, onTakeOut }: { count: Count; onClose: () => void; onTakeOut?: () => void }) {
  const { me } = useSession();
  const { currency } = me.shop;
  const summary = useRef<HTMLParagraphElement>(null);
  useEffect(() => summary.current?.focus(), []);
  const off = /[1-9]/.test(count.difference);
  const amount = balanceText(count.difference.replace("-", ""), currency);
  const said =
    count.expected === null
      ? `Saved. The drawer starts at ${balanceText(count.counted, currency)}.`
      : !off
        ? "Saved. Nothing missing, nothing extra."
        : `Saved. ${count.difference.startsWith("-") ? "Missing" : "Extra"} ${amount}.`;
  return (
    <Modal title="Drawer counted" onClose={onClose}>
      <div className="space-y-4">
        <p ref={summary} tabIndex={-1} role="status" className="text-[17px] font-extrabold text-ink focus:outline-none">
          {said}
        </p>
        <CountFigures count={count} />
        {count.after.length > 0 && (
          <div className="space-y-1.5 rounded-xl border border-line bg-warn-bg px-3.5 py-2.5 text-[14px] text-ink">
            <p className="font-bold">
              {`Recorded while you were counting, together ${signedMoneyText(count.afterSum, currency)}.${off ? " This may be why there is a difference." : ""}`}
            </p>
            <LineRows lines={count.after} />
          </div>
        )}
        {onTakeOut && (
          <button type="button" onClick={onTakeOut} className={`${secondaryButton} w-full`}>
            Take money out
          </button>
        )}
        <button type="button" onClick={onClose} className={`${primaryButton} w-full`}>
          Done
        </button>
      </div>
    </Modal>
  );
}
