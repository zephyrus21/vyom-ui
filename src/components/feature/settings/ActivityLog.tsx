"use client";

import { allBranches } from "@/components/feature/dashboard/words";
import { useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import type { z } from "zod";
import { RetryNotice } from "@/components/feature/stock/RetryNotice.tsx";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { Filters } from "@/components/ui/Filters.tsx";
import { api, messageOf } from "@/lib/api.ts";
import { dayText, timeText } from "@/lib/receipt-text.ts";
import type { ActivityKind, activityResponse } from "@/shared/activity-schemas.ts";
import { hasPermission, type PermissionKey } from "@/shared/permissions.ts";
import { todayIn } from "@/shared/stock-rules.ts";
import { labelClass, secondaryButton, selectClass } from "./Field.tsx";

type Answer = z.infer<typeof activityResponse>;
type Entry = Answer["items"][number];

const KINDS: Record<ActivityKind, string> = {
  stock: "Stock and products",
  consumables: "Consumables",
  assets: "Assets",
  bills: "Bills",
  customers: "Customers",
  money: "Money",
  purchases: "Purchases",
  staff: "Staff and pay",
  settings: "Settings",
};
// The API leaves their entries out without the view right, so the kind is not offered either.
const KIND_NEEDS: Partial<Record<ActivityKind, PermissionKey>> = { consumables: "consumables.view", assets: "assets.view" };
const NO_FILTERS = { person: "", branch: "", kind: "", from: "", to: "" };
type Chosen = typeof NO_FILTERS;

// Who changed what, newest first. Only the answer to the filters on screen is kept.
export function ActivityLog() {
  const { me } = useSession();
  const { timezone } = me.shop;
  const [filters, setFilters] = useState<Chosen>(NO_FILTERS);
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ key: string; filtered: boolean; items: Entry[]; next: string | null } | null>(null);
  const [failure, setFailure] = useState<{ key: string; message: string } | null>(null);
  const [people, setPeople] = useState<NonNullable<Answer["people"]>>([]);
  const [more, setMore] = useState<{ busy: boolean; error: string | null }>({ busy: false, error: null });
  const generation = useRef(0);
  const box = useRef<HTMLDivElement>(null);
  const focusRow = useRef<number | null>(null);

  const chosen = Object.values(filters).filter(Boolean).length;
  const query = new URLSearchParams(Object.entries(filters).filter(([, value]) => value)).toString();
  const key = `${attempt} ${query}`;
  const current = result?.key === key;
  const error = failure?.key === key ? failure.message : null;
  const busy = !current && error === null;

  useEffect(() => {
    const id = ++generation.current;
    const asked = key.slice(key.indexOf(" ") + 1);
    api<Answer>("GET", asked ? `/activity?${asked}` : "/activity").then(
      (answer) => {
        if (id !== generation.current) return;
        setResult({ key, filtered: asked !== "", items: answer.items, next: answer.next });
        setPeople(answer.people ?? []);
        setFailure(null);
        setMore({ busy: false, error: null });
      },
      (failed: unknown) => id === generation.current && setFailure({ key, message: messageOf(failed) }),
    );
  }, [key]);

  // When the last page removes Show more, the focus goes to the first new entry.
  useEffect(() => {
    if (focusRow.current === null) return;
    const row = box.current?.querySelectorAll("li")[focusRow.current];
    focusRow.current = null;
    if (document.activeElement === null || document.activeElement === document.body) row?.focus({ preventScroll: true });
  }, [result]);

  const showMore = () => {
    if (!current || more.busy || !result.next) return;
    const id = generation.current;
    setMore({ busy: true, error: null });
    api<Answer>("GET", `/activity?${new URLSearchParams([...new URLSearchParams(query), ["before", result.next]])}`).then(
      (page) => {
        if (id !== generation.current) return;
        if (!page.next) focusRow.current = result.items.length;
        setResult({ ...result, items: [...result.items, ...page.items], next: page.next });
        setMore({ busy: false, error: null });
      },
      (failed: unknown) => id === generation.current && setMore({ busy: false, error: messageOf(failed) }),
    );
  };

  const set = (patch: Partial<Chosen>) => setFilters((f) => ({ ...f, ...patch }));
  const select = (id: "person" | "branch", label: string, all: string, options: { id: string; name: string }[]) => (
    <div className="min-w-0">
      <label htmlFor={`activity-${id}`} className={labelClass}>
        {label}
      </label>
      <select id={`activity-${id}`} value={filters[id]} onChange={(event) => set({ [id]: event.target.value })} className={selectClass}>
        <option value="">{all}</option>
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.name}
          </option>
        ))}
      </select>
    </div>
  );
  const dateField = (id: "from" | "to", label: string) => (
    <div className="min-w-0">
      <label htmlFor={`activity-${id}`} className={labelClass}>
        {label}
      </label>
      <input id={`activity-${id}`} type="date" value={filters[id]} onChange={(event) => set({ [id]: event.target.value })} className="w-full min-w-0" />
    </div>
  );

  const today = todayIn(timezone);
  const yesterday = new Date(Date.parse(today) - 86_400_000).toISOString().slice(0, 10);
  const days: [day: string, entries: Entry[]][] = [];
  for (const entry of result?.items ?? []) {
    const day = todayIn(timezone, new Date(entry.at));
    if (days.at(-1)?.[0] === day) days.at(-1)![1].push(entry);
    else days.push([day, [entry]]);
  }

  return (
    <div className="min-w-0 space-y-3">
      <Filters
        id="activity"
        chosen={chosen}
        onClear={() => setFilters(NO_FILTERS)}
        search={
          <div className="max-w-[18rem]">
            <label htmlFor="activity-kind" className="sr-only">
              Kind
            </label>
            <select id="activity-kind" value={filters.kind} onChange={(event) => set({ kind: event.target.value })} className={`${selectClass} !rounded-full`}>
              <option value="">All kinds</option>
              {Object.entries(KINDS)
                .filter(([value]) => {
                  const need = KIND_NEEDS[value as ActivityKind];
                  return !need || hasPermission(me.user, need);
                })
                .map(([value, text]) => (
                <option key={value} value={value}>
                  {text}
                </option>
              ))}
            </select>
          </div>
        }
        more={
          <>
            {select("person", "Person", "Everyone", people)}
            {select("branch", "Branch", allBranches(me.user.role), me.branches)}
            {dateField("from", "From")}
            {dateField("to", "To")}
          </>
        }
      />

      {error !== null && <RetryNotice message={`The activity log could not be loaded. ${error}`} onRetry={() => setAttempt((n) => n + 1)} />}
      {busy && (
        <p role="status" className="flex items-center gap-2 text-sm font-medium text-ink-muted">
          <Loader2 size={16} className="animate-spin" aria-hidden />
          Loading activity
        </p>
      )}

      {result !== null && (current || error === null) && (
        <div ref={box} aria-busy={busy} className={`@container space-y-5 ${current ? "" : "opacity-60"}`}>
          {days.length === 0 && <p className="text-sm text-ink-muted">{result.filtered ? "Nothing found" : "There is no activity to show yet."}</p>}
          {days.map(([day, entries]) => (
            <section key={day}>
              <h3 className="border-b border-line pb-1.5 text-sm font-semibold text-ink">{day === today ? "Today" : day === yesterday ? "Yesterday" : dayText(day)}</h3>
              <ul className="divide-y divide-line-soft">
                {entries.map((e) => (
                  <li key={e.id} tabIndex={-1} className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-0.5 py-2.5 @2xl:grid-cols-[6rem_minmax(0,14rem)_minmax(0,1fr)] @2xl:gap-x-5">
                    <span className="num whitespace-nowrap text-sm text-ink-muted">{timeText(e.at, timezone)}</span>
                    <span className="min-w-0 text-sm font-medium text-ink-muted [overflow-wrap:anywhere]">{[e.who ?? "A deleted login", e.branch].filter(Boolean).join(" · ")}</span>
                    <p className="col-span-2 min-w-0 text-ink [overflow-wrap:anywhere] @2xl:col-span-1">{e.text}</p>
                  </li>
                ))}
              </ul>
            </section>
          ))}
          {current && result.next !== null && (
            <div className="flex flex-col items-center gap-3">
              {more.error !== null && (
                <p role="alert" className="text-sm font-medium text-ink">
                  {more.error}
                </p>
              )}
              <button type="button" onClick={showMore} aria-disabled={more.busy} className={`${secondaryButton} aria-disabled:opacity-60`}>
                {more.busy && <Loader2 size={16} className="animate-spin" aria-hidden />}
                Show more
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
