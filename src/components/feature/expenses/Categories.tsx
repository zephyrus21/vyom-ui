"use client";

import { useEffect, useState } from "react";
import type { z } from "zod";
import { secondaryButton } from "@/components/feature/settings/Field.tsx";
import { RetryNotice } from "@/components/feature/stock/RetryNotice.tsx";
import { TextBox } from "@/components/feature/stock/TextBox.tsx";
import { Modal } from "@/components/ui/Modal.tsx";
import { api, messageOf } from "@/lib/api.ts";
import type { expenseCategoriesResponse } from "@/shared/expense-schemas.ts";

type Category = z.infer<typeof expenseCategoriesResponse>["items"][number];

// The shop's own list: add, rename, put away and bring back. None is ever deleted.
export function Categories({ canAdd, onClose }: { canAdd: boolean; onClose: () => void }) {
  const [items, setItems] = useState<Category[] | null>(null);
  const [names, setNames] = useState<Record<string, string>>({});
  const [added, setAdded] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ id: string; message: string } | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let newest = true;
    api<z.infer<typeof expenseCategoriesResponse>>("GET", "/expense-categories").then(
      (read) => newest && (setItems(read.items), setLoadError(null)),
      (failed: unknown) => newest && setLoadError(messageOf(failed)),
    );
    return () => {
      newest = false;
    };
  }, [attempt]);

  // Every request here can be repeated or read back, so the list is read again whatever the answer.
  const send = async (id: string, method: "POST" | "PATCH", path: string, body: object, ok?: () => void) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await api(method, path, body);
      ok?.();
    } catch (failed) {
      setError({ id, message: messageOf(failed) });
    }
    setAttempt((n) => n + 1);
    setBusy(false);
  };
  const forget = (id: string) =>
    setNames((all) => {
      const next = { ...all };
      delete next[id];
      return next;
    });
  const errorOf = (id: string) => (error?.id === id ? error.message : undefined);

  return (
    <Modal title="Expense categories" onClose={onClose}>
      <div className="space-y-4">
        {loadError !== null && <RetryNotice message={loadError} onRetry={() => setAttempt((n) => n + 1)} />}
        {canAdd && (
          <form
            className="space-y-2"
            onSubmit={(event) => {
              event.preventDefault();
              const name = added.trim();
              if (name) void send("new", "POST", "/expense-categories", { name }, () => setAdded(""));
              else setError({ id: "new", message: "Enter a name." });
            }}
          >
            <TextBox id="category-new" label="New category" autoComplete="off" maxLength={40} value={added} frozen={false} onChange={setAdded} error={errorOf("new")} />
            <button type="submit" aria-disabled={busy} className={secondaryButton}>
              Add category
            </button>
          </form>
        )}
        <ul className="divide-y divide-line-soft">
          {items?.map((c) => {
            const name = names[c.id] ?? c.name;
            return (
              <li key={c.id} className="space-y-2 py-3">
                <TextBox
                  id={`category-${c.id}`}
                  label={c.archived ? `${c.name} (put away)` : c.name}
                  autoComplete="off"
                  maxLength={40}
                  value={name}
                  frozen={false}
                  onChange={(text) => setNames((all) => ({ ...all, [c.id]: text }))}
                  error={errorOf(c.id)}
                />
                <div className="flex flex-wrap gap-2">
                  {name.trim() !== c.name && name.trim() !== "" && (
                    <button type="button" aria-disabled={busy} className={secondaryButton} onClick={() => void send(c.id, "PATCH", `/expense-categories/${c.id}`, { name: name.trim() }, () => forget(c.id))}>
                      Save name
                    </button>
                  )}
                  <button type="button" aria-disabled={busy} className={secondaryButton} onClick={() => void send(c.id, "PATCH", `/expense-categories/${c.id}`, { archived: !c.archived })}>
                    {c.archived ? "Bring back" : "Put away"}
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      </div>
    </Modal>
  );
}
