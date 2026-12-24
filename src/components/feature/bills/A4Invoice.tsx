"use client";

// One A4 layout for all three kinds of bill. Black on white. The table's header, with the bill's number, repeats on
// every page, no line is split, and the totals stay together with the last line.
import type { ReactNode } from "react";
import { useSession } from "@/components/system/SessionProvider.tsx";
import {
  balanceText, billPointsRows,
  billTitle,
  cancelledRows,
  COMPOSITION,
  dayText,
  hsnRows,
  money,
  paidRows,
  percent,
  returnedText,
  returnRows,
  taxNames,
  timeText,
  totalRows,
} from "@/lib/receipt-text.ts";
import { amountInWords } from "@/shared/bill-math.ts";
import type { BillDetail } from "@/shared/billing-schemas.ts";
import { parseMoney } from "@/shared/decimal.ts";
import { stateText } from "@/shared/gst-states.ts";
import { BillBarcode } from "./BillBarcode.tsx";

export const CELL = "border border-black px-1 py-0.5 align-top";
export const NUM = `${CELL} whitespace-nowrap text-right`;

export function Row({ label, value, name, strong }: { label: string; value: string; name?: string; strong?: boolean }) {
  return (
    <div data-row={name} className={`flex justify-between gap-4 ${strong ? "border-t border-black text-[11pt] font-extrabold" : ""}`}>
      <span>{label}</span>
      <span className="whitespace-nowrap">{value}</span>
    </div>
  );
}

export function A4Invoice({ bill, duplicate = false }: { bill: BillDetail; duplicate?: boolean }) {
  const { timezone } = useSession().me.shop;
  const { seller, customer } = bill;
  const cur = seller.currency;
  const gst = bill.kind === "gst";
  const taxed = bill.kind !== "normal";
  const discounted = /[1-9]/.test(bill.discount);
  // A bill of supply names the HSN too, where it was stored.
  const coded = gst || (taxed && bill.lines.some((line) => line.hsn));
  const paid = paidRows(bill);
  // Tables hold many columns, so their figures carry no currency sign; the caption says which it is.
  const n = (amount: string) => money(amount, "");
  const totals = totalRows(bill);
  const balance = balanceText(bill);
  const cancelled = cancelledRows(bill, timezone);
  const taxes = gst ? taxNames(bill) : [];
  // Without a discount the value of a line is already in the taxable or the total column.
  const showAmount = !gst || discounted;
  const amountIn = showAmount ? "amount" : bill.pricesIncludeGst ? "total" : "taxable";

  const heads: [string, boolean][] = [
    ["#", true],
    ["Item", false],
    ...(coded ? ([["HSN", false]] as [string, boolean][]) : []),
    ["Qty", true],
    ["Price", true],
    ...(showAmount ? ([["Amount", true]] as [string, boolean][]) : []),
    ...(discounted ? ([["Discount", true]] as [string, boolean][]) : []),
    ...(gst ? ([["Taxable", true], ["GST", true], ...taxes.map((t) => [t.toUpperCase(), true]), ["Total", true]] as [string, boolean][]) : []),
  ];

  const lineRow = (line: BillDetail["lines"][number], i: number) => {
    const cell = (key: "amount" | "taxable" | "total") => (
      <td data-amount={amountIn === key ? "" : undefined} className={NUM}>
        {n(line[key])}
      </td>
    );
    return (
      <tr key={i} className="break-inside-avoid">
        <td className={NUM}>{i + 1}</td>
        <td className={`${CELL} w-full [overflow-wrap:anywhere]`}>
          {line.name}
          {returnedText(line) && <div className="font-bold">{returnedText(line)}</div>}
        </td>
        {coded && <td className={CELL}>{line.hsn}</td>}
        {/* A short unit stays beside its quantity; a long one may drop below it. */}
        <td className={line.unitName.length <= 8 ? NUM : `${CELL} text-right`}>{`${line.qty} ${line.unitName}`}</td>
        <td className={NUM}>{n(line.price)}</td>
        {showAmount && cell("amount")}
        {discounted && (
          <td className={NUM}>
            {/* Both as stored: the item's own and its share of the bill's. */}
            {/[1-9]/.test(line.lineDiscount) && <div>{n(line.lineDiscount)}</div>}
            {/[1-9]/.test(line.billDiscount) && <div>{`bill ${n(line.billDiscount)}`}</div>}
          </td>
        )}
        {gst && (
          <>
            {cell("taxable")}
            <td className={NUM}>{percent(line.gstRate)}</td>
            {taxes.map((t) => (
              <td key={t} className={NUM}>
                {n(line[t])}
              </td>
            ))}
            {cell("total")}
          </>
        )}
      </tr>
    );
  };

  const words = (taxed || cur === "₹") && (
    <div>
      <div className="font-bold">Amount in words</div>
      <div>{amountInWords(parseMoney(bill.total))}</div>
    </div>
  );

  // The end of the invoice. It goes in one tbody with the last line, so a page never starts with totals alone.
  const end: ReactNode = (
    <tr className="break-inside-avoid">
      <td colSpan={heads.length} className="border border-black p-2">
        <div className="flex items-start justify-between gap-6">
          <div className="min-w-0 flex-1 space-y-2 [overflow-wrap:anywhere]">
            {words}
            {paid.length > 0 && (
              <div data-block="paid" className="max-w-[70mm]">
                <div className="font-bold">Payment</div>
                {paid.flatMap((row) => [
                  <Row key={row.label} name={row.label} label={row.label} value={row.value} />,
                  ...row.notes.map((note) => <Row key={note.label} label={note.label} value={note.value} />),
                ])}
              </div>
            )}
            {balance && <div className="font-extrabold">{balance}</div>}
            {billPointsRows(bill).map((text) => (
              <div key={text}>{text}</div>
            ))}
            {returnRows(bill).map((text) => (
              <div key={text} className="font-bold">
                {text}
              </div>
            ))}
          </div>
          <div data-block="totals" className="min-w-[60mm] shrink-0">
            {totals.map((row, i) => (
              <Row key={row.label} name={row.label} label={row.label} value={row.value} strong={i === totals.length - 1} />
            ))}
          </div>
        </div>
        {gst && (
          <div data-block="hsn" className="mt-2">
            <div className="font-bold">{bill.pricesIncludeGst ? "GST included in the prices, by HSN" : "GST summary by HSN"}</div>
            <table className="border-collapse">
              <thead>
                <tr>
                  {["HSN", "GST", "Taxable", ...taxes.map((t) => t.toUpperCase())].map((head) => (
                    <th key={head} className={`${CELL} text-right`}>
                      {head}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {hsnRows(bill).map((row) => (
                  <tr key={`${row.hsn}|${row.rate}`} className="break-inside-avoid">
                    <td className={NUM}>{row.hsn}</td>
                    <td className={NUM}>{row.rate}</td>
                    <td className={NUM}>{n(row.taxable)}</td>
                    {taxes.map((t) => (
                      <td key={t} className={NUM}>
                        {n(row[t])}
                      </td>
                    ))}
                  </tr>
                ))}
                <tr className="break-inside-avoid font-bold">
                  <td colSpan={2} className={NUM}>
                    Total
                  </td>
                  <td className={NUM}>{n(bill.taxable)}</td>
                  {taxes.map((t) => (
                    <td key={t} className={NUM}>
                      {n(bill[t])}
                    </td>
                  ))}
                </tr>
              </tbody>
            </table>
          </div>
        )}
        {bill.footer && <div className="mt-2 whitespace-pre-wrap [overflow-wrap:anywhere]">{bill.footer}</div>}
        {taxed && (
          <div className="ml-auto mt-10 w-[60mm] border-t border-black pt-1 text-center [overflow-wrap:anywhere]">
            {`For ${seller.name}`}
            <div>Authorised signatory</div>
          </div>
        )}
      </td>
    </tr>
  );

  return (
    <div className="invoice mx-auto w-[190mm] bg-white text-[8pt] leading-snug tabular-nums text-black">
      {cancelled.length > 0 && (
        <div className="mb-2 border-2 border-black p-1 text-center text-[12pt] font-extrabold">
          {cancelled.map((text) => (
            <div key={text}>{text}</div>
          ))}
        </div>
      )}
      <div className="flex items-start justify-between gap-6 [overflow-wrap:anywhere]">
        <div className="min-w-0 flex-1">
          <div className="text-[14pt] font-extrabold">{seller.name}</div>
          {bill.tagline && <div>{bill.tagline}</div>}
          {seller.branchName !== seller.name && <div>{seller.branchName}</div>}
          {seller.address && <div>{seller.address}</div>}
          {seller.phone && <div>Phone: {seller.phone}</div>}
          {taxed && seller.gstin && <div>GSTIN: {seller.gstin}</div>}
          {taxed && seller.stateCode && <div>{`State: ${stateText(seller.stateCode)}`}</div>}
        </div>
        <div className="max-w-[80mm] text-right">
          <div className="text-[14pt] font-extrabold uppercase">{billTitle(bill.kind)}</div>
          {bill.kind === "supply" && <div className="font-bold">{COMPOSITION}</div>}
          {duplicate && <div className="font-extrabold">Duplicate</div>}
          <div>{`No. ${bill.number}`}</div>
          <div>{`${dayText(bill.date)}, ${timeText(bill.at, timezone)}`}</div>
          {gst && bill.placeOfSupply && <div>{`Place of supply: ${stateText(bill.placeOfSupply)}`}</div>}
          <div>{`Served by: ${bill.staffName}`}</div>
          <div className="mt-1">
            <BillBarcode number={bill.number} module={0.33} />
          </div>
        </div>
      </div>
      {customer && (
        <div className="mt-2 border border-black p-1 [overflow-wrap:anywhere]">
          <div className="font-bold">Billed to</div>
          {customer.name && <div>{customer.name}</div>}
          {customer.phone && <div>Phone: {customer.phone}</div>}
          {customer.address && <div>{customer.address}</div>}
          {taxed && customer.gstin && <div>GSTIN: {customer.gstin}</div>}
        </div>
      )}
      <table className="mt-2 w-full border-collapse">
        <thead className="break-inside-avoid">
          <tr>
            <th colSpan={heads.length} className={`${CELL} text-left`}>
              {[`${billTitle(bill.kind)} ${bill.number}`, dayText(bill.date), `Amounts in ${cur}`, cancelled.length > 0 && "CANCELLED", duplicate && "Duplicate"]
                .filter(Boolean)
                .join(" · ")}
            </th>
          </tr>
          <tr>
            {heads.map(([head, right]) => (
              <th key={head} className={`${CELL} ${right ? "text-right" : "text-left"}`}>
                {head}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{bill.lines.slice(0, -1).map(lineRow)}</tbody>
        <tbody className="break-inside-avoid">
          {bill.lines.slice(-1).map((line) => lineRow(line, bill.lines.length - 1))}
          {end}
        </tbody>
      </table>
    </div>
  );
}
