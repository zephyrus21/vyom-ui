"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Loader2 } from "lucide-react";
import { secondaryButton } from "@/components/feature/settings/Field.tsx";
import { RetryNotice } from "@/components/feature/stock/RetryNotice.tsx";
import { messageOf } from "@/lib/api.ts";

/** A tab or choice in a row of pills; pressed is dark. */
export const pill =
  "press flex min-h-11 items-center justify-center gap-1.5 whitespace-nowrap rounded-full bg-panel px-4 text-[15.5px] font-medium text-ink ring-1 ring-inset ring-ink/20 aria-pressed:bg-ink aria-pressed:text-panel";

const PAGE = 50;
type Page<Row> = { total: number; items: Row[] };

// Pages can overlap when the list has shifted, so each row appears once.
const unique = <Row extends { id: string }>(rows: Row[]) => [...new Map(rows.map((r) => [r.id, r])).values()];

// A list the server pages, 50 at a time. A new `query` starts from the first page; a new `stamp` asks again for as
// many pages as are on screen. Only the newest load's answer is kept, and the rows stay while it loads.
export function PagedList<Row extends { id: string }, P extends Page<Row>>({
  query,
  stamp,
  load,
  noun,
  empty,
  summary,
  row,
}: {
  // What the rows answer: a change of it is a new list.
  query: string;
  stamp: number;
  load: (offset: number) => Promise<P>;
  noun: [one: string, many: string];
  empty: string;
  summary?: (page: P) => ReactNode;
  row: (item: Row) => ReactNode;
}) {
  const [result, setResult] = useState<{ key: string; page: P } | null>(null);
  const [failure, setFailure] = useState<{ key: string; message: string } | null>(null);
  const [more, setMore] = useState<{ busy: boolean; error: string | null }>({ busy: false, error: null });
  const [attempt, setAttempt] = useState(0);
  const generation = useRef(0);
  const shownCount = useRef({ query: "", count: 0 });
  const loader = useRef(load);
  useEffect(() => {
    loader.current = load;
  });
  const key = JSON.stringify([query, stamp, attempt]);

  useEffect(() => {
    const id = ++generation.current;
    const pages = shownCount.current.query === query ? Math.max(1, Math.ceil(shownCount.current.count / PAGE)) : 1;
    Promise.all(Array.from({ length: pages }, (_, i) => loader.current(i * PAGE))).then(
      (answers) => {
        if (id !== generation.current) return;
        const items = unique(answers.flatMap((a) => a.items));
        shownCount.current = { query, count: items.length };
        setResult({ key, page: { ...answers[0]!, items } });
        setFailure(null);
        setMore({ busy: false, error: null });
      },
      (failed: unknown) => id === generation.current && setFailure({ key, message: messageOf(failed) }),
    );
  }, [query, stamp, attempt, key]);

  const current = result?.key === key;
  const error = failure?.key === key ? failure.message : null;
  const busy = !current && error === null;
  const page = result?.page ?? null;

  const showMore = () => {
    if (!current || more.busy || page === null) return;
    const id = generation.current;
    setMore({ busy: true, error: null });
    loader.current(page.items.length).then(
      (answer) => {
        if (id !== generation.current) return;
        const items = unique([...page.items, ...answer.items]);
        shownCount.current = { query, count: items.length };
        setResult({ key, page: { ...page, total: answer.total, items } });
        setMore({ busy: false, error: null });
      },
      (failed: unknown) => id === generation.current && setMore({ busy: false, error: messageOf(failed) }),
    );
  };

  const count = page === null ? "" : page.total === 0 ? empty : page.items.length < page.total ? `Showing ${page.items.length} of ${page.total} customers` : `${page.total} ${page.total === 1 ? noun[0] : noun[1]}`;
  return (
    <div className="min-w-0 space-y-3">
      {error !== null && <RetryNotice message={error} onRetry={() => setAttempt((n) => n + 1)} />}
      {page !== null && summary && <div className={current ? "" : "opacity-60"}>{summary(page)}</div>}
      <p role="status" className="flex items-center gap-2 text-[14px] font-semibold text-ink-muted">
        {busy && <Loader2 size={16} className="animate-spin" aria-hidden />}
        {busy && page === null ? "Loading…" : error === null ? count : ""}
      </p>
      {page !== null && page.items.length > 0 && (
        <ul aria-busy={busy} className={`@container divide-y divide-line-soft ${current ? "" : "opacity-60"}`}>
          {page.items.map((item) => (
            <li key={item.id} className="py-0.5">
              {row(item)}
            </li>
          ))}
        </ul>
      )}
      {current && page !== null && page.items.length < page.total && (
        <div className="space-y-2">
          {more.error !== null && (
            <p role="alert" className="text-[14px] font-semibold text-ink">
              {more.error}
            </p>
          )}
          <button type="button" onClick={showMore} aria-disabled={more.busy} className={`${secondaryButton} w-full aria-disabled:opacity-60`}>
            {more.busy && <Loader2 size={16} className="animate-spin" aria-hidden />}
            Show more
          </button>
        </div>
      )}
    </div>
  );
}
