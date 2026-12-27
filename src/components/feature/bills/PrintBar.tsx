"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { MessageCircle, Printer } from "lucide-react";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { ReturnSlip } from "@/components/feature/returns/ReturnSlip.tsx";
import { billText, paymentText, returnText, whatsAppUrl, type Marks, type PaymentEntry } from "@/lib/receipt-text.ts";
import type { BillDetail } from "@/shared/billing-schemas.ts";
import type { ReturnDetail } from "@/shared/return-schemas.ts";
import { hasPermission } from "@/shared/permissions.ts";
import { A4Invoice } from "./A4Invoice.tsx";
import { loadPaperFont, printPaper, readPaper, savePaper, type Paper } from "./print.ts";
import { PaymentReceipt, Receipt } from "./Receipt.tsx";

// `foot`: in the Bills page's panel Print, WhatsApp and the `children` stay at the bottom; the paper size scrolls.
type Props = { foot?: boolean; children?: ReactNode } & (
  | { bill: BillDetail; duplicate?: boolean; payment?: never; note?: never; slip?: never }
  | ({ payment: PaymentEntry; bill?: never; note?: never; slip?: never } & Marks)
  | { note: ReturnDetail; bill?: never; payment?: never; slip?: never }
  // Any other paper, drawn for the chosen size. It goes to no customer; `send` gives it a WhatsApp of its own.
  | { slip: (paper: Paper) => ReactNode; send?: { phone: string; text: string }; bill?: never; payment?: never; note?: never }
);
// Over the panel's own padding, on the panel's own ground.
const FOOT = "sticky -bottom-5 z-10 -mx-5 -mb-5 space-y-2 bg-panel px-5 pt-2 pb-5 in-data-beside:bg-surface";

const SIZES: [Paper, string][] = [
  [80, "80 mm"],
  [58, "58 mm"],
  ["a4", "A4"],
];
const BUTTON = "flex min-h-12 flex-1 items-center justify-center gap-2 rounded-full px-5 text-base font-medium";

// Size, Print and WhatsApp for a bill, a return slip or a payment receipt, or a `slip` (WhatsApp with `send`). Nothing
// without bill.print, except for a `slip`, which is no bill.
export function PrintBar(props: Props) {
  const { me } = useSession();
  const [paper, setPaper] = useState(readPaper);
  const source = useRef<HTMLDivElement>(null);
  useEffect(loadPaperFont, []);
  // A foot is no use below the screen: the panel is brought wholly into view.
  const footRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    footRef.current?.closest('[role="region"]')?.scrollIntoView?.({ block: "nearest" });
  }, []);
  const { foot, children } = props;
  const atFoot = (content: ReactNode) => (
    <div ref={footRef} className={FOOT}>
      {content}
    </div>
  );
  if (!props.slip && !hasPermission(me.user, "bill.print")) return foot ? atFoot(children) : children;

  const { timezone } = me.shop;
  const whatsApp = () => {
    if (props.slip) return props.send ? whatsAppUrl(props.send.phone, props.send.text) : null;
    const phone = (props.bill ? props.bill.customer : props.note ? props.note.customer : props.payment.customer)?.phone ?? "";
    const text = props.bill ? billText(props.bill, timezone, props.duplicate) : props.note ? returnText(props.note, timezone) : paymentText(props.payment, timezone, props);
    return whatsAppUrl(phone, text);
  };
  const url = whatsApp();
  // A payment receipt is a slip also on A4 paper.
  const width = paper === 58 ? 58 : 80;

  const actions = (
    <>
      <button type="button" onClick={() => printPaper(source.current!.firstElementChild as HTMLElement, paper)} className={`${BUTTON} bg-primary text-on-primary`}>
        <Printer size={18} aria-hidden />
        Print
      </button>
      {url !== null && (
        <a href={url} target="_blank" rel="noopener noreferrer" className={`${BUTTON} bg-ink/5 text-ink`}>
          <MessageCircle size={18} aria-hidden />
          WhatsApp
        </a>
      )}
    </>
  );
  const sizes = (
      <div role="group" aria-label="Paper size" className="flex w-full justify-center gap-1 rounded-full bg-ink/5 p-1">
        {SIZES.map(([size, label]) => (
          <button
            key={label}
            type="button"
            aria-pressed={paper === size}
            onClick={() => {
              setPaper(size);
              savePaper(size);
            }}
            className={`min-h-11 flex-1 rounded-full px-3 text-sm font-medium ${paper === size ? "bg-ink text-panel" : "text-ink-muted"}`}
          >
            {label}
          </button>
        ))}
      </div>
  );
  const copy = (
    <>
      {/* What Print copies. */}
      <div ref={source} hidden>
        {props.slip ? (
          props.slip(paper)
        ) : props.note ? (
          <ReturnSlip note={props.note} paper={paper} />
        ) : !props.bill ? (
          <PaymentReceipt entry={props.payment} width={width} copy={props.copy} cancelled={props.cancelled} />
        ) : paper === "a4" ? (
          <A4Invoice bill={props.bill} duplicate={props.duplicate} />
        ) : (
          <Receipt bill={props.bill} width={width} duplicate={props.duplicate} />
        )}
      </div>
    </>
  );

  if (foot) {
    return (
      <>
        {sizes}
        {atFoot(
          <>
            <div className="flex flex-wrap gap-2">{actions}</div>
            {children}
          </>,
        )}
        {copy}
      </>
    );
  }
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        {sizes}
        {actions}
        {copy}
      </div>
      {children}
    </>
  );
}
