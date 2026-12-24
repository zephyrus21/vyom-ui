"use client";

// The slip of a return: "Credit note" for a GST invoice or a bill of supply, "Return" for a normal bill. It is the
// customer's paper, so what only staff need (the reason, stock, the late GST note) is not on it.
import { useSession } from "@/components/system/SessionProvider.tsx";
import { CELL, NUM, Row as A4Row } from "@/components/feature/bills/A4Invoice.tsx";
import { Row, Rule, Slip } from "@/components/feature/bills/Receipt.tsx";
import {
  againstText,
  COMPOSITION,
  dayText,
  hsnRows,
  money,
  percent,
  returnAmount,
  returnBalance,
  returnPointsRows,
  returnPrice,
  returnTitle,
  returnTotals,
  taxNames,
  timeText,
  wentRows,
} from "@/lib/receipt-text.ts";
import { amountInWords } from "@/shared/bill-math.ts";
import { parseMoney } from "@/shared/decimal.ts";
import { stateText } from "@/shared/gst-states.ts";
import type { ReturnDetail } from "@/shared/return-schemas.ts";

export function ReturnSlip({ note, paper }: { note: ReturnDetail; paper: 80 | 58 | "a4" }) {
  return paper === "a4" ? <ReturnA4 note={note} /> : <ReturnRoll note={note} width={paper} />;
}

function ReturnRoll({ note, width }: { note: ReturnDetail; width: 80 | 58 }) {
  const { timezone } = useSession().me.shop;
  const { seller, customer } = note;
  const cur = seller.currency;
  const gst = note.kind === "gst";
  const taxed = note.kind !== "normal";
  const totals = returnTotals(note);
  const balance = returnBalance(note);
  return (
    <Slip width={width}>
      <div className="text-center">
        <div className="text-[15px] font-extrabold">{seller.name}</div>
        {note.tagline && <div>{note.tagline}</div>}
        {seller.branchName !== seller.name && <div>{seller.branchName}</div>}
        {seller.address && <div>{seller.address}</div>}
        {seller.phone && <div>Phone: {seller.phone}</div>}
        {taxed && seller.gstin && <div>GSTIN: {seller.gstin}</div>}
        <div className="mt-1 text-[13px] font-extrabold uppercase">{returnTitle(note.kind)}</div>
        {note.kind === "supply" && <div>{COMPOSITION}</div>}
      </div>
      <Rule />
      <Row label="No." value={note.number} />
      <Row label="Date" value={dayText(note.date)} />
      <Row label="Time" value={timeText(note.at, timezone)} />
      <div>{againstText(note)}</div>
      <div>Served by: {note.staffName}</div>
      {customer?.name && <div>Customer: {customer.name}</div>}
      {customer?.phone && <div>Phone: {customer.phone}</div>}
      {taxed && customer?.gstin && <div>Customer GSTIN: {customer.gstin}</div>}
      {taxed && customer?.address && <div>Address: {customer.address}</div>}
      {gst && note.placeOfSupply && <div>{`Place of supply: ${stateText(note.placeOfSupply)}`}</div>}
      <Rule />
      {note.lines.map((line) => (
        <div key={line.lineNo} className="mb-1">
          <div className="font-bold">{line.name}</div>
          {gst && <div>{`HSN ${line.hsn} · GST ${percent(line.gstRate)}`}</div>}
          {note.kind === "supply" && line.hsn && <div>{`HSN ${line.hsn}`}</div>}
          {/* Not "quantity × price": the figure is what was paid, after discounts. */}
          <Row label={[`${line.qty} ${line.unitName}`, returnPrice(note, line)].filter(Boolean).join(" · ")} value={<span data-amount>{money(returnAmount(note, line), cur)}</span>} />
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
            <div className="font-extrabold">{note.pricesIncludeGst ? "GST included in the prices" : "GST summary"}</div>
            {hsnRows(note).map((row) => (
              <div key={`${row.hsn}|${row.rate}`} className="mt-1">
                <div className="font-bold">{`HSN ${row.hsn} @ ${row.rate}`}</div>
                <Row label="Taxable" value={money(row.taxable, cur)} />
                {taxNames(note).map((t) => (
                  <Row key={t} label={t.toUpperCase()} value={money(row[t], cur)} />
                ))}
              </div>
            ))}
            <div className="mt-1 border-t border-black pt-1 font-bold">
              <Row label="Total taxable" value={money(note.taxable, cur)} />
              {taxNames(note).map((t) => (
                <Row key={t} label={`Total ${t.toUpperCase()}`} value={money(note[t], cur)} />
              ))}
            </div>
          </div>
        </>
      )}
      <Rule />
      <div data-block="went">
        {wentRows(note).map((row) => (
          <Row key={row.label} name={row.label} label={row.label} value={row.value} />
        ))}
      </div>
      {balance && <div className="mt-1 font-extrabold">{balance}</div>}
      {returnPointsRows(note).map((text) => (
        <div key={text} className="mt-1">
          {text}
        </div>
      ))}
      {note.footer && (
        <>
          <Rule />
          <div className="whitespace-pre-wrap text-center">{note.footer}</div>
        </>
      )}
    </Slip>
  );
}

function ReturnA4({ note }: { note: ReturnDetail }) {
  const { timezone } = useSession().me.shop;
  const { seller, customer } = note;
  const cur = seller.currency;
  const gst = note.kind === "gst";
  const taxed = note.kind !== "normal";
  const coded = gst || (taxed && note.lines.some((line) => line.hsn));
  const n = (amount: string) => money(amount, "");
  const taxes = gst ? taxNames(note) : [];
  const totals = returnTotals(note);
  const balance = returnBalance(note);
  const title = returnTitle(note.kind);
  // The column that adds up to the first row of the totals.
  const amountIn = note.pricesIncludeGst ? "total" : "taxable";

  const heads: [string, boolean][] = [
    ["#", true],
    ["Item", false],
    ...(coded ? ([["HSN", false]] as [string, boolean][]) : []),
    ["Qty", true],
    ["Price", true],
    ...(gst ? ([["Taxable", true], ["GST", true], ...taxes.map((t) => [t.toUpperCase(), true]), ["Total", true]] as [string, boolean][]) : ([["Value", true]] as [string, boolean][])),
  ];

  const lineRow = (line: ReturnDetail["lines"][number], i: number) => (
    <tr key={line.lineNo} className="break-inside-avoid">
      <td className={NUM}>{i + 1}</td>
      <td className={`${CELL} w-full [overflow-wrap:anywhere]`}>{line.name}</td>
      {coded && <td className={CELL}>{line.hsn}</td>}
      <td className={line.unitName.length <= 8 ? NUM : `${CELL} text-right`}>{`${line.qty} ${line.unitName}`}</td>
      <td className={NUM}>{returnPrice(note, line).startsWith("price") ? n(line.price) : returnPrice(note, line)}</td>
      {gst ? (
        <>
          <td data-amount={amountIn === "taxable" ? "" : undefined} className={NUM}>
            {n(line.taxable)}
          </td>
          <td className={NUM}>{percent(line.gstRate)}</td>
          {taxes.map((t) => (
            <td key={t} className={NUM}>
              {n(line[t])}
            </td>
          ))}
          <td data-amount={amountIn === "total" ? "" : undefined} className={NUM}>
            {n(line.total)}
          </td>
        </>
      ) : (
        <td data-amount="" className={NUM}>
          {n(line.total)}
        </td>
      )}
    </tr>
  );

  return (
    <div className="invoice mx-auto w-[190mm] bg-white text-[8pt] leading-snug tabular-nums text-black">
      <div className="flex items-start justify-between gap-6 [overflow-wrap:anywhere]">
        <div className="min-w-0 flex-1">
          <div className="text-[14pt] font-extrabold">{seller.name}</div>
          {note.tagline && <div>{note.tagline}</div>}
          {seller.branchName !== seller.name && <div>{seller.branchName}</div>}
          {seller.address && <div>{seller.address}</div>}
          {seller.phone && <div>Phone: {seller.phone}</div>}
          {taxed && seller.gstin && <div>GSTIN: {seller.gstin}</div>}
          {taxed && seller.stateCode && <div>{`State: ${stateText(seller.stateCode)}`}</div>}
        </div>
        <div className="max-w-[80mm] text-right">
          <div className="text-[14pt] font-extrabold uppercase">{title}</div>
          {note.kind === "supply" && <div className="font-bold">{COMPOSITION}</div>}
          <div>{`No. ${note.number}`}</div>
          <div>{`${dayText(note.date)}, ${timeText(note.at, timezone)}`}</div>
          <div>{againstText(note)}</div>
          {gst && note.placeOfSupply && <div>{`Place of supply: ${stateText(note.placeOfSupply)}`}</div>}
          <div>{`Served by: ${note.staffName}`}</div>
        </div>
      </div>
      {customer && (
        <div className="mt-2 border border-black p-1 [overflow-wrap:anywhere]">
          <div className="font-bold">Customer</div>
          {customer.name && <div>{customer.name}</div>}
          {customer.phone && <div>Phone: {customer.phone}</div>}
          {taxed && customer.address && <div>{customer.address}</div>}
          {taxed && customer.gstin && <div>GSTIN: {customer.gstin}</div>}
        </div>
      )}
      <table className="mt-2 w-full border-collapse">
        <thead className="break-inside-avoid">
          <tr>
            <th colSpan={heads.length} className={`${CELL} text-left`}>
              {`${title} ${note.number} · ${dayText(note.date)} · Amounts in ${cur}`}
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
        <tbody>{note.lines.slice(0, -1).map(lineRow)}</tbody>
        {/* The end goes with the last line, so a page never starts with totals alone. */}
        <tbody className="break-inside-avoid">
          {note.lines.slice(-1).map((line) => lineRow(line, note.lines.length - 1))}
          <tr className="break-inside-avoid">
            <td colSpan={heads.length} className="border border-black p-2">
              <div className="flex items-start justify-between gap-6">
                <div className="min-w-0 flex-1 space-y-2 [overflow-wrap:anywhere]">
                  {(taxed || cur === "₹") && (
                    <div>
                      <div className="font-bold">Amount in words</div>
                      <div>{amountInWords(parseMoney(note.value))}</div>
                    </div>
                  )}
                  <div data-block="went" className="max-w-[100mm]">
                    {wentRows(note).map((row) => (
                      <A4Row key={row.label} name={row.label} label={row.label} value={row.value} />
                    ))}
                  </div>
                  {balance && <div className="font-extrabold">{balance}</div>}
                  {returnPointsRows(note).map((text) => (
                    <div key={text}>{text}</div>
                  ))}
                </div>
                <div data-block="totals" className="min-w-[60mm] shrink-0">
                  {totals.map((row, i) => (
                    <A4Row key={row.label} name={row.label} label={row.label} value={row.value} strong={i === totals.length - 1} />
                  ))}
                </div>
              </div>
              {gst && (
                <div data-block="hsn" className="mt-2">
                  <div className="font-bold">{note.pricesIncludeGst ? "GST included in the prices, by HSN" : "GST summary by HSN"}</div>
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
                      {hsnRows(note).map((row) => (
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
                        <td className={NUM}>{n(note.taxable)}</td>
                        {taxes.map((t) => (
                          <td key={t} className={NUM}>
                            {n(note[t])}
                          </td>
                        ))}
                      </tr>
                    </tbody>
                  </table>
                </div>
              )}
              {note.footer && <div className="mt-2 whitespace-pre-wrap [overflow-wrap:anywhere]">{note.footer}</div>}
              {taxed && (
                <div className="ml-auto mt-10 w-[60mm] border-t border-black pt-1 text-center [overflow-wrap:anywhere]">
                  {`For ${seller.name}`}
                  <div>Authorised signatory</div>
                </div>
              )}
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}
