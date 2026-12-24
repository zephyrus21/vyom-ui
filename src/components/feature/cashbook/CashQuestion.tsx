"use client";

// The one question about cash and the drawer's last count. Show it only when cash moves and the drawer was counted
// (`kind="late"`), or after the API answered CASH_QUESTION (`kind="undo"`).
import { useId } from "react";
import { labelClass } from "@/components/feature/settings/Field.tsx";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { countedAtText } from "@/lib/cashbook.ts";

type Props = { lastCountAt: string | null; legend?: string } & (
  | { kind: "late"; value: "now" | "before"; onChange: (value: "now" | "before") => void }
  | { kind: "undo"; value: "now" | "wrong" | null; onChange: (value: "now" | "wrong") => void }
);

export function CashQuestion(props: Props) {
  const { me } = useSession();
  const name = useId();
  const at = props.lastCountAt === null ? "" : ` (${countedAtText(props.lastCountAt, me.shop.timezone)})`;
  const options: [string, string][] =
    props.kind === "late"
      ? [["now", "Since the last count"], ["before", `Before it${at}`]]
      : [["now", "Yes"], ["wrong", "No, it was entered wrong"]];
  return (
    <fieldset className="min-w-0 space-y-2 border-0 p-0">
      <legend className={labelClass}>{props.legend ?? (props.kind === "late" ? "When did the cash move?" : "Was the cash handed over now?")}</legend>
      {options.map(([value, label]) => (
        <label key={value} htmlFor={`${name}-${value}`} className="flex min-h-11 cursor-pointer items-center gap-3 rounded-xl border border-line bg-panel px-3.5 py-2.5 text-[15px] font-bold text-ink">
          <input
            type="radio"
            id={`${name}-${value}`}
            name={name}
            className="!h-5 !w-5 shrink-0 accent-primary"
            checked={props.value === value}
            onChange={() => (props.onChange as (v: string) => void)(value)}
          />
          {label}
        </label>
      ))}
    </fieldset>
  );
}
