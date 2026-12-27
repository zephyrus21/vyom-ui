"use client";

// The printed payslip, A4 or receipt roll, and its Print and WhatsApp.
import { PrintBar } from "@/components/feature/bills/PrintBar.tsx";
import { CELL, NUM } from "@/components/feature/bills/A4Invoice.tsx";
import { Row, Rule, Slip as Roll } from "@/components/feature/bills/Receipt.tsx";
import type { Paper } from "@/components/feature/bills/print.ts";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { dayOf } from "@/lib/receipt-text.ts";
import { amountInWords } from "@/shared/bill-math.ts";
import { dayLines, inRupees, paidRow, payslipRows, payslipText, slipPeriod, undoneText, type Slip } from "./slip-text.ts";

type Props = { slip: Slip };

function PayslipRoll({ slip: s, width }: Props & { width: 80 | 58 }) {
  const { shop } = useSession().me;
  const undone = undoneText(s, shop.timezone);
  const paid = paidRow(s, shop);
  const days = dayLines(s, shop.currency);
  const words = inRupees(s, shop.currency);
  return (
    <Roll width={width}>
      <div className="text-center">
        <div className="text-[15px] font-extrabold">{shop.name}</div>
        {shop.tagline && <div>{shop.tagline}</div>}
        {s.branchName !== shop.name && <div>{s.branchName}</div>}
        {s.branch.address && <div>{s.branch.address}</div>}
        {s.branch.phone && <div>Phone: {s.branch.phone}</div>}
        <div className="mt-1 text-[13px] font-extrabold uppercase">Payslip</div>
      </div>
      {undone && <div className="my-1 border-2 border-black p-1 text-center font-extrabold">{undone}</div>}
      <Rule />
      <Row label="No." value={s.number} />
      <Row label="Confirmed" value={dayOf(s.madeAt, shop.timezone)} />
      <div className="font-bold">{s.name}</div>
      <div>{slipPeriod(s)}</div>
      {days.length > 0 && <Rule />}
      {days.map((line) => (
        <div key={line}>{line}</div>
      ))}
      <Rule />
      {payslipRows(s, shop.currency).map((row, i) => (
        <div key={i}>
          <Row label={row.label} value={row.value} strong={row.strong} />
          {row.notes?.map((note) => (
            <div key={note} className="pl-2">
              {note}
            </div>
          ))}
        </div>
      ))}
      {words !== null && <div>{amountInWords(words)}</div>}
      {paid && (
        <>
          <Rule />
          <Row label={paid.label} value={paid.value} />
        </>
      )}
    </Roll>
  );
}

function PayslipA4({ slip: s }: Props) {
  const { shop } = useSession().me;
  const undone = undoneText(s, shop.timezone);
  const paid = paidRow(s, shop);
  const words = inRupees(s, shop.currency);
  return (
    <div className="invoice mx-auto w-[190mm] bg-white text-[10pt] leading-snug tabular-nums text-black [overflow-wrap:anywhere]">
      <div className="flex items-start justify-between gap-6">
        <div className="min-w-0 flex-1">
          <div className="text-[14pt] font-extrabold">{shop.name}</div>
          {shop.tagline && <div>{shop.tagline}</div>}
          {s.branchName !== shop.name && <div>{s.branchName}</div>}
          {s.branch.address && <div>{s.branch.address}</div>}
          {s.branch.phone && <div>Phone: {s.branch.phone}</div>}
        </div>
        <div className="max-w-[80mm] text-right">
          <div className="text-[14pt] font-extrabold uppercase">Payslip</div>
          <div>{`No. ${s.number}`}</div>
          <div>{`Confirmed ${dayOf(s.madeAt, shop.timezone)}`}</div>
        </div>
      </div>
      {undone && <div className="mt-2 border-2 border-black p-1 text-center font-extrabold">{undone}</div>}
      <div className="mt-3 border border-black p-2">
        <div className="text-[12pt] font-bold">{s.name}</div>
        <div>{slipPeriod(s)}</div>
        {dayLines(s, shop.currency).map((line) => (
          <div key={line}>{line}</div>
        ))}
      </div>
      <table className="mt-3 w-full border-collapse">
        <tbody>
          {payslipRows(s, shop.currency).map((row, i) => (
            <tr key={i} className={`break-inside-avoid ${row.strong ? "text-[12pt] font-extrabold" : ""}`}>
              <td className={`${CELL} w-full`}>
                {row.label}
                {row.notes?.map((note) => (
                  <div key={note} className="pl-3 text-[9pt]">
                    {note}
                  </div>
                ))}
              </td>
              <td className={NUM}>{row.value}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="break-inside-avoid">
        {words !== null && (
          <div className="mt-2">
            <div className="font-bold">Amount in words</div>
            <div>{amountInWords(words)}</div>
          </div>
        )}
        {paid && (
          <div className="mt-3 flex justify-between gap-4 border-t border-black pt-1">
            <span>{paid.label}</span>
            <span className="whitespace-nowrap">{paid.value}</span>
          </div>
        )}
        <div className="mt-14 flex justify-between gap-6 text-center">
          <div className="w-[60mm] border-t border-black pt-1">Received by</div>
          <div className="w-[60mm] border-t border-black pt-1">
            {`For ${shop.name}`}
            <div>Authorised signatory</div>
          </div>
        </div>
      </div>
    </div>
  );
}

export const PayslipPaper = ({ paper, ...props }: Props & { paper: Paper }) => (paper === "a4" ? <PayslipA4 {...props} /> : <PayslipRoll {...props} width={paper} />);

// Size and Print, and with `phone` ("" lets the contact be chosen) WhatsApp.
export function PayslipPrint({ slip, phone }: { slip: Slip; phone?: string }) {
  const { shop } = useSession().me;
  return (
    <PrintBar
      slip={(paper) => <PayslipPaper slip={slip} paper={paper} />}
      send={phone === undefined ? undefined : { phone, text: payslipText(slip, shop) }}
    />
  );
}
