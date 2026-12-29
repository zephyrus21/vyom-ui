"use client";

import { useRef, useState } from "react";
import { ActionDialog } from "@/components/feature/customers/PaymentForm.tsx";
import { TextField } from "@/components/feature/settings/Field.tsx";
import { fieldErrors, type Errors } from "@/components/feature/settings/form.ts";
import { amountProblem, normalizedQty } from "@/lib/stock-form.ts";
import { toast } from "@/lib/ui-store.ts";
import { putBackBody } from "@/shared/consumable-schemas.ts";

/** What is left of one use, in what was used, packs or pieces. */
export type Used = { id: string; name: string; left: string; unit: string };

// Puts a use back, wholly or in part. The server knows what the unit allows and how much is left.
// `onClose(sent)`: once something was sent the caller reads again, as after a lost answer it may have been saved.
export function PutBack({ used, onClose }: { used: Used; onClose: (sent: boolean) => void }) {
  const [qty, setQty] = useState(used.left);
  const [notes, setNotes] = useState("");
  const [errors, setErrors] = useState<Errors>({});
  const sent = useRef(false);

  const draft = () => {
    const problem = amountProblem(qty, { unit: used.unit, wholeUnit: false, pieces: null });
    const parsed = putBackBody.omit({ requestKey: true }).safeParse({ qty: normalizedQty(qty), notes });
    const found = problem ? { qty: problem } : parsed.success ? {} : fieldErrors(parsed.error);
    setErrors(found);
    if (Object.keys(found).length > 0) return null;
    sent.current = true;
    return parsed.data!;
  };

  return (
    <ActionDialog
      title={`Put back ${used.name}`}
      path={`/stock/uses/${used.id}/put-back`}
      keyed
      submit="Save put back"
      check="the stock"
      draft={draft}
      dirty={qty !== used.left || notes !== ""}
      onClose={() => onClose(sent.current)}
      onSaved={() => {
        toast(`Put back ${normalizedQty(qty)} ${used.unit} of ${used.name}.`, "success");
        onClose(true);
      }}
    >
      <TextField id="put-back-qty" label={`Quantity (${used.unit})`} value={qty} onChange={setQty} inputMode="decimal" autoComplete="off" hint={`Up to ${used.left} ${used.unit} can be put back.`} error={errors.qty} />
      <TextField id="put-back-notes" label="Note (optional)" value={notes} onChange={setNotes} maxLength={200} error={errors.notes} />
    </ActionDialog>
  );
}
