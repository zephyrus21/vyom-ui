"use client";

import { useRef, useState } from "react";
import { MessageCircle, Printer } from "lucide-react";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { ReturnSlip } from "@/components/feature/returns/ReturnSlip.tsx";
import { billText, paymentText, returnText, whatsAppUrl, type Marks, type PaymentEntry } from "@/lib/receipt-text.ts";
import type { BillDetail } from "@/shared/billing-schemas.ts";
import type { ReturnDetail } from "@/shared/return-schemas.ts";
import { hasPermission } from "@/shared/permissions.ts";
import { A4Invoice } from "./A4Invoice.tsx";
import { printPaper, readPaper, savePaper, type Paper } from "./print.ts";
import { PaymentReceipt, Receipt } from "./Receipt.tsx";

type Props =
  | { bill: BillDetail; duplicate?: boolean; payment?: never; note?: never }
  | ({ payment: PaymentEntry; bill?: never; note?: never } & Marks)
  | { note: ReturnDetail; bill?: never; payment?: never };

const SIZES: [Paper, string][] = [
  [80, "80 mm"],
  [58, "58 mm"],
  ["a4", "A4"],
];
const BUTTON = "flex min-h-11 items-center justify-center gap-2 rounded-xl px-4 text-sm font-bold";

// Size, Print and WhatsApp for a bill, a return slip or a payment receipt. Nothing without bill.print.
export function PrintBar(props: Props) {
  const { me } = useSession();
  const [paper, setPaper] = useState(readPaper);
  const source = useRef<HTMLDivElement>(null);
  if (!hasPermission(me.user, "bill.print")) return null;

  const { timezone } = me.shop;
  const phone = (props.bill ? props.bill.customer : props.note ? props.note.customer : props.payment.customer)?.phone ?? "";
  const text = props.bill
    ? billText(props.bill, timezone, props.duplicate)
    : props.note
      ? returnText(props.note, timezone)
      : paymentText(props.payment, timezone, props);
  // A payment receipt is a slip also on A4 paper.
  const width = paper === 58 ? 58 : 80;

  return (
    <div className="flex flex-wrap items-center gap-2">
      <div role="group" aria-label="Paper size" className="flex gap-1 rounded-xl border border-line bg-panel p-1">
        {SIZES.map(([size, label]) => (
          <button
            key={label}
            type="button"
            aria-pressed={paper === size}
            onClick={() => {
              setPaper(size);
              savePaper(size);
            }}
            className={`min-h-11 rounded-lg px-3 text-sm font-bold ${paper === size ? "bg-primary text-on-primary" : "text-ink-muted"}`}
          >
            {label}
          </button>
        ))}
      </div>
      <button type="button" onClick={() => printPaper(source.current!.firstElementChild as HTMLElement, paper)} className={`${BUTTON} bg-primary text-on-primary`}>
        <Printer size={18} aria-hidden />
        Print
      </button>
      <a href={whatsAppUrl(phone, text)} target="_blank" rel="noopener noreferrer" className={`${BUTTON} border border-line bg-panel text-ink`}>
        <MessageCircle size={18} aria-hidden />
        WhatsApp
      </a>
      {/* What Print copies. */}
      <div ref={source} hidden>
        {props.note ? (
          <ReturnSlip note={props.note} paper={paper} />
        ) : !props.bill ? (
          <PaymentReceipt entry={props.payment} width={width} copy={props.copy} cancelled={props.cancelled} />
        ) : paper === "a4" ? (
          <A4Invoice bill={props.bill} duplicate={props.duplicate} />
        ) : (
          <Receipt bill={props.bill} width={width} duplicate={props.duplicate} />
        )}
      </div>
    </div>
  );
}
