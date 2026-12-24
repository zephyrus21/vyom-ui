import { Minus, Plus } from "lucide-react";
import { FieldNotes, fieldAria, secondaryButton } from "@/components/feature/settings/Field.tsx";
import { readQty, sellableOf, stepQty, type Picked, type ReturnStateLine } from "@/lib/return-form.ts";
import { dayText } from "@/lib/receipt-text.ts";
import { parseQty } from "@/shared/decimal.ts";

const wrap = "[overflow-wrap:anywhere]";

// One row for each line of the bill: how many come back, and whether they can be sold again.
export function ReturnLines({
  lines,
  picked,
  onPick,
}: {
  lines: ReturnStateLine[];
  picked: Picked;
  onPick: (lineNo: number, pick: Picked[number]) => void;
}) {
  return (
    <ul className="divide-y divide-line-soft rounded-xl border border-line bg-panel px-3.5">
      {lines.map((line) => {
        const pick = picked[line.lineNo] ?? { qty: "" };
        const { qty, problem } = readQty(line, pick.qty);
        const id = `return-qty-${line.lineNo}`;
        const came = parseQty(line.back) > 0n;
        const step = (by: 1 | -1, label: string, Icon: typeof Plus) => (
          <button
            type="button"
            aria-label={`${label} ${line.name}`}
            onClick={() => onPick(line.lineNo, { ...pick, qty: stepQty(line, pick.qty, by) })}
            className={`${secondaryButton} !w-11 shrink-0 !px-0`}
          >
            <Icon size={18} aria-hidden />
          </button>
        );
        return (
          <li key={line.lineNo} className="space-y-2 py-3">
            <div className={`min-w-0 ${wrap}`}>
              <p className="text-[15px] font-bold text-ink">{line.name}</p>
              <p className="text-[13px] text-ink-muted">{`${line.inPieces ? "Loose, " : ""}sold ${line.sold} ${line.unitName}${came ? `, ${line.back} came back before` : ""}`}</p>
              {!line.returnable && <p className="text-[13px] font-semibold text-warn">{"Can't be returned"}</p>}
            </div>
            {parseQty(line.left) === 0n ? (
              <p className="text-[14px] font-semibold text-ink-muted">All of it came back before</p>
            ) : (
              <>
                <div className="flex items-center gap-2">
                  <span className="mr-auto text-[13px] font-bold text-ink-muted">Comes back</span>
                  {step(-1, "One less", Minus)}
                  <label htmlFor={id} className="sr-only">{`How many ${line.name} come back`}</label>
                  <input
                    id={id}
                    inputMode="decimal"
                    autoComplete="off"
                    value={pick.qty}
                    placeholder="0"
                    onChange={(event) => onPick(line.lineNo, { ...pick, qty: event.target.value })}
                    onFocus={(event) => event.currentTarget.select()}
                    className="num min-h-11 !w-20 rounded-xl border-[1.5px] border-line bg-panel px-2 text-center text-[16px] font-bold text-ink aria-invalid:border-danger"
                    {...fieldAria(id, { error: problem ?? undefined })}
                  />
                  {step(1, "One more", Plus)}
                </div>
                <div className={wrap}>
                  <FieldNotes id={id} error={problem ?? undefined} />
                </div>
              </>
            )}
            {qty > 0n && line.counted && line.problem !== null && (
              <p className={`rounded-lg bg-warn-bg px-2.5 py-2 text-[13px] font-semibold text-ink ${wrap}`}>{`Nothing goes back into stock: ${line.problem} Check its count and enter it by hand if needed.`}</p>
            )}
            {qty > 0n && line.counted && line.problem === null && (
              <fieldset className="min-w-0 border-0 p-0">
                <legend className="sr-only">{`What happens to ${line.name}`}</legend>
                {line.passedDate !== null && <p className="mb-1.5 text-[13px] font-semibold text-warn">{`The date of these goods, ${dayText(line.passedDate)}, has passed.`}</p>}
                <div className="flex flex-wrap gap-2">
                  {[true, false].map((sellable) => (
                    <label key={String(sellable)} className="flex min-h-11 flex-1 cursor-pointer items-center gap-2 rounded-xl border border-line bg-panel px-3 text-[14px] font-bold text-ink">
                      <input
                        type="radio"
                        name={`sellable-${line.lineNo}`}
                        checked={sellableOf(line, pick) === sellable}
                        onChange={() => onPick(line.lineNo, { ...pick, sellable })}
                        className="!h-5 !w-5 shrink-0 accent-primary"
                      />
                      {sellable ? "Back to stock" : "Can't be sold again"}
                    </label>
                  ))}
                </div>
              </fieldset>
            )}
          </li>
        );
      })}
    </ul>
  );
}
