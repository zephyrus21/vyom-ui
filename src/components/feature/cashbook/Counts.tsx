"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import type { z } from "zod";
import { secondaryButton } from "@/components/feature/settings/Field.tsx";
import { RetryNotice } from "@/components/feature/stock/RetryNotice.tsx";
import { TextBox } from "@/components/feature/stock/TextBox.tsx";
import { ActionDialog } from "@/components/feature/customers/PaymentForm.tsx";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { Modal } from "@/components/ui/Modal.tsx";
import { balanceText, kindText, signedMoneyText, useGet } from "@/lib/cashbook.ts";
import type { countDetailResponse, countRow, countsResponse } from "@/shared/cashbook-schemas.ts";
import { api, messageOf } from "@/lib/api.ts";
import { dayOf, dayText, money, timeText } from "@/lib/receipt-text.ts";
import { LineRows, OpenedView, useOpened } from "./Lines.tsx";
import { HereLoading } from "./MoneyDialog.tsx";

type Row = z.infer<typeof countRow>;
type Page = z.infer<typeof countsResponse>;
type Detail = z.infer<typeof countDetailResponse>;
const wrap = "[overflow-wrap:anywhere]";

const differenceText = (c: Row, currency: string) =>
  c.expected === null ? "First count" : !/[1-9]/.test(c.difference) ? "Nothing missing" : `${c.difference.startsWith("-") ? "Missing" : "Extra"} ${money(c.difference.replace("-", ""), currency)}`;

/** Start, what moved, what should have been there, what was counted. Only for a count that is saved. */
export function CountFigures({ count }: { count: Row & { start: string | null; moved: string | null } }) {
  const { me } = useSession();
  const { currency, timezone } = me.shop;
  const rows: [string, string][] = [];
  if (count.start !== null) rows.push(["Start", balanceText(count.start, currency)]);
  if (count.moved !== null) rows.push(["In − out since then", signedMoneyText(count.moved, currency)]);
  if (count.expected !== null) rows.push(["Should be there", balanceText(count.expected, currency)]);
  rows.push([`Counted by ${count.by}, ${dayOf(count.at, timezone)}, ${timeText(count.at, timezone)}`, balanceText(count.counted, currency)]);
  if (count.expected !== null && /[1-9]/.test(count.difference)) rows.push([count.difference.startsWith("-") ? "Missing" : "Extra", money(count.difference.replace("-", ""), currency)]);
  return (
    <div className="space-y-2">
      <dl className="text-[15px] text-ink">
        {rows.map(([name, amount]) => (
          <div key={name} className="flex items-baseline justify-between gap-x-3 py-0.5">
            <dt className={`min-w-0 ${wrap}`}>{name}</dt>
            <dd className="num shrink-0 whitespace-nowrap font-bold">{amount}</dd>
          </div>
        ))}
      </dl>
      {count.note !== "" && <p className={`text-[14px] text-ink-muted ${wrap}`}>{`Note: ${count.note}`}</p>}
      {count.laterNote !== null && <p className={`text-[14px] text-ink-muted ${wrap}`}>{`Added later: ${count.laterNote}`}</p>}
    </div>
  );
}

// The counts of this branch's drawer, in a window; without cashbook.view the server gives only one's own.
// A count opened from it takes the window's place and gives it back.
export function Counts({ stamp, onClose }: { stamp: number; onClose: () => void }) {
  const { me } = useSession();
  const { currency, timezone } = me.shop;
  const [changed, setChanged] = useState(0);
  const first = useGet<Page>("/cashbook/counts", stamp + changed);
  // Older pages, after the newest; a new count starts from the newest again. Reading the same ones again keeps them.
  const [older, setOlder] = useState<{ of: number | undefined; counts: Row[]; more: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const [opened, setOpened] = useState<number | null>(null);
  // The count just closed: the list is drawn again, and its row takes the focus.
  const last = useRef<number | null>(null);
  useEffect(() => {
    if (opened !== null) last.current = opened;
    else if (last.current !== null) document.getElementById(`count-${last.current}`)?.focus();
  }, [opened]);
  const extra = older !== null && older.of === first.data?.counts[0]?.no ? older : null;
  const counts = [...(first.data?.counts ?? []), ...(extra?.counts ?? [])];
  const more = extra ? extra.more : (first.data?.more ?? false);

  const showOlder = async () => {
    if (busy || first.data === null) return;
    setBusy(true);
    setFailed(null);
    try {
      const page = await api<Page>("GET", `/cashbook/counts?before=${counts.at(-1)!.no}`);
      setOlder({ of: first.data.counts[0]?.no, counts: [...(extra?.counts ?? []), ...page.counts], more: page.more });
    } catch (error) {
      setFailed(messageOf(error));
    } finally {
      setBusy(false);
    }
  };

  if (opened !== null) return <CountView no={opened} onClose={() => setOpened(null)} onNoted={() => setChanged((n) => n + 1)} />;
  return (
    <Modal title="All counts" onClose={onClose}>
    <div className="min-w-0 space-y-3">
      {first.error !== null && <RetryNotice message={first.error} onRetry={first.reload} />}
      {first.data === null && first.error === null && (
        <p className="flex items-center gap-2 text-[14px] text-ink-muted">
          <Loader2 size={16} className="animate-spin" aria-hidden /> Loading…
        </p>
      )}
      {first.data !== null && counts.length === 0 && <p className="text-[14px] text-ink-muted">No counts yet.</p>}
      {counts.length > 0 && (
        <ul className="divide-y divide-line-soft">
          {counts.map((c) => (
            <li key={c.no}>
              <button
                id={`count-${c.no}`}
                type="button"
                onClick={() => setOpened(c.no)}
                className="grid min-h-11 w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 rounded-[14px] px-2 py-3 text-left hover:bg-ink/5 "
              >
                <span className={`min-w-0 text-ink ${wrap}`}>{`${dayOf(c.at, timezone)}, ${timeText(c.at, timezone)} · ${c.by}`}</span>
                <span className={`num text-right text-lg font-bold whitespace-nowrap ${c.difference.startsWith("-") ? "text-danger" : "text-ink"}`}>{differenceText(c, currency)}</span>
                <span className="num col-span-2 text-sm text-ink-muted">{`Counted ${balanceText(c.counted, currency)}`}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {failed !== null && (
        <p role="alert" className="text-[14px] font-semibold text-ink">
          {failed}
        </p>
      )}
      {more && (
        <button type="button" onClick={() => void showOlder()} aria-disabled={busy} className={`${secondaryButton} w-full aria-disabled:opacity-60`}>
          {busy && <Loader2 size={16} className="animate-spin" aria-hidden />}
          Show older counts
        </button>
      )}
    </div>
    </Modal>
  );
}

// One count: its figures, what was recorded later for the time before it, and with cashbook.view the period's lines.
function CountView({ no, onClose, onNoted }: { no: number; onClose: () => void; onNoted: () => void }) {
  const { data, error, reload } = useGet<Detail>(`/cashbook/counts/${no}`);
  const { me } = useSession();
  const [writing, setWriting] = useState(false);
  const [note, setNote] = useState("");
  const [problem, setProblem] = useState<string>();
  const addButton = useRef<HTMLButtonElement>(null);
  const [opened, setOpened] = useOpened();
  const was = useRef(false);
  useEffect(() => {
    if (was.current && !writing) addButton.current?.focus();
    was.current = writing;
  }, [writing]);

  if (writing) {
    return (
      <ActionDialog
        title="Add a note to the count"
        path={`/cashbook/counts/${no}/note`}
        submit="Add note"
        check="the count"
        dirty={note !== ""}
        draft={() => {
          if (note.trim() !== "") return { note: note.trim() };
          setProblem("Write the note.");
          return null;
        }}
        onClose={() => {
          setWriting(false);
          reload();
        }}
        onRefused={() => {
          reload();
          onNoted();
        }}
        onSaved={() => {
          setWriting(false);
          reload();
          onNoted();
        }}
      >
        <p className="text-[13px] text-ink-muted">A count can have one note added later, and it can&apos;t be changed.</p>
        <TextBox
          id="count-later-note"
          label="Note"
          maxLength={200}
          autoComplete="off"
          value={note}
          frozen={false}
          onChange={(text) => {
            setNote(text);
            setProblem(undefined);
          }}
          error={problem}
        />
      </ActionDialog>
    );
  }
  if (opened !== null) {
    return (
      <OpenedView
        opened={opened}
        setOpened={setOpened}
        onChanged={() => {
          reload();
          onNoted();
        }}
      />
    );
  }
  return (
    <Modal title="Count" onClose={onClose}>
      <div className="space-y-4">
        {data === null && <HereLoading error={error} onRetry={reload} />}
        {data !== null && error !== null && <RetryNotice message={error} onRetry={reload} />}
        {data !== null && (
          <>
            <CountFigures count={data} />
            {data.later.length > 0 && (
              <ul className="space-y-1 rounded-xl border border-line bg-surface px-3.5 py-2.5 text-[14px] text-ink">
                {data.later.map((l) => (
                  <li key={l.id} className={wrap}>
                    {`Recorded later: ${l.note || kindText(l.kind, l.amount)} ${signedMoneyText(l.amount, me.shop.currency)} (${dayText(l.onDate)})`}
                  </li>
                ))}
              </ul>
            )}
            {data.laterNote === null && (
              <button
                ref={addButton}
                type="button"
                onClick={(event) => {
                  event.currentTarget.focus();
                  setWriting(true);
                }}
                className={`${secondaryButton} w-full`}
              >
                Add a note
              </button>
            )}
            {data.lines && data.lines.length > 0 && (
              <div className="space-y-1">
                <h3 className="text-[15px] font-semibold text-ink">Lines of this count</h3>
                <LineRows lines={data.lines} onOpen={setOpened} />
                {data.moreLines && <p className="text-[14px] font-semibold text-ink">Only the newest 500 lines are shown. See the cash book for the rest.</p>}
              </div>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}
