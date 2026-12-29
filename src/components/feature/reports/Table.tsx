import type { ReportAnswer } from "@/shared/report-schemas.ts";
import { cellText, isFigure, shownText } from "./cells.ts";

// The first column stays while the others scroll under it.
const first = "sticky left-0 z-[1] bg-panel";
const cellClass = (figure: boolean) => `px-2 py-2.5 align-top first:pl-0 last:pr-0 ${figure ? "whitespace-nowrap text-right" : "text-left"}`;
// Names can be long and without a space: the words wrap in a column no wider than this.
const Words = ({ text }: { text: string }) => <div className="w-max max-w-36 [overflow-wrap:anywhere] sm:max-w-64">{text}</div>;

export function Table({ table, currency }: { table: ReportAnswer["tables"][number]; currency: string }) {
  const { columns, rows, total, note } = table;
  const shown = shownText(table);
  return (
    <div className="min-w-0 space-y-2">
      {rows.length === 0 ? (
        <p className="text-[15px] text-ink-muted">Nothing to show.</p>
      ) : (
        <>
          {shown && <p className="text-sm font-medium text-ink">{shown}</p>}
          <div role="region" aria-label={table.name} tabIndex={0} className="relative max-w-full overflow-x-auto">
            <table className="w-full border-collapse text-[15px]">
              <thead>
                <tr className="border-b border-line text-sm font-semibold text-ink">
                  {columns.map((c, i) => (
                    <th key={c.key} scope="col" className={`${cellClass(isFigure(c.kind))} align-bottom font-semibold ${i === 0 ? first : ""}`}>
                      {c.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-line-soft">
                {rows.map((row, r) => (
                  <tr key={r}>
                    {columns.map((c, i) => {
                      const text = cellText(row[i], c.kind, currency);
                      const content = c.kind === "text" ? <Words text={text} /> : text;
                      const figure = isFigure(c.kind);
                      const className = `${cellClass(figure)} ${figure || c.kind === "date" || c.kind === "time" ? "num whitespace-nowrap" : ""}`;
                      return i === 0 ? (
                        <th key={c.key} scope="row" className={`${className} ${first} font-medium`}>
                          {content}
                        </th>
                      ) : (
                        <td key={c.key} className={className}>
                          {content}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
              {total && (
                <tfoot>
                  <tr className="border-t-2 border-ink font-semibold">
                    {columns.map((c, i) => {
                      // "Total" is a word, whatever its column holds.
                      const text = i === 0 && total[i] === "Total" ? "Total" : cellText(total[i] ?? null, c.kind, currency);
                      return i === 0 ? (
                        <th key={c.key} scope="row" className={`${cellClass(isFigure(c.kind))} ${first}`}>
                          {text}
                        </th>
                      ) : (
                        <td key={c.key} className={`num ${cellClass(isFigure(c.kind))}`}>
                          {text}
                        </td>
                      );
                    })}
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        </>
      )}
      {note && <p className="max-w-[75ch] text-sm text-ink-muted">{note}</p>}
    </div>
  );
}
