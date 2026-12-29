"use client";

// The cards. Each asks for itself, so one that fails leaves the others standing.
import Link from "next/link";
import type { ReactNode } from "react";
import { ChevronRight } from "lucide-react";
import { Figure } from "@/components/feature/cashbook/Figure.tsx";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { canSplit, PartList, Ring, Steps, Trend, type Part } from "@/components/ui/charts.tsx";
import { useBranch } from "@/lib/branch-store.ts";
import { dayText, money } from "@/lib/receipt-text.ts";
import { AWAY_LONG_DAYS } from "@/shared/asset-rules.ts";
import type { Card, DashboardResponse } from "@/shared/dashboard-schemas.ts";
import { hasPermission, type PermissionKey } from "@/shared/permissions.ts";
import { todayIn } from "@/shared/stock-rules.ts";
import { Frame } from "./Card.tsx";
import { Ranked } from "./Ranked.tsx";
import { useCard, type Asked } from "./useCard.ts";
import { allBranches, beforeWords, countCompared, countText, dayBefore, fullDay, isZero, moneyCompared, monthText, negated, paiseOf, periodWords, shortDay, shortMonth } from "./words.ts";
import { usesWithoutCost } from "@/lib/stock-form.ts";

type Props = { asked: Asked };

function useShop() {
  const { me } = useSession();
  const can = (key: PermissionKey) => hasPermission(me.user, key);
  return { me, can, currency: me.shop.currency };
}

const note = "text-sm text-ink-muted [overflow-wrap:anywhere]";
const empty = "text-[15px] font-medium text-ink";
const name = "min-w-0 [overflow-wrap:anywhere]";

function Tile({ label, value, under = [], href }: { label: string; value: string; under?: (string | false)[]; href?: string }) {
  const box = "flex min-w-0 flex-col rounded-[18px] bg-surface p-3";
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
    <Link href={href} className={`${box} hover:bg-ink/5`}>
      {inside}
    </Link>
  ) : (
    <div className={box}>{inside}</div>
  );
}

function Figures({ asked }: Props) {
  const { me, can, currency } = useShop();
  const answer = useCard("figures", asked);
  const today = todayIn(me.shop.timezone);
  const { period, branch } = answer.asked;
  const where = me.branches.length < 2 ? "" : (me.branches.find((b) => b.id === branch)?.name ?? allBranches(me.user.role));
  const words = periodWords(period, today);
  const title = where ? `${where}, ${words}` : words.charAt(0).toUpperCase() + words.slice(1);
  return (
    <Frame name="figures" title={title} plain answer={answer}>
      {(data) => {
        const { before, profit } = data;
        const was = beforeWords(period, today);
        // A profit of 0 from no known cost at all is no profit to show.
        const unknown = profit && isZero(profit.knownSales) && !isZero(profit.unknownSales);
        // A missing cost, now or before, would read as a change in profit. The API leaves before.profit out for "before".
        const profitBefore = profit && isZero(profit.unknownSales) ? before?.profit : undefined;
        return (
          <div className="space-y-2">
            <div className={`grid grid-cols-2 gap-2 lg:gap-3 ${profit ? "lg:grid-cols-4" : "lg:grid-cols-3"}`}>
              <Tile label="Sales" value={money(data.sales, currency)} under={[before !== null && moneyCompared(data.sales, before.sales, currency), "Without the GST charged"]} />
              <Tile label="Bills" value={countText(data.bills)} under={[before !== null && countCompared(data.bills, before.bills), "Without cancelled bills"]} />
              <Tile label="Items sold" value={countText(data.items)} under={[before !== null && countCompared(data.items, before.items)]} />
              {profit && (
                <Tile
                  label="Profit on goods"
                  value={unknown ? "Not known" : money(profit.profit, currency)}
                  under={[profitBefore !== undefined && moneyCompared(profit.profit, profitBefore, currency)]}
                />
              )}
            </div>
            <p className={note}>{before === null ? `Nothing to compare with: nothing was sold ${was.when}.` : `Compared with ${was.what}.`}</p>
            {profit && !isZero(profit.knownSales) && (
              <p className={note}>{`Sales with a known cost ${money(profit.knownSales, currency)}, less their cost ${money(profit.cost, currency)}.`}</p>
            )}
            {profit && !isZero(profit.notFinal) && (
              <p className={note}>{`${money(profit.notFinal, currency)} of that cost is not final: a delivery has not come or has no price yet.`}</p>
            )}
            {profit && !isZero(profit.unknownSales) && (
              <p className="flex flex-wrap items-center gap-x-3 text-sm font-medium text-ink">
                <span className="min-w-0 [overflow-wrap:anywhere]">{`${money(profit.unknownSales, currency)} of sales have no known cost, so the profit leaves them out.`}</span>
                {can("reports.view") && (
                  <Link href={`/reports?${new URLSearchParams({ report: "profit-product", period: period.kind, from: period.from, to: period.to, ...(branch && { branch }) })}`} className="inline-flex min-h-11 items-center font-semibold text-primary-ink underline underline-offset-4">
                    See products
                  </Link>
                )}
              </p>
            )}
          </div>
        );
      }}
    </Frame>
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

type Line = DashboardResponse<"attention">["lines"][number];
/** Each kind of line: what it says, and where it leads for whoever has the right to that page. */
const LINES: Record<Line["kind"], { one: string; many: (n: string) => string; href: string; right: PermissionKey }> = {
  low_stock: { one: "1 product is low or out", many: (n) => `${n} products are low or out`, href: "/stock?status=low", right: "stock.view" },
  expiry: { one: "1 product has stock that has expired or expires soon", many: (n) => `${n} products have stock that has expired or expires soon`, href: "/stock?status=expiring", right: "stock.view" },
  expenses_waiting: { one: "1 expense waits for approval", many: (n) => `${n} expenses wait for approval`, href: "/expenses?state=waiting", right: "expense.view" },
  purchases_unpriced: { one: "1 purchase has no prices yet", many: (n) => `${n} purchases have no prices yet`, href: "/purchases?state=prices_missing", right: "suppliers.view" },
  supplier_overdue: { one: "1 supplier bill is overdue", many: (n) => `${n} supplier bills are overdue`, href: "/purchases?tab=suppliers&sort=overdue", right: "suppliers.view" },
  attendance: { one: "1 person's attendance is not marked today", many: (n) => `${n} people's attendance is not marked today`, href: "/staff?tab=attendance", right: "attendance.view" },
  drawer: { one: "The cash drawer has not been counted for more than a day", many: () => "Cash drawers have not been counted for more than a day", href: "/cashbook", right: "cashbook.close" },
  consumablesLow: { one: "1 consumable is running low", many: (n) => `${n} consumables are running low`, href: "/consumables?status=low", right: "consumables.view" },
  consumablesOut: { one: "1 consumable is out", many: (n) => `${n} consumables are out`, href: "/consumables?status=out", right: "consumables.view" },
  serviceDue: { one: "1 asset is due for service", many: (n) => `${n} assets are due for service`, href: "/assets?due=service", right: "assets.view" },
  warrantyEnds: { one: "1 asset has a warranty that ends soon", many: (n) => `${n} assets have a warranty that ends soon`, href: "/assets?due=warranty", right: "assets.view" },
  awayLong: {
    one: `1 asset has been away for repair for more than ${AWAY_LONG_DAYS} days`,
    many: (n) => `${n} assets have been away for repair for more than ${AWAY_LONG_DAYS} days`,
    href: "/assets?due=away",
    right: "assets.view",
  },
};

// The asset register shows every branch: its address is told which one the count is of.
const inBranch = (href: string, branch: string | null) => (branch && href.startsWith("/assets") ? `${href}&branch=${branch}` : href);

function Attention({ asked }: Props) {
  const { me, can } = useShop();
  const answer = useCard("attention", asked);
  return (
    <Frame name="attention" title="Needs attention" answer={answer}>
      {({ lines }) =>
        lines.length === 0 ? (
          <p className={empty}>Nothing needs your attention.</p>
        ) : (
          <ul className="divide-y divide-line-soft">
            {lines.map((line) => {
              const { one, many, href, right } = LINES[line.kind];
              const where = me.branches.length < 2 ? null : (line.branchName ?? "Whole shop");
              const row = "flex min-h-12 items-center gap-3 py-2 text-[15px] font-medium text-ink";
              const words = (
                <span className={`flex-1 ${name}`}>
                  {line.count === 1 ? one : many(countText(line.count))}
                  {where && <span className="block text-sm font-normal text-ink-muted">{where}</span>}
                </span>
              );
              return (
                <li key={`${line.kind} ${line.branchId}`}>
                  {can(right) ? (
                    <Link
                      href={inBranch(href, line.branchId)}
                      // The page shows one branch: the line's.
                      onClick={() => line.branchId && useBranch.getState().setActive(me.shop.id, line.branchId)}
                      className={`${row} rounded-lg -outline-offset-2 hover:bg-ink/5`}
                    >
                      {words}
                      <ChevronRight size={18} aria-hidden className="shrink-0 text-ink-muted" />
                    </Link>
                  ) : (
                    <span className={row}>{words}</span>
                  )}
                </li>
              );
            })}
          </ul>
        )
      }
    </Frame>
  );
}

const BY = { day: "day", week: "week", month: "month" } as const;

function Days({ asked }: Props) {
  const { me, currency } = useShop();
  // One day is a point and no line: the week up to it is shown instead.
  const { from, to } = asked.period;
  const answer = useCard("days", from === to ? { ...asked, period: { kind: "other", from: dayBefore(to, 6), to } } : asked);
  const unit = answer.data?.unit ?? "day";
  const { period } = answer.asked;
  const title = from === to ? `Sales, 7 days to ${shortDay(period.to)}` : `Sales by ${BY[unit]}`;
  const { what } = beforeWords(period, todayIn(me.shop.timezone));
  return (
    <Frame name="days" title={title} answer={answer}>
      {({ items }) => (
        <Trend
          label={title}
          currency={currency}
          what="Sales"
          before={what.charAt(0).toUpperCase() + what.slice(1)}
          points={items.map((i) => ({
            key: i.from,
            short: unit === "month" ? shortMonth(i.from) : shortDay(i.from),
            name: unit === "day" ? fullDay(i.from) : unit === "month" ? monthText(i.from) : `${shortDay(i.from)} to ${shortDay(i.to)}`,
            value: i.sales,
            before: i.before,
          }))}
        />
      )}
    </Frame>
  );
}

function Best({ asked }: Props) {
  const { currency } = useShop();
  return (
    <Frame name="best" title="Best sellers" answer={useCard("best", asked)}>
      {({ items }) => (
        <Ranked currency={currency} rows={items.map((i) => ({ ...i, key: i.productId, label: i.name, qty: `${countText(i.qty)} ${i.unit}` }))} />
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

function Bills({ asked }: Props) {
  const { me, currency } = useShop();
  return (
    <Frame name="bills" title="Latest bills" link={{ href: "/bills", label: "All bills" }} answer={useCard("bills", asked)}>
      {({ items }) =>
        items.length === 0 ? (
          <p className={empty}>No bills yet.</p>
        ) : (
          <ul className="divide-y divide-line-soft">
            {items.map((b) => (
              <li key={b.id} className="flex flex-wrap items-baseline justify-between gap-x-3 py-2">
                <span className={`flex-1 basis-40 text-[15px] font-medium text-ink ${name}`}>
                  {b.customerName || b.customerPhone || "No customer named"}
                  <span className="block text-sm font-normal text-ink-muted">
                    {[`Bill ${b.number}`, dayText(b.date), me.branches.length >= 2 ? b.branchName : ""].filter(Boolean).join(", ")}
                  </span>
                </span>
                <span className="ml-auto text-right">
                  <span className={`num block text-base font-bold text-ink ${b.cancelled ? "line-through" : ""}`}>{money(b.total, currency)}</span>
                  {b.cancelled && <span className="rounded-full bg-danger-bg px-2.5 py-0.5 text-sm font-medium text-danger">Cancelled</span>}
                </span>
              </li>
            ))}
          </ul>
        )
      }
    </Frame>
  );
}

function Money({ asked }: Props) {
  const { can, currency } = useShop();
  const banks = can("cashbook.bank");
  return (
    <Frame name="money" title={banks ? "Drawer and bank now" : "Drawer now"} link={{ href: "/cashbook", label: "Cash book" }} answer={useCard("money", asked)}>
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

function Udhaar({ asked }: Props) {
  const { currency } = useShop();
  return (
    <Frame name="udhaar" title="Udhaar now" link={{ href: "/customers", label: "Customers" }} answer={useCard("udhaar", asked)}>
      {({ customers, owed }) => (
        <Owed amount={money(owed, currency)} words={customers === 0 ? "No customer owes udhaar." : `Owed by ${customers === 1 ? "1 customer" : `${countText(customers)} customers`}, in the whole shop.`} />
      )}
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
