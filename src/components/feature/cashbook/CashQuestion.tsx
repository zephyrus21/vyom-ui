"use client";

// The one question about cash and the drawer's last count. Show it only when cash moves and the drawer was counted
// (`kind="late"`), or after the API answered CASH_QUESTION (`kind="undo"`).
import { useId, useState } from "react";
import { partTitle } from "@/components/feature/settings/Field.tsx";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { ApiError } from "@/lib/api.ts";
import { useBranch } from "@/lib/branch-store.ts";
import { countedAtText } from "@/lib/cashbook.ts";

type Props = { lastCountAt: string | null; legend?: string } & (
  | { kind: "late"; value: "now" | "before" | null; onChange: (value: "now" | "before") => void }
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
      <legend className={`mb-2 ${partTitle}`}>{props.legend ?? (props.kind === "late" ? "When did the cash move?" : "Was the cash handed over now?")}</legend>
      {options.map(([value, label]) => (
        <label key={value} htmlFor={`${name}-${value}`} className="flex min-h-11 cursor-pointer items-center gap-3 rounded-xl border border-line bg-panel px-3.5 py-2.5 text-[15px] font-medium text-ink">
          <input
            type="radio"
            id={`${name}-${value}`}
            name={name}
            className="!h-5 !w-5 shrink-0 accent-primary-ink"
            checked={props.value === value}
            onChange={() => (props.onChange as (v: string) => void)(value)}
          />
          {label}
        </label>
      ))}
    </fieldset>
  );
}

/**
 * "Was the cash handed over now?", asked once the server has answered CASH_QUESTION: something is put right after a
 * count covered its cash. `missing()` says so and marks it when it was asked and not answered. The drawer asked about is
 * named when it is not this branch's; `toward` is which way the cash goes there.
 */
export function useCashBack(legend = "Was the cash handed over now?", toward: "from" | "to" | "at" = "from") {
  const active = useBranch((state) => state.activeBranchId);
  const [asked, setAsked] = useState<{ lastCountAt: string | null; other: string | null } | null>(null);
  const [answer, setAnswer] = useState<"now" | "wrong" | null>(null);
  const [unanswered, setUnanswered] = useState(false);
  return {
    answered: answer !== null,
    body: asked !== null && answer !== null ? { cashBack: answer } : {},
    /** True when this failure was that question. */
    refused(failure: unknown): boolean {
      if (!(failure instanceof ApiError && failure.code === "CASH_QUESTION")) return false;
      const d = failure.details as { lastCountAt?: string | null; branchId?: string; branchName?: string } | undefined;
      setAsked({ lastCountAt: d?.lastCountAt ?? null, other: d?.branchName && d.branchId !== active ? d.branchName : null });
      return true;
    },
    missing(): boolean {
      if (asked === null || answer !== null) return false;
      setUnanswered(true);
      return true;
    },
    question: asked !== null && (
      <div className="space-y-1.5">
        <CashQuestion
          kind="undo"
          legend={asked.other === null ? legend : `${legend.slice(0, -1)}, ${toward} the drawer of ${asked.other}?`}
          lastCountAt={asked.lastCountAt}
          value={answer}
          onChange={(value) => {
            setAnswer(value);
            setUnanswered(false);
          }}
        />
        {unanswered && (
          <p role="alert" className="text-[13px] font-semibold text-ink">
            Answer the question about the cash.
          </p>
        )}
      </div>
    ),
  };
}
