// The number of expenses waiting for approval, shown in the menu to those who can pay them.
import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { create } from "zustand";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { api } from "@/lib/api.ts";
import { useBranch } from "@/lib/branch-store.ts";
import type { CashHere } from "@/lib/cashbook.ts";
import { hasPermission } from "@/shared/permissions.ts";

export const useStore = create(() => ({ count: 0, stale: 0 }));

/** An expense was saved, paid or refused: the menu asks again. */
export const expensesChanged = () => useStore.setState((s) => ({ stale: s.stale + 1 }));

export const useWaiting = () => useStore((s) => s.count);

/** Keeps the number fresh: on another branch or screen, and after a change. Used once, by the side menu. */
export function useWaitingWatch(): void {
  const { me } = useSession();
  const branch = useBranch((s) => s.activeBranchId);
  const pathname = usePathname();
  const stale = useStore((s) => s.stale);
  const on = hasPermission(me.user, "expense.pay") && branch !== null;
  useEffect(() => {
    let newest = true;
    if (!on) useStore.setState({ count: 0 });
    else
      api<CashHere>("GET", "/cashbook/here").then(
        (here) => newest && useStore.setState({ count: here?.waitingExpenses ?? 0 }),
        // The number stays as it was.
        () => {},
      );
    return () => {
      newest = false;
    };
  }, [on, branch, pathname, stale]);
}
