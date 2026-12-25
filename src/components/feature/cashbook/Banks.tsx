"use client";

// The shop's bank accounts: what the book has in each, and checking that against what the bank shows.
import { useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import type { z } from "zod";
import { primaryButton, secondaryButton } from "@/components/feature/settings/Field.tsx";
import { RetryNotice } from "@/components/feature/stock/RetryNotice.tsx";
import { TextBox } from "@/components/feature/stock/TextBox.tsx";
import { ActionDialog } from "@/components/feature/customers/PaymentForm.tsx";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { balanceText, useGet } from "@/lib/cashbook.ts";
import { dayOf, money } from "@/lib/receipt-text.ts";
import { toast } from "@/lib/ui-store.ts";
import { signedMoney, type banksResponse, type checkResponse } from "@/shared/cashbook-schemas.ts";

type Answer = z.infer<typeof banksResponse>;
type Account = Answer["accounts"][number];
type Checked = z.infer<typeof checkResponse>;
const wrap = "[overflow-wrap:anywhere]";

export function Banks({ closed, stamp, onChanged }: { closed: boolean; stamp: number; onChanged: () => void }) {
  const { data, error, reload } = useGet<Answer>("/cashbook/banks", stamp);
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
  const changed = () => {
    reload();
    onChanged();
  };
  const saved = (id: string) => {
    changed();
    setChecked(id);
    close();
  };
  const button = (label: string, onClick: () => void, primary = false) => (
    <button
      type="button"
      onClick={(event) => {
        event.currentTarget.focus();
        onClick();
      }}
      className={primary ? primaryButton : secondaryButton}
    >
      {label}
    </button>
  );

  return (
    <div className="min-w-0 max-w-[560px] space-y-3">
      {error !== null && <RetryNotice message={error} onRetry={reload} />}
      {data === null && error === null && (
        <p className="flex items-center gap-2 text-[14px] text-ink-muted">
          <Loader2 size={16} className="animate-spin" aria-hidden /> Loading…
        </p>
      )}
      {data?.accounts.map((a) => {
        const last = a.lastCheck;
        const off = last?.difference != null && /[1-9]/.test(last.difference);
        return (
          <section key={a.id} aria-label={a.name} className="min-w-0 space-y-2 rounded-[20px] border border-line bg-panel p-4 shadow-card">
            <h2 className={`text-lg font-extrabold text-ink ${wrap}`}>{a.name}</h2>
            {a.archived && <p className="text-[13px] text-ink-muted">Put away. It is shown until its balance is zero.</p>}
            <p className="num text-[15px] font-bold text-ink">
              In the book <span className="text-2xl font-extrabold">{balanceText(a.balance, currency)}</span>
            </p>
            {last === null ? (
              <p className="text-[14px] text-ink-muted">Not checked yet.</p>
            ) : (
              <div ref={a.id === checked ? result : undefined} tabIndex={-1} className={`space-y-1 rounded-xl border border-line px-3.5 py-2.5 text-[14px] text-ink focus:outline-none ${off && !last.recorded ? "bg-warn-bg" : "bg-surface"} ${wrap}`}>
                <p>{`Checked ${dayOf(last.at, timezone)} by ${last.by}: the bank showed ${balanceText(last.shown, currency)}.`}</p>
                {off ? (
                  <>
                    <p className="font-bold">{`The bank showed ${money(last.difference!.replace("-", ""), currency)} ${last.difference!.startsWith("-") ? "less" : "more"} than the book.`}</p>
                    {last.recorded ? <p>Recorded in the book.</p> : <p>Card or UPI money still on its way to the bank is a normal reason for a difference.</p>}
                  </>
                ) : (
                  <p>{last.difference === null ? "This set the starting balance." : "It matched the book."}</p>
                )}
              </div>
            )}
            {!closed && (
              <div className="flex flex-wrap gap-2">
                {button("Check against the bank", () => open("check", a), true)}
                {off && !last.recorded && button("Record the difference", () => open("record", a))}
              </div>
            )}
          </section>
        );
      })}

      {dialog?.kind === "check" && (
        <ActionDialog<Checked>
          title={`Check ${dialog.account.name}`}
          path={`/cashbook/banks/${dialog.account.id}/checks`}
          keyed
          submit="Save check"
          check="the Bank tab"
          dirty={typed !== ""}
          draft={() => {
            const shown = signedMoney.safeParse(typed);
            if (shown.success) return { shown: shown.data };
            setProblem(shown.error.issues[0]!.message);
            return null;
          }}
          onClose={close}
          onRefused={changed}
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
          check="the Bank tab"
          dirty={typed !== ""}
          draft={() => ({ note: typed.trim() })}
          onClose={close}
          onRefused={changed}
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
    </div>
  );
}
