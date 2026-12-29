"use client";

// The shop's bank accounts, by name. No balances: those are in the cash book, for those who may see them.
import { useState } from "react";
import { Loader2 } from "lucide-react";
import type { z } from "zod";
import { RetryNotice } from "@/components/feature/stock/RetryNotice.tsx";
import { TextBox } from "@/components/feature/stock/TextBox.tsx";
import { ActionDialog } from "@/components/feature/customers/PaymentForm.tsx";
import { useGet } from "@/lib/cashbook.ts";
import { toast } from "@/lib/ui-store.ts";
import { accountBody, type bankAccountsResponse } from "@/shared/cashbook-schemas.ts";
import { secondaryButton } from "./Field.tsx";
import { openSection } from "@/components/ui/Strip.tsx";

type Answer = z.infer<typeof bankAccountsResponse>;
type Account = Answer["accounts"][number];
type Dialog = { kind: "add" } | { kind: "rename" | "away" | "back"; account: Account };

export function BankAccountsCard() {
  const { data, error, reload } = useGet<Answer>("/bank-accounts");
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [name, setName] = useState("");
  const [problem, setProblem] = useState<string>();

  const open = (next: Dialog) => {
    setName(next.kind === "rename" ? next.account.name : "");
    setProblem(undefined);
    setDialog(next);
  };
  const close = () => {
    setDialog(null);
    reload();
  };
  const button = (label: string, next: Dialog) => (
    <button
      type="button"
      onClick={(event) => {
        event.currentTarget.focus();
        open(next);
      }}
      className={secondaryButton}
    >
      {label}
    </button>
  );
  const named = () => {
    const parsed = accountBody.safeParse({ name });
    if (parsed.success) return parsed.data;
    setProblem(parsed.error.issues[0]!.message);
    return null;
  };
  const saved = (message: string) => () => {
    toast(message, "success");
    close();
  };

  return (
    <section aria-labelledby="banks-title" className={openSection}>
      <h2 id="banks-title" className="text-lg font-semibold text-ink">
        Bank accounts
      </h2>
      <p className="mt-1 text-[13px] text-ink-muted">Each branch says which account its UPI and card money goes to.</p>
      <div className="mt-3 space-y-3">
        {error !== null && <RetryNotice message={error} onRetry={reload} />}
        {data === null && error === null && (
          <p className="flex items-center gap-2 text-[14px] text-ink-muted">
            <Loader2 size={16} className="animate-spin" aria-hidden /> Loading…
          </p>
        )}
        {data?.accounts && (
          <>
            <ul className="divide-y divide-line-soft">
              {data.accounts.map((a) => (
                <li key={a.id} className="space-y-2 py-2.5">
                  <p className="text-[15px] font-semibold text-ink [overflow-wrap:anywhere]">
                    {a.name}
                    {a.archived && <span className="ml-2 text-[13px] font-medium text-ink-muted">Put away</span>}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {button("Rename", { kind: "rename", account: a })}
                    {a.archived ? button("Bring back", { kind: "back", account: a }) : button("Put away", { kind: "away", account: a })}
                  </div>
                </li>
              ))}
            </ul>
            {button("Add account", { kind: "add" })}
          </>
        )}
      </div>

      {(dialog?.kind === "add" || dialog?.kind === "rename") && (
        <ActionDialog
          title={dialog.kind === "add" ? "Add account" : `Rename ${dialog.account.name}`}
          method={dialog.kind === "add" ? "POST" : "PATCH"}
          path={dialog.kind === "add" ? "/bank-accounts" : `/bank-accounts/${dialog.account.id}`}
          submit={dialog.kind === "add" ? "Add" : "Save"}
          check="the list of accounts"
          dirty={name !== (dialog.kind === "rename" ? dialog.account.name : "")}
          draft={named}
          onClose={close}
          onSaved={saved("Account saved")}
        >
          <TextBox
            id="account-name"
            label="Name"
            maxLength={40}
            autoComplete="off"
            value={name}
            frozen={false}
            onChange={(text) => {
              setName(text);
              setProblem(undefined);
            }}
            error={problem}
          />
        </ActionDialog>
      )}
      {(dialog?.kind === "away" || dialog?.kind === "back") && (
        <ActionDialog
          title={`${dialog.kind === "away" ? "Put away" : "Bring back"} ${dialog.account.name}?`}
          method="PATCH"
          path={`/bank-accounts/${dialog.account.id}`}
          submit={dialog.kind === "away" ? "Put it away" : "Bring it back"}
          check="the list of accounts"
          dirty={false}
          draft={() => ({ archived: dialog.kind === "away" })}
          onClose={close}
          onSaved={saved(dialog.kind === "away" ? "Account put away" : "Account brought back")}
        >
          <p className="text-[14px] text-ink-muted">
            {dialog.kind === "away" ? "It is no longer offered. Its lines stay. An account that a branch uses, or that has money in the book, can't be put away." : "It is offered again."}
          </p>
        </ActionDialog>
      )}
    </section>
  );
}
