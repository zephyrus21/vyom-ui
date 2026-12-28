// A report on A4 (feature/bills/print.ts puts a copy on the page): every table of it, with the rows the screen has.
import type { ReportAnswer } from "@/shared/report-schemas.ts";
import { cellText, datesText, isFigure, madeText, shownText } from "./cells.ts";

/** More columns than this need the paper sideways. */
export const UPRIGHT_COLUMNS = 7;

const cell = (figure: boolean) => `border-b border-neutral-300 px-1 py-0.5 align-top ${figure ? "whitespace-nowrap text-right tabular-nums" : "text-left [overflow-wrap:anywhere]"}`;

export function Paper({ answer, shop, gstin, currency }: { answer: ReportAnswer; shop: string; gstin?: string; currency: string }) {
  const wide = answer.tables.some((t) => t.columns.length > UPRIGHT_COLUMNS);
  return (
    <div className={`${wide ? "w-[277mm]" : "w-[190mm]"} text-[9pt] leading-snug`}>
      <p className="text-[14pt] font-bold [overflow-wrap:anywhere]">{shop}</p>
      <p className="text-[11pt] font-semibold">{answer.title}</p>
      <p>{datesText(answer)}</p>
      {gstin && <p>{`GSTIN ${gstin}`}</p>}
      <p className="[overflow-wrap:anywhere]">{answer.branches}</p>
      <p>{madeText(answer)}</p>
      {answer.summary.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-x-6 gap-y-1">
          {answer.summary.map((s) => (
            <p key={s.label}>
              {`${s.label}: `}
              <b>{cellText(s.value, s.kind, currency)}</b>
            </p>
          ))}
        </div>
      )}
      {answer.tables.map((table) => (
        <div key={table.name} className="mt-3">
          {answer.tables.length > 1 && <p className="break-after-avoid text-[10pt] font-bold">{table.name}</p>}
          {table.rows.length === 0 ? (
            <p>Nothing to show.</p>
          ) : (
            <table className={`w-full border-collapse ${table.columns.length > 10 ? "text-[7.5pt]" : ""}`}>
              <thead>
                <tr>
                  {table.columns.map((c) => (
                    <th key={c.key} className={`${cell(isFigure(c.kind))} !whitespace-normal border-black align-bottom font-semibold`}>
                      {c.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {table.rows.map((row, r) => (
                  <tr key={r} className="break-inside-avoid">
                    {table.columns.map((c, i) => (
                      <td key={c.key} className={cell(isFigure(c.kind))}>
                        {cellText(row[i], c.kind, currency)}
                      </td>
                    ))}
                  </tr>
                ))}
                {/* In the body, so that it is printed once, at the end. */}
                {table.total && (
                  <tr className="break-inside-avoid font-bold">
                    {table.columns.map((c, i) => (
                      <td key={c.key} className={cell(isFigure(c.kind))}>
                        {i === 0 && table.total![i] === "Total" ? "Total" : cellText(table.total![i] ?? null, c.kind, currency)}
                      </td>
                    ))}
                  </tr>
                )}
              </tbody>
            </table>
          )}
          {shownText(table) && <p>{shownText(table)}</p>}
          {table.note && <p>{table.note}</p>}
        </div>
      ))}
    </div>
  );
}
