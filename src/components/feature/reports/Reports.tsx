"use client";

// One page for every report: the list, the chosen one's choices, and its answer. What is chosen is in the address.
import { ChartColumn } from "lucide-react";
import { Block, DarkPanel } from "@/components/ui/DarkPanel.tsx";
import { allBranches } from "@/components/feature/dashboard/words";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import type { z } from "zod";
import { MonthStepper } from "@/components/feature/attendance/MonthStepper.tsx";
import { loadPaperFont, printPaper } from "@/components/feature/bills/print.ts";
import { labelClass, secondaryButton, selectClass } from "@/components/feature/settings/Field.tsx";
import { RetryNotice } from "@/components/feature/stock/RetryNotice.tsx";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { card, Page } from "@/components/ui/Page.tsx";
import { PeriodPicker, periodOf, type Period, type PeriodKind } from "@/components/ui/PeriodPicker.tsx";
import { Tabs } from "@/components/ui/Tabs.tsx";
import { api, messageOf } from "@/lib/api.ts";
import { hasPermission } from "@/shared/permissions.ts";
import type { ReportAnswer, reportListResponse } from "@/shared/report-schemas.ts";
import { todayIn } from "@/shared/stock-rules.ts";
import { cellText, datesText, madeText } from "./cells.ts";
import { DownloadButton, useDownload } from "./Download.tsx";
import { Paper, UPRIGHT_COLUMNS } from "./Paper.tsx";
import { ReportChart } from "./ReportChart.tsx";
import { Table } from "./Table.tsx";

type Listed = z.infer<typeof reportListResponse>["reports"][number];

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const KINDS: string[] = ["today", "week", "month", "other"];

export function Reports() {
  const [list, setList] = useState<Listed[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let newest = true;
    api<z.infer<typeof reportListResponse>>("GET", "/reports").then(
      (answer) => newest && (setList(answer.reports), setError(null)),
      (failed: unknown) => newest && setError(messageOf(failed)),
    );
    return () => {
      newest = false;
    };
  }, [attempt]);
  return (
    <Page>
      {error !== null && <RetryNotice message={error} onRetry={() => setAttempt((n) => n + 1)} />}
      {list === null && error === null && (
        <p role="status" className="text-[14px] font-semibold text-ink-muted">
          Loading…
        </p>
      )}
      {list?.length === 0 && <p className="text-[15px] text-ink-muted">No report is open to you.</p>}
      {list && list.length > 0 && <Chosen list={list} />}
    </Page>
  );
}

function Chosen({ list }: { list: Listed[] }) {
  const { me } = useSession();
  const params = useSearchParams();
  const today = todayIn(me.shop.timezone);
  const report = list.find((r) => r.key === params.get("report")) ?? list[0];
  const has = (choice: Listed["choices"][number]) => report.choices.includes(choice);

  const [from, to, kind] = [params.get("from") ?? "", params.get("to") ?? "", params.get("period") ?? ""];
  const given: Period = DAY.test(from) && DAY.test(to) ? { kind: KINDS.includes(kind) ? (kind as PeriodKind) : "other", from, to } : periodOf("month", today);
  // An old bookmark, or a page left over midnight: dates that are no longer "today" or "this month" are "Other".
  const now = periodOf(given.kind, today, given);
  const period: Period = now.from === given.from && now.to === given.to ? given : { ...given, kind: "other" };
  const asked = params.get("month") ?? "";
  const month = MONTH.test(asked) && asked <= today.slice(0, 7) ? asked : today.slice(0, 7);
  const branch = me.branches.find((b) => b.id === params.get("branch"))?.id ?? "";
  const gstin = report.gstins?.find((g) => g === params.get("gstin")) ?? report.gstins?.[0] ?? "";
  // "For sale" or "own use" is a choice only for who sees both kinds in this report.
  const bothUses =
    (hasPermission(me.user, "consumables.view") || hasPermission(me.user, "consumables.reports")) && (report.group !== "Stock" || hasPermission(me.user, "stock.view"));
  const use = has("use") && bothUses ? (["sale", "own"].find((u) => u === params.get("use")) ?? "") : "";
  const show = has("show") ? (["goods", "assets"].find((s) => s === params.get("show")) ?? "") : "";

  // The address keeps what was chosen, also for the next report, without filling the history.
  const choose = (changes: Record<string, string>) => {
    const next = new URLSearchParams(params.toString());
    next.set("report", report.key);
    for (const [key, value] of Object.entries(changes)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    window.history.replaceState(null, "", `/reports?${next}`);
  };

  const query = new URLSearchParams({
    ...(has("period") && { from: period.from, to: period.to }),
    ...(has("month") && { month }),
    ...(has("branch") && branch && { branch }),
    ...(has("gstin") && gstin && { gstin }),
    ...(use && { use }),
    ...(show && { show }),
  }).toString();
  const path = (file: string) => `/reports/${report.key}${file}${query && `?${query}`}`;

  const [attempt, setAttempt] = useState(0);
  const key = `${path("")} ${attempt}`;
  // The GSTIN is kept with its answer: the paper names the one the figures are of.
  const [loaded, setLoaded] = useState<{ key: string; gstin: string; answer: ReportAnswer } | null>(null);
  const [failed, setFailed] = useState<{ key: string; message: string } | null>(null);
  useEffect(() => {
    let newest = true;
    api<ReportAnswer>("GET", path("")).then(
      (answer) => newest && (setLoaded({ key, gstin, answer }), setFailed(null)),
      (failure: unknown) => newest && setFailed({ key, message: messageOf(failure) }),
    );
    return () => {
      newest = false;
    };
    // The path and the GSTIN are named by the key.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  // What was shown stays, dimmed, while the same report is read for other dates.
  const answer = loaded?.answer.key === report.key ? loaded.answer : null;
  const stale = answer !== null && loaded!.key !== key;
  const error = failed?.key === key ? failed.message : null;

  const [tab, setTab] = useState("");
  const tabbed = report.group === "GST" && (answer?.tables.length ?? 0) > 1;
  const open = answer?.tables.find((t) => t.name === tab) ?? answer?.tables[0];

  const file = useDownload(query + report.key);
  useEffect(loadPaperFont, []);
  // The paper is drawn only to be copied to the page.
  const paper = useRef<HTMLDivElement>(null);
  const [printing, setPrinting] = useState(false);
  const print = () => {
    if (stale || !answer) return;
    flushSync(() => setPrinting(true));
    printPaper(paper.current!.firstElementChild as HTMLElement, "a4", answer.tables.some((t) => t.columns.length > UPRIGHT_COLUMNS));
    setPrinting(false);
  };

  const groups = [...new Set(list.map((r) => r.group))];
  const pill = `${selectClass} sm:!w-64`;
  const which = (name: "use" | "show", label: string, value: string, options: [string, string][]) => (
    <select aria-label={label} value={value} onChange={(e) => choose({ [name]: e.target.value })} className={pill}>
      {options.map(([option, text]) => (
        <option key={option} value={option}>
          {text}
        </option>
      ))}
    </select>
  );

  return (
    <div className="min-w-0 lg:grid lg:grid-cols-[220px_minmax(0,1fr)] lg:gap-5">
      <div className="mb-4 lg:hidden">
        <label htmlFor="report" className={labelClass}>
          Report
        </label>
        <select id="report" aria-label="Report" value={report.key} onChange={(e) => choose({ report: e.target.value })} className={`${selectClass} bg-panel font-semibold ring-1 ring-line`}>
          {groups.map((group) => (
            <optgroup key={group} label={group}>
              {list
                .filter((r) => r.group === group)
                .map((r) => (
                  <option key={r.key} value={r.key}>
                    {r.title}
                  </option>
                ))}
            </optgroup>
          ))}
        </select>
      </div>
      <nav aria-label="Reports" className={`${card} hidden space-y-4 self-start divide-y divide-line lg:block`}>
        {groups.map((group) => (
          <div key={group} className="pb-4 last:pb-0">
            <h2 className="mb-1 px-3 text-lg font-bold text-primary-ink">{group}</h2>
            <ul className="ml-3 border-l border-line pl-1">
              {list
                .filter((r) => r.group === group)
                .map((r) => (
                  <li key={r.key}>
                    <button
                      type="button"
                      aria-current={r.key === report.key ? "true" : undefined}
                      onClick={(e) => (e.currentTarget.focus(), choose({ report: r.key }))}
                      className="min-h-10 w-full rounded-xl px-3 py-1.5 text-left text-[15px] text-ink-muted hover:bg-ink/5 hover:text-ink aria-[current]:bg-tint aria-[current]:font-semibold aria-[current]:text-ink"
                    >
                      {r.title}
                    </button>
                  </li>
                ))}
            </ul>
          </div>
        ))}
      </nav>

      <div className="min-w-0 space-y-[11px]">
      {answer && error === null && answer.summary.length > 0 && (
        <DarkPanel name={`${report.title} in numbers`} label={answer.summary[0]!.label} value={cellText(answer.summary[0]!.value, answer.summary[0]!.kind, me.shop.currency)} aside={datesText(answer)} dim={stale}>
          {answer.summary.length > 1 && (
            <div className="mt-3 grid grid-cols-2 gap-2.5 lg:mt-4 lg:grid-cols-[repeat(auto-fit,minmax(180px,1fr))] lg:gap-3">
              {answer.summary.slice(1).map((s) => (
                <Block key={s.label} icon={ChartColumn} label={s.label} value={cellText(s.value, s.kind, me.shop.currency)} words={s.kind === "text"} />
              ))}
            </div>
          )}
        </DarkPanel>
      )}
      <section aria-label={report.title} className={`${card} space-y-5`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="min-w-0 text-xl font-semibold text-ink">{report.title}</h2>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" aria-disabled={!answer || stale} onClick={(e) => (e.currentTarget.focus(), print())} className={`${secondaryButton} aria-disabled:opacity-60`}>
              Print
            </button>
            {hasPermission(me.user, "reports.export") && <DownloadButton making={file.making} onClick={() => void file.download(path("/file"), report.title)} />}
          </div>
          {file.making !== null && (
            <p role="status" className="w-full text-sm font-medium text-ink sm:text-right">
              {`Making the Excel file of ${file.making}…`}
            </p>
          )}
          {file.failed !== null && (
            <p role="alert" className="w-full text-sm font-medium text-ink sm:text-right">
              {file.failed}
            </p>
          )}
        </div>

        {(has("period") || has("month") || has("gstin") || has("show") || (has("use") && bothUses) || (has("branch") && me.branches.length >= 2)) && (
          <div className="flex flex-wrap items-end justify-between gap-3">
            {has("period") && <PeriodPicker value={period} today={today} onChange={(p) => choose({ period: p.kind, from: p.from, to: p.to })} />}
            {has("month") && <MonthStepper month={month} last={today.slice(0, 7)} onPick={(m) => choose({ month: m })} />}
            {has("use") && bothUses && which("use", "Goods", use, [["", "For sale and own use"], ["sale", "For sale"], ["own", "Own use"]])}
            {has("show") && which("show", "Purchases of", show, [["", "Goods and assets"], ["goods", "Goods"], ["assets", "Assets"]])}
            {has("gstin") && (report.gstins?.length ?? 0) > 0 && (
              <select aria-label="GSTIN" value={gstin} onChange={(e) => choose({ gstin: e.target.value })} className={`${selectClass} sm:!w-64`}>
                {report.gstins!.map((g) => (
                  <option key={g} value={g}>
                    {g}
                  </option>
                ))}
              </select>
            )}
            {has("branch") && me.branches.length >= 2 && (
              <select aria-label="Branch" value={branch} onChange={(e) => choose({ branch: e.target.value })} className={`${selectClass} sm:!w-64`}>
                <option value="">{allBranches(me.user.role)}</option>
                {me.branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            )}
          </div>
        )}

        {error !== null && <RetryNotice message={error} onRetry={() => setAttempt((n) => n + 1)} />}
        {(stale || !answer) && error === null && (
          <p role="status" className="text-[14px] font-semibold text-ink-muted">
            Loading…
          </p>
        )}
        {answer && error === null && (
          <div aria-busy={stale || undefined} className={`min-w-0 space-y-5 ${stale ? "opacity-60" : ""}`}>
            <div className="flex flex-wrap gap-x-4 gap-y-1 border-t border-line pt-3 text-sm text-ink-muted [overflow-wrap:anywhere]">
              <p className="font-semibold text-ink">{datesText(answer)}</p>
              <p className="min-w-0">{answer.branches}</p>
              <p>{madeText(answer)}</p>
            </div>
            {tabbed ? (
              <>
                <Tabs label="Sheets" options={answer.tables.map((t) => [t.name, t.name] as const)} value={open!.name} onPick={setTab} />
                <Table key={open!.name} table={open!} currency={me.shop.currency} />
              </>
            ) : (
              answer.tables.map((t) => (
                <div key={t.name} className="min-w-0 space-y-2">
                  {answer.tables.length > 1 && <h3 className="text-base font-semibold text-ink">{t.name}</h3>}
                  <ReportChart answer={answer} table={t} currency={me.shop.currency} />
                  <Table table={t} currency={me.shop.currency} />
                </div>
              ))
            )}
          </div>
        )}
      </section>
      </div>

      {printing && answer && (
        <div ref={paper} hidden>
          <Paper answer={answer} shop={me.shop.name} gstin={loaded!.gstin || undefined} currency={me.shop.currency} />
        </div>
      )}
    </div>
  );
}
