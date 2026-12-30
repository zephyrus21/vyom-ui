"use client";

import { useEffect, useRef, useState } from "react";
import { Minus, Plus, Trash2 } from "lucide-react";
import { lineName, linePrice, lineUnit, priceProblem, qtyOf, qtyProblem, stepQty, type CartDiscount, type CartLine as Line, type Unit } from "@/lib/cart.ts";
import { moneyText } from "@/lib/money.ts";
import { formatMoney, formatQty, parseMoney } from "@/shared/decimal.ts";
import { ProductThumb } from "@/components/ui/ProductThumb.tsx";
import { useScanGuard } from "./ScanBox.tsx";
import { selectClass } from "@/components/feature/settings/Field.tsx";

const square = "flex h-11 w-11 shrink-0 items-center justify-center rounded-control text-ink";
const smallInput = "num min-h-11 min-w-0 px-2 py-2 aria-invalid:border-danger";
const problemClass = "mt-1 text-[13px] font-medium text-danger [overflow-wrap:anywhere]";

export function CartLine({
  line,
  amount,
  warning,
  units,
  currency,
  canDiscount,
  onChange,
  onRemove,
  onScan,
  onTrouble,
  tone,
  swapped = 0n,
}: {
  // How much of the line is a swap, in thousandths.
  swapped?: bigint;
  line: Line;
  // The colour of its category, behind its letters.
  tone: string;
  // What the line comes to, after its discount; null while it can't be worked out.
  amount: bigint | null;
  warning: string | null;
  units: Unit[];
  currency: string;
  canDiscount: boolean;
  onChange: (patch: Partial<Line>) => void;
  onRemove: () => void;
  onScan: (code: string) => void;
  // Says when this line's discount box can't be read, and says so again (null) when it can or the box goes.
  onTrouble: (problem: string | null) => void;
}) {
  const name = lineName(line);
  const id = `line-${line.key}`;
  const qty = qtyProblem(line, units);
  const price = linePrice(line);
  const qtyGuard = useScanGuard(line.qty, (v) => onChange({ qty: v }), onScan);
  const priceGuard = useScanGuard(line.typedPrice ?? "", (v) => onChange({ typedPrice: v }), onScan);
  const step = (by: 1 | -1) => onChange({ qty: stepQty(line.qty, by) });
  const atOne = stepQty(line.qty, -1) === line.qty;
  // What is seldom needed of a line is under it, once its name is pressed; at once where it must be filled in or says something.
  const [asked, setAsked] = useState(line.discount !== null);
  const always = line.discount !== null || line.row.asksPrice || line.row.packSize !== null;
  const more = asked || always;
  const allSwapped = swapped > 0n && swapped === qtyOf(line);

  return (
    // A new line slides in.
    <li data-line aria-label={name} className="py-[5px] transition-[opacity,translate] duration-200 starting:translate-y-2.5 starting:opacity-0 motion-reduce:transition-none">
      <div className="flex items-center gap-3 lg:gap-2">
        <span className="lg:hidden">
          <ProductThumb productId={line.row.id} name={line.row.name} photoVersion={line.row.photoVersion} size={52} tone={tone} />
        </span>
        <button type="button" aria-expanded={always ? undefined : more} title={always ? undefined : "Discount or remove"} onClick={() => setAsked(!asked)} className="min-h-11 min-w-0 flex-1 rounded-lg text-left">
          <span className="block leading-tight font-semibold text-ink [overflow-wrap:anywhere]">{name}</span>
          {!line.row.asksPrice && price !== null && !allSwapped && (
            <span className="num block text-sm text-ink-muted max-lg:hidden [overflow-wrap:anywhere]">{`${moneyText(formatMoney(price), currency)}${lineUnit(line) === "pcs" ? "" : ` / ${lineUnit(line)}`}`}</span>
          )}
          <span aria-hidden className="num block font-bold text-ink lg:hidden">
            {amount === null ? "—" : moneyText(formatMoney(amount), currency)}
          </span>
          {swapped > 0n && <span className="block text-[13px] font-medium text-ink-muted">{allSwapped ? "Swapped, at what was paid" : `${formatQty(swapped)} of these swapped, at what was paid`}</span>}
        </button>
        <div className="flex shrink-0 items-center rounded-chip bg-ink/5 max-lg:rounded-control max-lg:bg-tint">
          <button type="button" aria-label={atOne ? `One less ${name}, which removes it` : `One less ${name}`} onClick={() => (atOne ? onRemove() : step(-1))} className={square}>
            <Minus size={17} aria-hidden />
          </button>
          <label htmlFor={`${id}-qty`} className="sr-only">
            {`Quantity of ${name}`}
          </label>
          <input
            id={`${id}-qty`}
            inputMode="decimal"
            autoComplete="off"
            value={line.qty}
            onChange={(event) => onChange({ qty: event.target.value })}
            {...qtyGuard}
            aria-invalid={qty !== null}
            className="num min-h-11 bg-transparent! px-0! py-1! text-center font-bold aria-invalid:border-danger"
            // The whole quantity is read: the box grows with it.
            style={{ width: `max(26px, ${line.qty.length + 1.5}ch)` }}
          />
          <button type="button" aria-label={`One more ${name}`} onClick={() => step(1)} className={`${square} max-lg:h-12 max-lg:bg-primary max-lg:text-on-primary`}>
            <Plus size={17} aria-hidden />
          </button>
        </div>
        <p className="num max-w-[40%] min-w-[52px] text-right font-bold text-ink max-lg:sr-only [overflow-wrap:anywhere]">{amount === null ? "—" : moneyText(formatMoney(amount), currency)}</p>
      </div>

      <div className={`${more ? "flex" : "hidden"} flex-wrap items-center gap-x-3`}>
        {line.row.asksPrice && (
          <span className="flex items-center gap-1.5">
            <span aria-hidden className="text-[14px] font-medium text-ink-muted">
              × {currency}
            </span>
            <label htmlFor={`${id}-price`} className="sr-only">
              {`Price of ${name}`}
            </label>
            <input
              id={`${id}-price`}
              inputMode="decimal"
              autoComplete="off"
              placeholder="Price"
              value={line.typedPrice ?? ""}
              onChange={(event) => onChange({ typedPrice: event.target.value })}
              {...priceGuard}
              aria-invalid={priceProblem(line) !== null}
              className={smallInput}
              style={{ width: 104 }}
            />
          </span>
        )}
        {line.row.packSize !== null && (
          <fieldset className="flex min-w-0 flex-wrap gap-x-4">
            <legend className="sr-only">{`Count ${name} in`}</legend>
            {[false, true].map((pieces) => (
              <label key={String(pieces)} className="flex min-h-11 items-center gap-2 text-[14px] font-medium text-ink">
                <input type="radio" name={`${id}-count`} checked={line.inPieces === pieces} onChange={() => onChange({ inPieces: pieces })} className="h-5 w-5 shrink-0 accent-primary-ink" style={{ width: 20 }} />
                {pieces ? line.row.pieceUnitName : line.row.unitName}
              </label>
            ))}
          </fieldset>
        )}
        {canDiscount && !allSwapped && <DiscountField label={`Discount on ${name}`} currency={currency} value={line.discount} onChange={(discount) => onChange({ discount })} onScan={onScan} onTrouble={onTrouble} />}
        <button type="button" aria-label={`Remove ${name}`} onClick={onRemove} className={`${square} ml-auto text-ink-muted hover:bg-ink/5`}>
          <Trash2 size={18} aria-hidden />
        </button>
      </div>

      {qty !== null && (
        <p role="alert" className={problemClass}>
          {qty}
        </p>
      )}
      {warning !== null && <p className="rounded-lg bg-warn-bg px-2.5 py-1.5 text-[13px] font-medium text-warn [overflow-wrap:anywhere]">{warning}</p>}
    </li>
  );
}

const sameDiscount = (a: CartDiscount, b: CartDiscount) => a?.kind === b?.kind && a?.value === b?.value;
const asText = (d: CartDiscount) => (d === null ? "" : formatMoney(d.value).replace(/\.00$/, ""));
const read = (kind: "percent" | "amount", text: string): { discount: CartDiscount; error: string | null } => {
  if (text.trim() === "") return { discount: null, error: null };
  let value: bigint;
  try {
    value = parseMoney(text.trim());
  } catch {
    return { discount: null, error: "Enter a number such as 10 or 12.50." };
  }
  if (kind === "percent" && value > 10_000n) return { discount: null, error: "A discount can be up to 100 percent." };
  return { discount: value === 0n ? null : { kind, value }, error: null };
};

// A discount as a percentage or an amount. What can't be read is no discount, and says why.
export function DiscountField({
  label,
  text: offer = "Discount",
  currency,
  value,
  onChange,
  onScan,
  onTrouble,
}: {
  // What the button that opens it says.
  text?: string;
  label: string;
  currency: string;
  value: CartDiscount;
  onChange: (next: CartDiscount) => void;
  onScan: (code: string) => void;
  onTrouble: (problem: string | null) => void;
}) {
  const [open, setOpen] = useState(value !== null);
  const [kind, setKind] = useState<"percent" | "amount">(value?.kind ?? "percent");
  const [text, setText] = useState(() => asText(value));
  // While the box is being typed in, the text is left alone; it follows the stored discount again once the box is left.
  const [typing, setTyping] = useState(false);
  const error = read(kind, text).error;
  // The latest callback, for the box leaving the screen: its trouble goes with it.
  const reportTrouble = useRef(onTrouble);
  useEffect(() => {
    reportTrouble.current = onTrouble;
  });
  // Whatever the box shows, its reading is what is reported; a box that goes says so (null) when it leaves.
  useEffect(() => {
    reportTrouble.current(error);
    return () => reportTrouble.current(null);
  }, [error]);
  const change = (nextKind: "percent" | "amount", nextText: string) => {
    setKind(nextKind);
    setText(nextText);
    onChange(read(nextKind, nextText).discount);
  };
  if (!typing && !sameDiscount(read(kind, text).discount, value)) {
    setKind(value?.kind ?? kind);
    setText(asText(value));
  }
  const guard = useScanGuard(text, (v) => change(kind, v), onScan);
  const id = label.replace(/\W+/g, "-");

  if (!open && value === null) {
    return (
      <button type="button" aria-label={label.replace(/^Discount/, offer)} onClick={() => setOpen(true)} className="min-h-11 text-[15px] font-medium text-primary-ink">
        {offer}
      </button>
    );
  }
  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        <span aria-hidden className="text-[14px] font-medium text-ink-muted">
          Discount
        </span>
        <label htmlFor={id} className="sr-only">
          {label}
        </label>
        <input
          id={id}
          autoFocus={value === null}
          inputMode="decimal"
          autoComplete="off"
          value={text}
          onChange={(event) => change(kind, event.target.value)}
          {...guard}
          onFocus={(event) => {
            guard.onFocus(event);
            setTyping(true);
          }}
          onBlur={() => setTyping(false)}
          aria-invalid={error !== null} className={smallInput} style={{ width: 104 }} />
        <select aria-label={`${label}: percent or amount`} value={kind} onChange={(event) => change(event.target.value as "percent" | "amount", text)} className={`${selectClass} w-auto! min-h-11!`}>
          <option value="percent">%</option>
          <option value="amount">{currency}</option>
        </select>
      </div>
      {error !== null && (
        <p role="alert" className={problemClass}>
          {error}
        </p>
      )}
    </div>
  );
}
