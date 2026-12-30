"use client";

// What needs someone: each line with its icon, what it is about and the word for what to do. On the dashboard, and behind
// the bell of a phone.
import Link from "next/link";
import { useEffect, useState } from "react";
import { Armchair, CalendarCheck, Clock, Loader2, NotebookPen, Package, PackageOpen, Receipt, ShieldCheck, Tag, Truck, Wallet, Wrench, type LucideIcon } from "lucide-react";
import { RetryNotice } from "@/components/feature/stock/RetryNotice.tsx";
import { lineHover } from "@/components/ui/Row.tsx";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { api, messageOf } from "@/lib/api.ts";
import { useBranch } from "@/lib/branch-store.ts";
import { money } from "@/lib/receipt-text.ts";
import { AWAY_LONG_DAYS } from "@/shared/asset-rules.ts";
import type { DashboardResponse } from "@/shared/dashboard-schemas.ts";
import { hasPermission, type Access, type PermissionKey } from "@/shared/permissions.ts";
import { todayIn } from "@/shared/stock-rules.ts";
import { countText } from "./words.ts";

/** Without a right to any of its lines "Needs you" could only claim what it cannot know. */
export function mayNeed(who: Access): boolean {
  const can = (key: PermissionKey) => hasPermission(who, key);
  return can("stock.view") || can("consumables.view") || can("assets.view") || can("expense.view") || can("attendance.view") || can("cashbook.close") || can("suppliers.financial") || (can("suppliers.view") && can("items.cost")) || can("customers.view");
}

type Line = DashboardResponse<"attention">["lines"][number];
/** Each kind of line: what it says, its icon and the word for what to do, and where it leads for whoever has the right to that page. */
const LINES: Record<Line["kind"], { one: string; many: (n: string) => string; href: string; right: PermissionKey; icon: LucideIcon; word: string }> = {
  low_stock: { one: "1 product is low or out", many: (n) => `${n} products are low or out`, href: "/stock?status=low", right: "stock.view", icon: Package, word: "Order" },
  expiry: { one: "1 product has stock that has expired or expires soon", many: (n) => `${n} products have stock that has expired or expires soon`, href: "/stock?status=expiring", right: "stock.view", icon: Clock, word: "See" },
  expenses_waiting: { one: "1 expense waits for approval", many: (n) => `${n} expenses wait for approval`, href: "/expenses?state=waiting", right: "expense.view", icon: Receipt, word: "Approve" },
  purchases_unpriced: { one: "1 purchase has no prices yet", many: (n) => `${n} purchases have no prices yet`, href: "/purchases?state=prices_missing", right: "suppliers.view", icon: Tag, word: "Add prices" },
  supplier_overdue: { one: "1 supplier bill is overdue", many: (n) => `${n} supplier bills are overdue`, href: "/purchases?tab=suppliers&sort=overdue", right: "suppliers.view", icon: Truck, word: "Pay" },
  attendance: { one: "1 person's attendance is not marked today", many: (n) => `${n} people's attendance is not marked today`, href: "/staff?tab=attendance", right: "attendance.view", icon: CalendarCheck, word: "Mark" },
  drawer: { one: "The cash drawer is not counted", many: () => "Cash drawers are not counted", href: "/cashbook", right: "cashbook.close", icon: Wallet, word: "Count" },
  consumablesLow: { one: "1 consumable is running low", many: (n) => `${n} consumables are running low`, href: "/consumables?status=low", right: "consumables.view", icon: PackageOpen, word: "See" },
  consumablesOut: { one: "1 consumable is out", many: (n) => `${n} consumables are out`, href: "/consumables?status=out", right: "consumables.view", icon: PackageOpen, word: "See" },
  serviceDue: { one: "1 asset is due for service", many: (n) => `${n} assets are due for service`, href: "/assets?due=service", right: "assets.view", icon: Wrench, word: "See" },
  warrantyEnds: { one: "1 asset has a warranty that ends soon", many: (n) => `${n} assets have a warranty that ends soon`, href: "/assets?due=warranty", right: "assets.view", icon: ShieldCheck, word: "See" },
  awayLong: {
    one: `1 asset has been away for repair for more than ${AWAY_LONG_DAYS} days`,
    many: (n) => `${n} assets have been away for repair for more than ${AWAY_LONG_DAYS} days`,
    href: "/assets?due=away",
    right: "assets.view",
    icon: Armchair,
    word: "See",
  },
};

// The asset register shows every branch: its address is told which one the count is of.
export const inBranch = (href: string, branch: string | null) => (branch && href.startsWith("/assets") ? `${href}&branch=${branch}` : href);

/** One thing to do: its icon, what it is, what it is about, where it is, the word that leads there, and the page it opens. */
type Todo = { key: string; icon: LucideIcon; title: string; detail: string | null; where: string | null; word: string | null; href: string | null; branch: string | null };

/** What a line is about, in its second line: only what the person may know. */
function detailOf(line: Line, currency: string, can: (key: PermissionKey) => boolean): string | null {
  if (line.kind === "low_stock" && line.names?.length) {
    const more = line.count - line.names.length;
    return `${line.names.join(", ")}${more > 0 ? ` and ${countText(more)} more` : ""}`;
  }
  if (line.kind === "drawer") return line.amount && can("cashbook.view") ? `Should hold ${money(line.amount, currency)}` : "For more than a day";
  if (line.kind === "supplier_overdue" && line.amount && can("suppliers.financial")) return `${money(line.amount, currency)} to pay`;
  return null;
}

/** The lines that the person may know of, in the server's order; who owes most comes last. */
export function useTodos(data: DashboardResponse<"attention"> | null): Todo[] {
  const { me } = useSession();
  const { currency } = me.shop;
  const can = (key: PermissionKey) => hasPermission(me.user, key);
  if (data === null) return [];
  const todos: Todo[] = data.lines.map((line) => {
    const { one, many, href, right, icon, word } = LINES[line.kind];
    const allowed = can(right);
    return {
      key: `${line.kind} ${line.branchId}`,
      icon,
      title: line.count === 1 ? one : many(countText(line.count)),
      detail: allowed ? detailOf(line, currency, can) : null,
      where: me.branches.length < 2 ? null : (line.branchName ?? "Whole shop"),
      word: allowed ? word : null,
      href: allowed ? inBranch(href, line.branchId) : null,
      branch: line.branchId,
    };
  });
  const { owing } = data;
  if (owing && can("customers.view"))
    todos.push({ key: "owing", icon: NotebookPen, title: `${owing.name} owes ${money(owing.amount, currency)}`, detail: `Oldest is ${owing.days} days old`, where: null, word: "Remind", href: `/customers?id=${owing.customerId}`, branch: null });
  return todos;
}

export function TodoList({ todos, onOpen }: { todos: Todo[]; onOpen?: () => void }) {
  const { me } = useSession();
  if (todos.length === 0) return <p className="text-[15px] font-medium text-ink">Nothing needs you.</p>;
  return (
    <ul className="divide-y divide-line-soft">
      {todos.map(({ key, icon: Icon, title, detail, where, word, href, branch }) => {
        const content = (
          <>
            <span aria-hidden className="grid size-11 shrink-0 place-items-center rounded-[13px] bg-tint text-primary-ink">
              <Icon size={21} />
            </span>
            <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
              <span className="block leading-snug font-semibold text-ink">{title}</span>
              {[detail, where].map((line) => line && (
                <span key={line} className="block text-sm text-ink-muted">
                  {line}
                </span>
              ))}
            </span>
            {word && <span className="shrink-0 font-semibold text-primary-ink">{word}</span>}
          </>
        );
        const row = "flex min-h-16 items-center gap-3 py-2.5 -outline-offset-2";
        return (
          <li key={key}>
            {href ? (
              <Link
                href={href}
                onClick={() => {
                  // The page shows one branch: the line's.
                  if (branch) useBranch.getState().setActive(me.shop.id, branch);
                  onOpen?.();
                }}
                className={`${row} ${lineHover}`}
              >
                {content}
              </Link>
            ) : (
              <div className={row}>{content}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** The same, asked for as it opens: what the bell shows. */
export function TodosNow({ onOpen }: { onOpen: () => void }) {
  const { me } = useSession();
  const [data, setData] = useState<DashboardResponse<"attention"> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const today = todayIn(me.shop.timezone);
  useEffect(() => {
    let live = true;
    api<DashboardResponse<"attention">>("GET", `/dashboard/attention?from=${today}&to=${today}`).then(
      (answer) => live && (setData(answer), setError(null)),
      (failed: unknown) => live && setError(messageOf(failed)),
    );
    return () => {
      live = false;
    };
  }, [today, attempt]);
  const todos = useTodos(data);
  if (error !== null) return <RetryNotice message={error} onRetry={() => setAttempt((n) => n + 1)} />;
  return data === null ? <Loader2 size={20} className="animate-spin text-ink-muted" role="img" aria-label="Loading" /> : <TodoList todos={todos} onOpen={onOpen} />;
}
