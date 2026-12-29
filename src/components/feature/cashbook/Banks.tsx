"use client";

// Today's bank: what the book has in each of the shop's accounts, and checking that against what the bank shows.
import { useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import type { z } from "zod";
import { secondaryButton } from "@/components/feature/settings/Field.tsx";
import { RetryNotice } from "@/components/feature/stock/RetryNotice.tsx";
import { TextBox } from "@/components/feature/stock/TextBox.tsx";
import { ActionDialog } from "@/components/feature/customers/PaymentForm.tsx";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { balanceText, signedMoneyText, useGet } from "@/lib/cashbook.ts";
import { dayOf, money } from "@/lib/receipt-text.ts";
import { toast } from "@/lib/ui-store.ts";
import { signedMoney, type banksResponse, type checkResponse } from "@/shared/cashbook-schemas.ts";
import { Figure } from "./Figure.tsx";

type Answer = z.infer<typeof banksResponse>;
type Account = Answer["accounts"][number];
type Checked = z.infer<typeof checkResponse>;
const wrap = "[overflow-wrap:anywhere]";

// The page asks for the accounts, for its tile too; `onChanged` has it ask again.
export function Banks({ closed, banks, onChanged }: { closed: boolean; banks: ReturnType<typeof useGet<Answer>>; onChanged: () => void }) {
  const { data, error, reload } = banks;
  const { me } = useSession();
  const { currency, timezone } = me.shop;
  const [dialog, setDialog] = useState<{ kind: "check" | "record"; account: Account } | null>(null);
  // The account just checked: its result takes the focus.
  const [checked, setChecked] = useState<string | null>(null);
  const [typed, setTyped] = useState("");
  const [problem, setProblem] = useState<string>();
  const result = useRef<HTMLDivElement>(null);
  const account = data?.accounts.find((a) => a.id === checked);

  useEffect(() => {
    if (checked !== null && dialog === null) result.current?.focus();
  }, [checked, dialog, account?.lastCheck?.id, account?.lastCheck?.recorded]);

  const open = (kind: "check" | "record", of: Account) => {
    setTyped("");
    setProblem(undefined);
    setDialog({ kind, account: of });
  };
  const close = () => setDialog(null);
  const saved = (id: string) => {
    onChanged();
    setChecked(id);
    close();
  };
  const button = (label: string, onClick: () => void) => (
    <button
      type="button"
      onClick={(event) => {
        event.currentTarget.focus();
        onClick();
      }}
      className={secondaryButton}
    >
      {label}
    </button>
  );

  return (
    <section aria-label="Bank" className="min-w-0 space-y-3 py-4 lg:px-6 lg:first:pl-0 lg:last:pr-0">
      <h3 className="text-base font-semibold text-ink">Bank</h3>
      {error !== null && <RetryNotice message={error} onRetry={reload} />}
      {data === null && error === null && (
        <p className="flex items-center gap-2 text-[14px] text-ink-muted">
          <Loader2 size={16} className="animate-spin" aria-hidden /> Loading…
        </p>
      )}
      {/* Several accounts lie side by side where there is room, so that Cash beside them is not left with a gap. */}
      <div className={`divide-y divide-line-soft ${(data?.accounts.length ?? 0) > 1 ? "lg:grid lg:grid-cols-2 lg:gap-x-8 lg:gap-y-6 lg:divide-y-0" : ""}`}>
        {data?.accounts.map((a) => {
          const last = a.lastCheck;
          const off = last?.difference != null && /[1-9]/.test(last.difference);
          return (
            <section key={a.id} aria-label={a.name} className="min-w-0 space-y-3 py-3 first:pt-0 last:pb-0 lg:py-0">
              <div>
                <h4 className={`text-[15px] font-semibold text-ink ${wrap}`}>{a.name}</h4>
                {a.archived && <p className="text-[13px] text-ink-muted">Put away. It is shown until its balance is zero.</p>}
              </div>
              <div ref={a.id === checked ? result : undefined} tabIndex={-1} className={`rounded-xl focus:outline-none focus-visible:outline-2 ${wrap}`}>
                <dl>
                  <Figure label="Per the book" value={balanceText(a.balance, currency)} strong />
                  <Figure label="Last checked" value={last === null ? "Not checked yet" : `${balanceText(last.shown, currency)} · ${dayOf(last.at, timezone).replace(/ \d{4}$/, "")}`} />
                  {last?.difference != null && <Figure label="Difference then" value={off ? signedMoneyText(last.difference, currency) : balanceText(last.difference, currency)} tone={off ? (last.difference.startsWith("-") ? "text-danger" : "text-success") : undefined} />}
                </dl>
                {last !== null && (
                  <div className={`mt-1 space-y-1 rounded-xl px-3 py-2 text-[13px] text-ink ${off && !last.recorded ? "bg-warn-bg" : "bg-surface"}`}>
                    <p>{`Checked ${dayOf(last.at, timezone)} by ${last.by}.`}</p>
                    {off ? (
                      <>
                        <p className="font-semibold">{`The bank showed ${money(last.difference!.replace("-", ""), currency)} ${last.difference!.startsWith("-") ? "less" : "more"} than the book.`}</p>
                        {last.recorded ? <p>Recorded in the book.</p> : <p>Card or UPI money still on its way to the bank is a normal reason for a difference.</p>}
                      </>
                    ) : (
                      <p>{last.difference === null ? "This set the starting balance." : "It matched the book."}</p>
                    )}
                  </div>
                )}
              </div>
              {!closed && (
                <div className="flex flex-wrap gap-2">
                  {button("Check against the bank", () => open("check", a))}
                  {off && !last.recorded && button("Record the difference", () => open("record", a))}
                </div>
              )}
            </section>
          );
        })}
      </div>

      {dialog?.kind === "check" && (
        <ActionDialog<Checked>
          title={`Check ${dialog.account.name}`}
          path={`/cashbook/banks/${dialog.account.id}/checks`}
          keyed
          submit="Save check"
          check="the Bank column"
          dirty={typed !== ""}
          draft={() => {
            const shown = signedMoney.safeParse(typed);
            if (shown.success) return { shown: shown.data };
            setProblem(shown.error.issues[0]!.message);
            return null;
          }}
          onClose={close}
          onRefused={onChanged}
          onSaved={(answer) => {
            if (!answer?.check) throw new Error("no check");
            saved(dialog.account.id);
          }}
        >
          {dialog.account.lastCheck === null && <p className="text-[14px] text-ink-muted">The first check sets the starting balance in the book to what the bank shows.</p>}
          <TextBox
            id="bank-shown"
            label="Balance the bank shows"
            // Not "decimal": an iPhone's keypad has no minus sign, and an overdraft needs one.
            inputMode="text"
            autoComplete="off"
            value={typed}
            frozen={false}
            onChange={(text) => {
              setTyped(text);
              setProblem(undefined);
            }}
            error={problem}
          />
        </ActionDialog>
      )}
      {dialog?.kind === "record" && (
        <ActionDialog<Checked>
          title="Record the difference"
          path={`/cashbook/checks/${dialog.account.lastCheck!.id}/difference`}
          keyed
          submit="Record it"
          check="the Bank column"
          dirty={typed !== ""}
          draft={() => ({ note: typed.trim() })}
          onClose={close}
          onRefused={onChanged}
          onSaved={(answer) => {
            if (!answer?.check) throw new Error("no check");
            toast("Difference recorded", "success");
            saved(dialog.account.id);
          }}
        >
          <p className="text-[14px] text-ink-muted">This adds a line to the book, so that it agrees with what the bank showed at that check.</p>
          <TextBox id="bank-note" label="Note (optional)" maxLength={200} autoComplete="off" value={typed} frozen={false} onChange={setTyped} />
        </ActionDialog>
      )}
    </section>
  );
}
