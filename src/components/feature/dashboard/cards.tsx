"use client";

// The cards. Each asks for itself, so one that fails leaves the others standing.
import Link from "next/link";
import { useRef, useState, type ReactNode } from "react";
import { Banknote, CreditCard, Info, Loader2, NotebookPen, Receipt, Smartphone, TrendingDown, TrendingUp, Wallet, type LucideIcon } from "lucide-react";
import { Figure } from "@/components/feature/cashbook/Figure.tsx";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { Columns, canSplit, PartList, Ring, Steps, Trend, type Part } from "@/components/ui/charts.tsx";
import { Block } from "@/components/ui/DarkPanel.tsx";
import { Modal } from "@/components/ui/Modal.tsx";
import { useWide } from "@/components/ui/Page.tsx";
import { secondaryButton } from "@/components/feature/settings/Field.tsx";
import { useBranch } from "@/lib/branch-store.ts";
import { METHOD, dayText, money } from "@/lib/receipt-text.ts";
import { AWAY_LONG_DAYS } from "@/shared/asset-rules.ts";
import { divideRound, formatSignedMoney } from "@/shared/decimal.ts";
import type { Card, DashboardResponse, dashboardResponses } from "@/shared/dashboard-schemas.ts";
import { hasPermission, type PermissionKey } from "@/shared/permissions.ts";
import { todayIn } from "@/shared/stock-rules.ts";
import { Frame } from "./Card.tsx";
import { inBranch, TodoList, useTodos } from "./Todos.tsx";
import { Ranked } from "./Ranked.tsx";
import { useCard, type Asked } from "./useCard.ts";
import { beforeWords, countCompared, countText, dayBefore, differenceWords, fullDay, hourText, isZero, moneyCompared, monthText, negated, paiseOf, percentChange, shortDay, shortMonth, shortWeekday, soldWords, udhaarWords, weekday } from "./words.ts";
import { usesWithoutCost } from "@/lib/stock-form.ts";

// The answers that the page asks for once and hands down: the strip of the figures shares them with their cards.
type Answer<C extends keyof typeof dashboardResponses> = ReturnType<typeof useCard<C>>;
type Lifted = { figures: Answer<"figures">; money: Answer<"money">; udhaar: Answer<"udhaar"> };
/** `controls`: the period and the branch, which stand on the dark panel of a wide screen. */
type Props = { asked: Asked; lifted: Lifted; visible: Card[]; controls?: ReactNode };

function useShop() {
  const { me } = useSession();
  const can = (key: PermissionKey) => hasPermission(me.user, key);
  return { me, can, currency: me.shop.currency };
}

const note = "text-sm text-ink-muted [overflow-wrap:anywhere]";
const empty = "text-[15px] font-medium text-ink";
const name = "min-w-0 [overflow-wrap:anywhere]";

function Tile({ label, value, under = [], href }: { label: string; value: string; under?: (string | false)[]; href?: string }) {
  const box = "flex min-w-0 flex-col rounded-[14px] bg-surface p-3";
  const inside = (
    <>
      <p className="text-sm font-medium text-ink-muted">{label}</p>
      <p className="num mt-1 text-xl font-bold text-ink [overflow-wrap:anywhere] sm:text-[28px] sm:leading-9">{value}</p>
      {under.map((line) => line && (
        <p key={line} className="text-[13px] text-ink-muted [overflow-wrap:anywhere]">
          {line}
        </p>
      ))}
    </>
  );
  return href ? (
    <Link href={href} className={`${box} hover:bg-surface-dark`}>
      {inside}
    </Link>
  ) : (
    <div className={box}>{inside}</div>
  );
}

/** While an answer comes, or when it failed: its card says so, and tries again. */
const pending = (answer: { error: string | null }, label: string): ReactNode =>
  answer.error !== null ? (
    <span className="text-base font-medium text-ink-muted">Could not be loaded</span>
  ) : (
    <Loader2 size={20} className="animate-spin text-ink-muted" role="img" aria-label={`Loading ${label}`} />
  );

/** A figure's words: a failure, or the new branch's answer still on its way (stale), show as such; never the old amount. */
const stripValue = (answer: { error: string | null; stale: boolean }, shown: ReactNode | undefined, label: string): ReactNode =>
  answer.error !== null || shown === undefined || answer.stale ? pending(answer, label) : shown;

/** "Up 5% from 3" within a sentence. */
const inLine = (words: string) => words.charAt(0).toLowerCase() + words.slice(1);

/** How the figures of the panel are worked out, and what they leave out: behind its (i). */
function Workings({ lifted, visible, onClose }: { lifted: Lifted; visible: Card[]; onClose: () => void }) {
  const { me, can, currency } = useShop();
  const { data, asked } = lifted.figures;
  if (data === null) return null;
  const { period, branch } = asked;
  const today = todayIn(me.shop.timezone);
  const { before, profit } = data;
  const was = beforeWords(period, today);
  // Where some drawers are counted, the panel has their sum.
  const drawers = lifted.money.data?.drawers ?? [];
  const uncounted = drawers.some((d) => d.balance !== null) ? drawers.filter((d) => d.balance === null).map((d) => d.branchName) : [];
  const line = (label: string, value: string, note: string | false) => (
    <div key={label} className="flex flex-wrap items-baseline justify-between gap-x-4 py-2">
      <dt className="text-ink-muted">{label}</dt>
      <dd className="num text-lg font-bold">{value}</dd>
      {note && <dd className="w-full text-sm text-ink-muted">{note}</dd>}
    </div>
  );
  // A missing cost, now or before, would read as a change in profit. The API leaves before.profit out for "before".
  const profitBefore = profit && isZero(profit.unknownSales) ? before?.profit : undefined;
  return (
    <Modal title="How these are worked out" onClose={onClose}>
      <dl className="divide-y divide-line-soft">
        {line("Sales", money(data.sales, currency), before !== null && moneyCompared(data.sales, before.sales, currency))}
        {line("Bills", countText(data.bills), before !== null && countCompared(data.bills, before.bills))}
        {data.bills > 0 && line("A bill on average", money(formatSignedMoney(divideRound(paiseOf(data.sales), BigInt(data.bills))), currency), false)}
        {line("Items sold", countText(data.items), before !== null && countCompared(data.items, before.items))}
        {profit && line("Profit on goods", isZero(profit.knownSales) && !isZero(profit.unknownSales) ? "Not known" : money(profit.profit, currency), profitBefore !== undefined && moneyCompared(profit.profit, profitBefore, currency))}
      </dl>
      <div className="mt-3 space-y-1.5">
        <p className={note}>Without the GST charged, and without cancelled bills.</p>
        <p className={note}>{before === null ? `Nothing to compare with: nothing was sold ${was.when}.` : `Compared with ${was.what}.`}</p>
        {lifted.udhaar.data && visible.includes("udhaar") && <p className={note}>{udhaarWords(lifted.udhaar.data.customers)}</p>}
        {uncounted.length > 0 && <p className={note}>{`In the drawer: ${uncounted.join(", ")} not counted yet.`}</p>}
        {profit && !isZero(profit.knownSales) && <p className={note}>{`Sales with a known cost ${money(profit.knownSales, currency)}, less their cost ${money(profit.cost, currency)}.`}</p>}
        {profit && !isZero(profit.notFinal) && <p className={note}>{`${money(profit.notFinal, currency)} of that cost is not final: a delivery has not come or has no price yet.`}</p>}
        {profit && !isZero(profit.unknownSales) && (
          <p className="text-[15px] font-medium text-ink [overflow-wrap:anywhere]">
            {`${money(profit.unknownSales, currency)} of sales have no known cost, so the profit leaves them out. `}
            {can("reports.view") && (
              <Link href={`/reports?${new URLSearchParams({ report: "profit-product", period: period.kind, from: period.from, to: period.to, ...(branch && { branch }) })}`} className="inline-flex min-h-11 items-center font-semibold text-primary-ink">
                See products
              </Link>
            )}
          </p>
        )}
      </div>
    </Modal>
  );
}

/** The dark panel at the head of the page: what was sold, large, the period it is of, and the bills, the profit, the drawer and
 *  what is owed to the shop, when one may see them. A phone has room for the bills and what is owed. */
function Figures({ lifted, visible, controls }: Props) {
  const { me, can, currency } = useShop();
  const wide = useWide();
  const [explaining, setExplaining] = useState(false);
  const section = useRef<HTMLElement>(null);
  const { data, error, stale, retry, asked } = lifted.figures;
  const today = todayIn(me.shop.timezone);
  const sold = soldWords(asked.period, today, !wide);
  const drawers = lifted.money.data?.drawers;
  const counted = drawers?.filter((d) => d.balance !== null) ?? [];
  const owed = lifted.udhaar.data;
  const bills = can("bill.history") ? "/bills" : undefined;
  const profit = data?.profit;
  const amount = data && <span className="num block text-[52px] leading-[1.05] font-bold [overflow-wrap:anywhere] lg:text-[68px] lg:leading-none">{money(data.sales, currency)}</span>;
  const change = data && differenceWords(data.sales, data.before?.sales ?? null, asked.period, today, currency);
  return (
    <>
    <section ref={section} data-card="figures" tabIndex={-1} aria-label={sold} aria-busy={stale} className="dark-panel on-dark min-w-0 rounded-[18px] px-[18px] py-4 lg:px-[22px] lg:py-5">
      <div className="flex flex-wrap items-start justify-between gap-x-5 gap-y-2">
        <h2 className="flex min-h-7 items-center gap-1 text-ink-muted lg:text-[17px]">
          {sold}
          {data && (
            <button type="button" aria-label="How these are worked out" aria-haspopup="dialog" onClick={(e) => (e.currentTarget.focus(), setExplaining(true))} className="-my-2 grid size-11 place-items-center rounded-control text-ink-muted hover:text-ink">
              <Info size={17} aria-hidden />
            </button>
          )}
        </h2>
        <div className="-my-1.5 flex flex-wrap items-end justify-end gap-2 lg:my-0">{controls}</div>
      </div>
      {error !== null ? (
        <div className="space-y-2">
          <p role="alert" className="text-sm font-medium [overflow-wrap:anywhere]">{`This could not be loaded. ${error}`}</p>
          <button
            type="button"
            onClick={() => {
              section.current?.focus({ preventScroll: true }); // the button goes while it loads
              retry();
            }}
            className={secondaryButton}
          >
            Try again
          </button>
        </div>
      ) : data === null ? (
        <Loader2 size={20} className="animate-spin" role="img" aria-label={`Loading ${sold}`} />
      ) : (
        <div className={stale ? "opacity-60" : ""}>
          <div className="flex flex-wrap items-end justify-between gap-x-5 lg:-mt-3">
            {bills ? (
              <Link href={bills} data-figure="Sales" className="block min-w-0 rounded-xl">
                {amount}
              </Link>
            ) : (
              <div data-figure="Sales" className="min-w-0">
                {amount}
              </div>
            )}
            <p className="w-full text-sm text-ink-muted lg:w-auto lg:text-base">{change}</p>
          </div>
          <div className="mt-3 grid auto-cols-fr grid-flow-col gap-2.5 lg:mt-4 lg:gap-3">
            <Block icon={Receipt} label="Bills" value={countText(data.bills)} href={bills} />
            {profit && <Block icon={TrendingUp} label="Profit on goods" value={isZero(profit.knownSales) && !isZero(profit.unknownSales) ? "Not known" : money(profit.profit, currency)} className="hidden lg:flex" />}
            {visible.includes("money") && (
              <Block
                icon={Banknote}
                label="In the drawer"
                words={lifted.money.error !== null || drawers === undefined || lifted.money.stale || counted.length === 0}
                value={stripValue(lifted.money, drawers === undefined || lifted.money.stale ? undefined : counted.length === 0 ? "Not counted yet" : money(formatSignedMoney(counted.reduce((n, d) => n + paiseOf(d.balance ?? "0"), 0n)), currency), "In the drawer")}
                href="/cashbook"
                className="hidden lg:flex"
              />
            )}
            {visible.includes("udhaar") && (
              <Block
                icon={NotebookPen}
                label="Owed to you"
                words={lifted.udhaar.error !== null || owed === null || lifted.udhaar.stale}
                value={stripValue(lifted.udhaar, owed === null || lifted.udhaar.stale ? undefined : money(owed.owed, currency), "Owed to you")}
                href="/customers"
              />
            )}
          </div>
        </div>
      )}
    </section>
    {/* Beside the panel: within it, it would take the dark colours. */}
    {explaining && <Workings lifted={lifted} visible={visible} onClose={() => setExplaining(false)} />}
    </>
  );
}

const people = (n: number) => (n === 1 ? "1 person's pay isn't confirmed" : `${n} people's pay isn't confirmed`);

function Earned({ asked }: Props) {
  const { currency } = useShop();
  const answer = useCard("earned", asked);
  const title = answer.data ? `Really earned in ${monthText(answer.data.month)}` : "Really earned";
  return (
    <Frame name="earned" title={title} answer={answer}>
      {(data) => {
        const open = data.open;
        const missing = [
          !open.monthOver && "The month isn't over",
          open.unpaidPeople > 0 && people(open.unpaidPeople),
          open.waitingExpenses > 0 && (open.waitingExpenses === 1 ? "1 expense waits for approval" : `${open.waitingExpenses} expenses wait for approval`),
          !isZero(data.unknownSales) && `${money(data.unknownSales, currency)} of sales have no known cost`,
          !isZero(data.notFinal) && `${money(data.notFinal, currency)} of the goods' cost is not final`,
          open.lossesWithoutCost > 0 && (open.lossesWithoutCost === 1 ? "1 loss has no known cost" : `${open.lossesWithoutCost} losses have no known cost`),
          open.usedWithoutCost > 0 && usesWithoutCost(open.usedWithoutCost),
        ].filter((line): line is string => line !== false);
        // Named beside what was earned, never part of it; left out without the price right.
        const aside = [
          data.assetsBought && !isZero(data.assetsBought) && `${money(data.assetsBought, currency)} for assets`,
          data.assetsSold && !isZero(data.assetsSold) && `${money(data.assetsSold, currency)} from assets sold`,
        ].filter(Boolean);
        return (
          <div className="space-y-2">
            {[data.losses, data.used, data.expenses, data.charges, data.staff, data.otherIncome].some((amount) => !isZero(amount)) && (
              <Steps
                label={title}
                currency={currency}
                first={["Profit on goods", data.profit]}
                steps={[
                  ["Losses", negated(data.losses)],
                  ["Used in the shop", negated(data.used)],
                  ["Expenses", negated(data.expenses)],
                  ["Charges", negated(data.charges)],
                  ["Staff pay", negated(data.staff)],
                  ["Other income", data.otherIncome],
                ]}
                last={["Really earned", data.earned]}
              />
            )}
            <dl>
              <Figure label="Profit on goods" value={money(data.profit, currency)} />
              <Figure label="Losses" value={money(negated(data.losses), currency)} />
              <Figure label="Used in the shop" value={money(negated(data.used), currency)} />
              <Figure label="Expenses" value={money(negated(data.expenses), currency)} />
              <Figure label="Charges on purchases" value={money(negated(data.charges), currency)} />
              <Figure label="Staff pay" value={money(negated(data.staff), currency)} />
              <Figure label="Other income" value={money(data.otherIncome, currency)} />
              <div className="mt-1 border-t border-line pt-1">
                <Figure label="Really earned" value={money(data.earned, currency)} strong />
              </div>
            </dl>
            {aside.length > 0 && <p className={note}>{`Not counted: ${aside.join(", ")}.`}</p>}
            {missing.length > 0 && (
              <div className="rounded-2xl bg-warn-bg px-3.5 py-2.5 text-sm font-semibold text-warn">
                <p>Not complete:</p>
                <ul className="list-disc pl-5">
                  {missing.map((line) => (
                    <li key={line} className="[overflow-wrap:anywhere]">
                      {line}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {!isZero(data.notCounted) && (
              <p className={note}>{`Stock taken out for other reasons, not counted above: ${money(data.notCounted, currency)}.`}</p>
            )}
          </div>
        );
      }}
    </Frame>
  );
}

// Whether To do is folded on a phone, remembered on this device.
const FOLDED_KEY = "vyom-todo-folded";
function readFolded(): boolean {
  try {
    return localStorage.getItem(FOLDED_KEY) === "1";
  } catch {
    return false;
  }
}
function writeFolded(folded: boolean): void {
  try {
    localStorage.setItem(FOLDED_KEY, folded ? "1" : "0");
  } catch {
    // Not remembered: open next time.
  }
}

// A phone shows the first few, and the others when asked.
const NEEDS_ON_PHONE = 3;

/** What needs someone. On a phone it folds to its heading, and this device keeps that. */
function Attention({ asked }: Props) {
  const wide = useWide();
  const answer = useCard("attention", asked);
  const [folded, setFolded] = useState(readFolded);
  const [all, setAll] = useState(false);
  const todos = useTodos(answer.data);
  // With nothing to do there is no way to unfold it, and it says so.
  const open = wide || !folded || todos.length === 0;
  const toggle = () => {
    writeFolded(!folded);
    setFolded(!folded);
  };
  return (
    <Frame
      name="attention"
      title="Needs you"
      fold={wide || todos.length === 0 ? undefined : { open, onToggle: toggle }}
      aside={
        !wide && open && todos.length > NEEDS_ON_PHONE && (
          <button type="button" onClick={() => setAll(!all)} className="min-h-11 font-semibold text-primary-ink">
            {all ? "See fewer" : `See all ${todos.length}`}
          </button>
        )
      }
      answer={answer}
    >
      {() => open && <TodoList todos={wide || all ? todos : todos.slice(0, NEEDS_ON_PHONE)} />}
    </Frame>
  );
}

/** The hours of today beside those of the same weekday a week before. */
function Hours({ asked }: { asked: Asked }) {
  const { currency } = useShop();
  const answer = useCard("today", asked);
  const section = useRef<HTMLElement>(null);
  const { data, error, stale, missing, retry } = answer;
  // An API without today, or a day without a sale, has no card.
  if (missing || (data !== null && data.hours.length === 0)) return null;
  const day = asked.period.from;
  const last = `last ${weekday(day)}`;
  const diff = data && data.before !== null ? paiseOf(data.sales) - paiseOf(data.before) : null;
  return (
    <section ref={section} data-card="today" tabIndex={-1} aria-label="Today by the hour" aria-busy={stale} className="min-w-0 rounded-[18px] bg-panel px-4 pt-3 pb-4 shadow-sm ring-1 ring-line">
      <h2 className="text-[19px] font-bold text-ink">Today by the hour</h2>
      {error !== null ? (
        <div className="mt-2 space-y-2">
          <p role="alert" className="text-sm font-medium [overflow-wrap:anywhere]">{`This could not be loaded. ${error}`}</p>
          <button
            type="button"
            onClick={() => {
              section.current?.focus({ preventScroll: true }); // the button goes while it loads
              retry();
            }}
            className={secondaryButton}
          >
            Try again
          </button>
        </div>
      ) : data === null ? (
        <Loader2 size={20} className="mt-2 animate-spin text-ink-muted" role="img" aria-label="Loading Today by the hour" />
      ) : (
        <div className={stale ? "opacity-60" : ""}>
          {diff !== null && (
            <p className={note}>{diff === 0n ? `Same as ${last} by now` : `${money(formatSignedMoney(diff < 0n ? -diff : diff), currency)} ${diff > 0n ? "more" : "less"} than ${last} by now`}</p>
          )}
          <div className="mt-2">
            <Columns
              label={`Sales by hour, today beside ${last}`}
              currency={currency}
              series={data.before === null ? ["Today"] : ["Today", `Last ${weekday(day)}`]}
              colors={data.before === null ? ["var(--color-primary)"] : ["var(--color-primary)", "color-mix(in oklab, var(--color-primary) 26%, var(--color-panel))"]}
              height={140}
              items={data.hours.map((h) => ({ key: String(h.hour), short: String(h.hour % 12 || 12), name: hourText(h.hour), values: data.before === null ? [h.sales] : [h.sales, h.before] }))}
            />
          </div>
        </div>
      )}
    </section>
  );
}
export { Hours };

const BY = { day: "day", week: "week", month: "month" } as const;

function Days({ asked }: Props) {
  const { me, currency } = useShop();
  const today = todayIn(me.shop.timezone);
  // One day is a point and no line: the week up to it is shown instead.
  const { from, to } = asked.period;
  const answer = useCard("days", from === to ? { ...asked, period: { kind: "other", from: dayBefore(to, 6), to } } : asked);
  const unit = answer.data?.unit ?? "day";
  const { period } = answer.asked;
  const week = period.to === today && dayBefore(today, 6) === period.from;
  const title = week ? "Sales this week" : from === to ? `Sales, 7 days to ${shortDay(period.to)}` : `Sales by ${BY[unit]}`;
  const { what } = beforeWords(period, today);
  const before = what.charAt(0).toUpperCase() + what.slice(1);
  // The week against the one before, where that had sales.
  const sum = (amounts: (string | null)[]) => amounts.reduce((n, amount) => n + (amount === null ? 0n : paiseOf(amount)), 0n);
  const items = answer.data?.items ?? [];
  const change = week && items.every((i) => i.before !== null) ? percentChange(sum(items.map((i) => i.sales)), sum(items.map((i) => i.before))) : null;
  return (
    <Frame
      name="days"
      title={title}
      aside={
        change !== null && !answer.stale && answer.error === null && (
          <span className={`inline-flex items-center gap-1.5 rounded-tag px-2 py-0.5 text-[13px] font-semibold ${change < 0 ? "bg-danger-bg text-danger" : "bg-success-bg text-success"}`}>
            {change < 0 ? <TrendingDown size={15} aria-hidden /> : <TrendingUp size={15} aria-hidden />}
            {change === 0 ? "Same as last week" : `${Math.abs(change)}% ${change < 0 ? "down" : "up"} on last week`}
          </span>
        )
      }
      answer={answer}
    >
      {({ items }) => {
        // A week or less is drawn for its shape, each day by its name.
        const few = unit === "day" && items.length <= 7;
        return (
          <Trend
            label={title}
            currency={currency}
            what={week ? "This week" : "Sales"}
            before={week ? "Last week" : before}
            bare={few}
            points={items.map((i) => ({
              key: i.from,
              short: few ? (i.from === today ? "Today" : shortWeekday(i.from)) : unit === "month" ? shortMonth(i.from) : shortDay(i.from),
              name: unit === "day" ? fullDay(i.from) : unit === "month" ? monthText(i.from) : `${shortDay(i.from)} to ${shortDay(i.to)}`,
              value: i.sales,
              before: i.before,
            }))}
          />
        );
      }}
    </Frame>
  );
}

// The shop's colour, a paler one and a dark grey; yellow is udhaar.
const WAY_COLOR = {
  cash: "var(--color-primary)",
  upi: "color-mix(in oklab, var(--color-primary) 45%, white)",
  card: "var(--color-chart-card)",
  udhaar: "var(--color-udhaar)",
  credit: "var(--color-chart-rest)",
  exchange: "var(--color-line)",
} as const;

function Paid({ asked }: Props) {
  const { currency } = useShop();
  const answer = useCard("paid", asked);
  if (answer.missing) return null;
  return (
    <Frame name="paid" title="How it was paid" answer={answer}>
      {({ bills, ways }) => {
        if (ways.length === 0) return <p className={empty}>Nothing was paid on bills.</p>;
        const parts = ways.map((w) => ({ key: w.method, name: METHOD[w.method], size: Number(w.amount), text: money(w.amount, currency), color: WAY_COLOR[w.method] }));
        return (
          <>
            <div className="flex flex-wrap items-center gap-x-5 gap-y-3 lg:gap-x-6">
              <Ring label="How it was paid" parts={parts} size={128}>
                <span className="num text-[23px] font-bold leading-6 text-ink">{countText(bills)}</span>
                <span className="text-sm text-ink-muted">{bills === 1 ? "bill" : "bills"}</span>
              </Ring>
              <PartList parts={parts} />
            </div>
            <p className={`${note} mt-2`}>As on the bills, GST included. What is paid later is not in it.</p>
          </>
        );
      }}
    </Frame>
  );
}

// A phone shows the first few, so that the cards under them are not far away.
const ON_PHONE = 5;

function Best({ asked }: Props) {
  const { currency } = useShop();
  const wide = useWide();
  return (
    <Frame name="best" title="Best sellers" answer={useCard("best", asked)}>
      {({ items }) => (
        <Ranked currency={currency} plain={wide} rows={(wide ? items : items.slice(0, ON_PHONE)).map((i) => ({ ...i, key: i.productId, label: i.name, qty: `${countText(i.qty)} ${i.unit}` }))} />
      )}
    </Frame>
  );
}

function Categories({ asked }: Props) {
  const { currency } = useShop();
  return (
    <Frame name="categories" title="Sales by category" answer={useCard("categories", asked)}>
      {({ items }) => {
        const rows = items.map((i) => ({ ...i, key: i.categoryId ?? i.name, label: i.name }));
        // What bills were rounded by is no category. It comes last, so the others keep their colours.
        const parts = rows.filter((r) => r.label !== "Round-off").map((r) => ({ key: r.key, name: r.name, size: Number(r.sales), text: money(r.sales, currency) }));
        const split = canSplit(parts);
        return (
          <div className="flex flex-wrap items-center gap-6">
            {split && <Ring label="Share of each category" parts={parts} />}
            <div className="min-w-0 flex-1 basis-72">
              <Ranked currency={currency} rows={rows} dots={split ? parts.length : 0} />
            </div>
          </div>
        );
      }}
    </Frame>
  );
}

/** The ways a bill was paid, as small icons at the left of its amount, each named for a screen reader. Udhaar is said only where some was owed. */
const WAY_ICON = { cash: Banknote, upi: Smartphone, card: CreditCard, udhaar: NotebookPen } as const;
function PaidBy({ ways, udhaar, wide = false }: { ways: (keyof typeof METHOD)[]; udhaar: string; wide?: boolean }) {
  const shown = ways.filter((way) => way !== "udhaar" || /[1-9]/.test(udhaar));
  if (shown.length === 0) return null;
  if (wide) {
    // On a wide screen: the icon with its word, several joined by a comma. Udhaar stands in warn colours.
    return (
      <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
        {shown.map((way, n) => {
          const Icon = way in WAY_ICON ? WAY_ICON[way as keyof typeof WAY_ICON] : null;
          return (
            <span key={way} className="inline-flex items-center gap-1">
              <span className={way === "udhaar" ? "inline-flex items-center gap-1 rounded-tag bg-warn-bg px-2 py-0.5 text-warn" : "inline-flex items-center gap-1 text-ink-muted"}>
                {Icon && <Icon size={14} aria-hidden />}
                {METHOD[way]}
              </span>
              {n < shown.length - 1 && <span className="text-ink-muted">,</span>}
            </span>
          );
        })}
      </span>
    );
  }
  return (
    <span className="flex items-center gap-1.5">
      {shown.map((way) => {
        const Icon = way in WAY_ICON ? WAY_ICON[way as keyof typeof WAY_ICON] : null;
        if (Icon === null) return null;
        return (
          <span key={way} className={way === "udhaar" ? "grid size-7 place-items-center rounded-full bg-warn-bg text-warn" : "grid size-7 place-items-center text-ink-muted"}>
            <Icon size={16} aria-hidden />
          </span>
        );
      })}
      <span className="sr-only">{`Paid by ${shown.map((way) => METHOD[way]).join(" and ")}`}</span>
    </span>
  );
}


function Bills({ asked }: Props) {
  const { me, currency } = useShop();
  const wide = useWide();
  const today = todayIn(me.shop.timezone);
  return (
    <Frame name="bills" title="Latest bills" link={{ href: "/bills", label: "All bills" }} answer={useCard("bills", asked)}>
      {({ items }) =>
        items.length === 0 ? (
          <p className={empty}>No bills yet.</p>
        ) : (
          <ul className="divide-y divide-line-soft">
            {(wide ? items : items.slice(0, ON_PHONE)).map((b) => wide ? (
              <li key={b.id} className="flex min-h-11 flex-wrap items-center gap-x-3 gap-y-1 py-2">
                <span className="font-semibold text-ink">{`Bill ${b.number}`}</span>
                <span className="min-w-0 text-ink-muted [overflow-wrap:anywhere]">{b.customerName || b.customerPhone || "No customer"}</span>
                {b.date !== today && <span className="text-sm text-ink-muted">{dayText(b.date)}</span>}
                {me.branches.length >= 2 && <span className="text-sm text-ink-muted">{b.branchName}</span>}
                <span className="ml-auto flex flex-wrap items-center justify-end gap-3">
                  <PaidBy ways={b.paidBy} udhaar={b.udhaar} wide />
                  {b.cancelled && <span className="rounded-tag bg-danger-bg px-2.5 py-0.5 text-sm font-medium text-danger">Cancelled</span>}
                  <span className={`num font-bold text-ink ${b.cancelled ? "line-through" : ""}`}>{money(b.total, currency)}</span>
                </span>
              </li>
            ) : (
              <li key={b.id} className="flex flex-wrap items-baseline justify-between gap-x-3 py-2">
                <span className={`flex-1 basis-40 text-[15px] font-medium text-ink ${name}`}>
                  {b.customerName || b.customerPhone || "No customer named"}
                  <span className="block text-sm font-normal text-ink-muted">
                    {[`Bill ${b.number}`, dayText(b.date), me.branches.length >= 2 ? b.branchName : ""].filter(Boolean).join(", ")}
                  </span>
                </span>
                <span className="ml-auto flex items-center gap-2.5">
                  <PaidBy ways={b.paidBy} udhaar={b.udhaar} />
                  <span className="text-right">
                    <span className={`num block text-base font-bold text-ink ${b.cancelled ? "line-through" : ""}`}>{money(b.total, currency)}</span>
                    {b.cancelled && <span className="rounded-tag bg-danger-bg px-2.5 py-0.5 text-sm font-medium text-danger">Cancelled</span>}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        )
      }
    </Frame>
  );
}

function Money({ lifted }: Props) {
  const { can, currency } = useShop();
  const banks = can("cashbook.bank");
  return (
    <Frame name="money" title={banks ? "Drawer and bank now" : "Drawer now"} link={{ href: "/cashbook", label: "Cash book" }} answer={lifted.money}>
      {(data) => (
        // Long branch and account names wrap; the shared line does not do that by itself.
        <dl className="[overflow-wrap:anywhere]">
          {data.drawers.map((d) => (
            <Figure key={d.branchId} label={data.drawers.length > 1 ? `Cash in drawer, ${d.branchName}` : "Cash in drawer"} value={d.balance === null ? "Not counted yet" : money(d.balance, currency)} />
          ))}
          {data.banks?.map((b) => <Figure key={b.id} label={b.name} value={money(b.balance, currency)} />)}
        </dl>
      )}
    </Frame>
  );
}

/** One amount with who it is owed by or to. */
function Owed({ amount, words, lines = [] }: { amount: string; words: string; lines?: string[] }) {
  return (
    <>
      <p className="num text-2xl font-bold text-ink [overflow-wrap:anywhere]">{amount}</p>
      {[words, ...lines].map((line) => (
        <p key={line} className={note}>
          {line}
        </p>
      ))}
    </>
  );
}

function Udhaar({ lifted }: Props) {
  const { currency } = useShop();
  return (
    <Frame name="udhaar" title="Udhaar now" link={{ href: "/customers", label: "Customers" }} answer={lifted.udhaar}>
      {({ customers, owed }) => <Owed amount={money(owed, currency)} words={udhaarWords(customers)} />}
    </Frame>
  );
}

function Dues({ asked }: Props) {
  const { can, currency } = useShop();
  const link = can("suppliers.view") ? { href: "/purchases?tab=suppliers&sort=overdue", label: "Suppliers" } : undefined;
  return (
    <Frame name="dues" title="Supplier dues now" link={link} answer={useCard("dues", asked)}>
      {(data) => (
        <Owed
          amount={money(data.owed, currency)}
          words={data.suppliers === 0 ? "No supplier is owed money." : `Owed to ${data.suppliers === 1 ? "1 supplier" : `${countText(data.suppliers)} suppliers`} by the whole shop.`}
          lines={[...(isZero(data.overdue) ? [] : [`${money(data.overdue, currency)} of it is overdue.`]), ...(data.final ? [] : ["Not final: some purchases have no final price yet."])]}
        />
      )}
    </Frame>
  );
}

const MARKS = [["present", "Present"], ["half", "Half day"], ["off", "Off"], ["holiday", "Holiday"], ["notMarked", "Not marked"]] as const;

function Attended({ parts }: { parts: Part[] }) {
  return (
    <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
      <Ring label="Attendance today" parts={parts}>
        <span className="num text-[28px] font-bold leading-8 text-ink">{countText(parts[0]!.size)}</span>
        <span className="text-[13px] text-ink-muted">present</span>
      </Ring>
      <PartList parts={parts} />
    </div>
  );
}

function AttendanceToday({ asked }: Props) {
  return (
    <Frame name="attendance" title="Attendance today" link={{ href: "/staff?tab=attendance", label: "Attendance" }} answer={useCard("attendance", asked)}>
      {(data) =>
        MARKS.every(([key]) => data[key] === 0) ? (
          <p className={empty}>There is no one to mark today.</p>
        ) : (
          <Attended parts={MARKS.map(([key, label]) => ({ key, name: label, size: data[key], text: countText(data[key]) }))} />
        )
      }
    </Frame>
  );
}

function Consumables({ asked }: Props) {
  const { currency } = useShop();
  return (
    <Frame name="consumables" title="Consumables" link={{ href: "/consumables", label: "Consumables" }} answer={useCard("consumables", asked)}>
      {({ low, out, used, usedWithoutCost }) => (
        <div className={`grid gap-2 ${used === undefined ? "grid-cols-2" : "grid-cols-2 sm:grid-cols-3"}`}>
          <Tile label="Low" value={countText(low)} />
          <Tile label="Out" value={countText(out)} />
          {used !== undefined && <Tile label="Used this month" value={money(used, currency)} under={[!!usedWithoutCost && usesWithoutCost(usedWithoutCost)]} />}
        </div>
      )}
    </Frame>
  );
}

function AssetsCard({ asked }: Props) {
  const answer = useCard("assets", asked);
  const open = (query: string) => inBranch(`/assets?${query}`, answer.asked.branch);
  return (
    <Frame name="assets" title="Assets" link={{ href: "/assets", label: "Assets" }} answer={answer}>
      {({ withPeople, away, serviceDue }) => (
        <div className="grid grid-cols-3 gap-2">
          <Tile label="With people" value={countText(withPeople)} href={open("state=person")} />
          <Tile label="Away for repair" value={countText(away)} href={open("state=repair")} />
          <Tile label="Service due" value={countText(serviceDue)} href={open("due=service")} />
        </div>
      )}
    </Frame>
  );
}

export const CARD_VIEWS: Record<Card, { title: string; View: (props: Props) => ReactNode }> = {
  figures: { title: "Sales and bills", View: Figures },
  earned: { title: "Really earned", View: Earned },
  attention: { title: "Needs attention", View: Attention },
  days: { title: "Sales by day", View: Days },
  paid: { title: "How it was paid", View: Paid },
  best: { title: "Best sellers", View: Best },
  categories: { title: "Sales by category", View: Categories },
  bills: { title: "Latest bills", View: Bills },
  money: { title: "Drawer and bank", View: Money },
  udhaar: { title: "Udhaar", View: Udhaar },
  dues: { title: "Supplier dues", View: Dues },
  attendance: { title: "Attendance today", View: AttendanceToday },
  consumables: { title: "Consumables", View: Consumables },
  assets: { title: "Assets", View: AssetsCard },
};
