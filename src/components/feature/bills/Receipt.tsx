"use client";

// The 80 mm and 58 mm slips. Black on white whatever the shop's colours.
import type { ReactNode } from "react";
import { useSession } from "@/components/system/SessionProvider.tsx";
import {
  balanceText,
  billPointsRows,
  billTitle,
  cancelledRows,
  COMPOSITION,
  dayText,
  hsnRows,
  METHOD,
  money,
  paidRows,
  paymentBalance,
  percent,
  returnedText,
  returnRows,
  taxNames,
  timeText,
  totalRows,
  type Marks,
  type PaymentEntry,
} from "@/lib/receipt-text.ts";
import type { BillDetail } from "@/shared/billing-schemas.ts";
import { stateText } from "@/shared/gst-states.ts";
import { BillBarcode } from "./BillBarcode.tsx";

type Width = 80 | 58;

// The printable width of each roll is less than the paper's.
export function Slip({ width, children }: { width: Width; children: ReactNode }) {
  return (
    <div
      className={`receipt mx-auto box-content bg-white py-[2mm] leading-snug tabular-nums text-black [overflow-wrap:anywhere] ${
        width === 80 ? "w-[72mm] px-[4mm] text-[12px]" : "w-[48mm] px-[5mm] text-[11px]"
      }`}
    >
      {children}
    </div>
  );
}

export const Rule = () => <div className="my-1.5 border-t border-dashed border-black" />;
const Mark = ({ children }: { children: ReactNode }) => (
  <div className="my-1 border-2 border-black py-0.5 text-center text-[14px] font-extrabold">{children}</div>
);

// The label wraps; the money never does, and drops to its own line when both don't fit.
export function Row({ label, value, name, strong }: { label: ReactNode; value: ReactNode; name?: string; strong?: boolean }) {
  return (
    // A long label wraps; its amount stays on its line.
    <div data-row={name} className={`flex items-end justify-between gap-x-2 ${strong ? "text-[14px] font-extrabold" : ""}`}>
      <span className="min-w-0 [overflow-wrap:anywhere]">{label}</span>
      <span className="ml-auto whitespace-nowrap">{value}</span>
    </div>
  );
}

export function Receipt({ bill, width, duplicate = false }: { bill: BillDetail; width: Width; duplicate?: boolean }) {
  const { timezone } = useSession().me.shop;
  const { seller, customer } = bill;
  const cur = seller.currency;
  const gst = bill.kind === "gst";
  const taxed = bill.kind !== "normal";
  const balance = balanceText(bill);
  const totals = totalRows(bill);
  return (
    <Slip width={width}>
      {cancelledRows(bill, timezone).map((text, i) => (i === 0 ? <Mark key={text}>{text}</Mark> : <div key={text} className="text-center font-bold">{text}</div>))}
      {duplicate && <Mark>Duplicate</Mark>}
      <div className="text-center">
        <div className="text-[15px] font-extrabold">{seller.name}</div>
        {bill.tagline && <div>{bill.tagline}</div>}
        {seller.branchName !== seller.name && <div>{seller.branchName}</div>}
        {seller.address && <div>{seller.address}</div>}
        {seller.phone && <div>Phone: {seller.phone}</div>}
        {taxed && seller.gstin && <div>GSTIN: {seller.gstin}</div>}
        <div className="mt-1 text-[13px] font-extrabold uppercase">{billTitle(bill.kind)}</div>
        {bill.kind === "supply" && <div>{COMPOSITION}</div>}
      </div>
      <Rule />
      <Row label="No." value={bill.number} />
      <Row label="Date" value={dayText(bill.date)} />
      <Row label="Time" value={timeText(bill.at, timezone)} />
      <div>Served by: {bill.staffName}</div>
      {customer?.name && <div>Customer: {customer.name}</div>}
      {customer?.phone && <div>Phone: {customer.phone}</div>}
      {taxed && customer?.gstin && <div>Customer GSTIN: {customer.gstin}</div>}
      {taxed && customer?.address && <div>Address: {customer.address}</div>}
      {gst && bill.placeOfSupply && <div>{`Place of supply: ${stateText(bill.placeOfSupply)}`}</div>}
      <Rule />
      {bill.lines.map((line, i) => (
        <div key={i} className="mb-1">
          <div className="font-bold">{line.name}</div>
          {gst && <div>{`HSN ${line.hsn} · GST ${percent(line.gstRate)}`}</div>}
          {bill.kind === "supply" && line.hsn && <div>{`HSN ${line.hsn}`}</div>}
          <Row label={`${line.qty} ${line.unitName} × ${money(line.price, cur)}`} value={<span data-amount>{money(line.amount, cur)}</span>} />
          {line.lineDiscount !== "0.00" && <div>{`Item discount: ${money(line.lineDiscount, cur)}`}</div>}
          {returnedText(line) && <div className="font-bold">{returnedText(line)}</div>}
        </div>
      ))}
      <Rule />
      <div data-block="totals">
        {totals.map((row, i) => (
          <Row key={row.label} name={row.label} label={row.label} value={row.value} strong={i === totals.length - 1} />
        ))}
      </div>
      {gst && (
        <>
          <Rule />
          <div data-block="hsn">
            <div className="font-extrabold">{bill.pricesIncludeGst ? "GST included in the prices" : "GST summary"}</div>
            {hsnRows(bill).map((row) => (
              <div key={`${row.hsn}|${row.rate}`} className="mt-1">
                <div className="font-bold">{`HSN ${row.hsn} @ ${row.rate}`}</div>
                <Row label="Taxable" value={money(row.taxable, cur)} />
                {taxNames(bill).map((t) => (
                  <Row key={t} label={t.toUpperCase()} value={money(row[t], cur)} />
                ))}
              </div>
            ))}
            <div className="mt-1 border-t border-black pt-1 font-bold">
              <Row label="Total taxable" value={money(bill.taxable, cur)} />
              {taxNames(bill).map((t) => (
                <Row key={t} label={`Total ${t.toUpperCase()}`} value={money(bill[t], cur)} />
              ))}
            </div>
          </div>
        </>
      )}
      <Rule />
      <div data-block="paid">
        {paidRows(bill).flatMap((row) => [
          <Row key={row.label} name={row.label} label={row.label} value={row.value} />,
          ...row.notes.map((n) => <Row key={n.label} label={n.label} value={n.value} />),
        ])}
      </div>
      {balance && <div className="mt-1 font-extrabold">{balance}</div>}
      {billPointsRows(bill).map((text) => (
        <div key={text} className="mt-1">
          {text}
        </div>
      ))}
      {returnRows(bill).map((text) => (
        <div key={text} className="mt-1 font-bold">
          {text}
        </div>
      ))}
      {bill.footer && (
        <>
          <Rule />
          <div className="whitespace-pre-wrap text-center">{bill.footer}</div>
        </>
      )}
      <Rule />
      {/* 2 and 3 printer dots. */}
      <BillBarcode number={bill.number} module={width === 80 ? 0.375 : 0.25} />
    </Slip>
  );
}

/** A payment towards udhaar. It is no tax document: no GSTIN. */
export function PaymentReceipt({ entry, width = 80, copy = false, cancelled = false }: { entry: PaymentEntry; width?: Width } & Marks) {
  const { timezone } = useSession().me.shop;
  const { shop, branch, customer } = entry;
  return (
    <Slip width={width}>
      {cancelled && <Mark>CANCELLED</Mark>}
      {copy && <Mark>Copy</Mark>}
      <div className="text-center">
        <div className="text-[15px] font-extrabold">{shop.name}</div>
        {shop.tagline && <div>{shop.tagline}</div>}
        {branch.name !== shop.name && <div>{branch.name}</div>}
        {branch.address && <div>{branch.address}</div>}
        {branch.phone && <div>Phone: {branch.phone}</div>}
        <div className="mt-1 text-[13px] font-extrabold uppercase">Payment receipt</div>
      </div>
      <Rule />
      <Row label="No." value={entry.receiptNo} />
      <Row label="Date" value={dayText(entry.date)} />
      <Row label="Time" value={timeText(entry.at, timezone)} />
      <div>Received by: {entry.staffName}</div>
      {customer.name && <div>Customer: {customer.name}</div>}
      {customer.phone && <div>Phone: {customer.phone}</div>}
      <Rule />
      <Row label="Received" value={money(entry.amount, shop.currency)} strong />
      <Row label="Paid by" value={METHOD[entry.method]} />
      {!cancelled && <div className="mt-1 font-extrabold">{paymentBalance(entry)}</div>}
      {shop.receiptFooter && (
        <>
          <Rule />
          <div className="whitespace-pre-wrap text-center">{shop.receiptFooter}</div>
        </>
      )}
    </Slip>
  );
}
