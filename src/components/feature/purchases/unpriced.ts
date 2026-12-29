// The number of this branch's purchases that still miss a price, shown in the menu to those who can enter prices.
import { useEffect } from "react";
import type { z } from "zod";
import { create } from "zustand";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { api } from "@/lib/api.ts";
import { useBranch } from "@/lib/branch-store.ts";
import { hasPermission } from "@/shared/permissions.ts";
import type { unpricedResponse } from "@/shared/purchase-schemas.ts";

export const useUnpricedStore = create(() => ({ of: null as string | null, count: 0, stale: 0 }));

/** A purchase was saved, changed or cancelled: the menu asks again. */
export const purchasesChanged = () => useUnpricedStore.setState((s) => ({ stale: s.stale + 1 }));

export function useUnpriced(): number {
  const branch = useBranch((s) => s.activeBranchId);
  return useUnpricedStore((s) => (s.of === branch ? s.count : 0));
}

/** Loads it when the app opens, the branch changes and after a change. No polling. Used once, by the side menu. */
export function useUnpricedWatch(): void {
  const { me } = useSession();
  const branch = useBranch((s) => s.activeBranchId);
  const stale = useUnpricedStore((s) => s.stale);
  const on = branch !== null && hasPermission(me.user, "items.cost") && hasPermission(me.user, "suppliers.view");
  useEffect(() => {
    let newest = true;
    const put = (count: number) => newest && useUnpricedStore.setState({ of: branch, count });
    if (!on) put(0);
    else
      api<z.infer<typeof unpricedResponse>>("GET", "/purchases/unpriced").then(
        (found) => put(found?.count ?? 0),
        () => put(0),
      );
    return () => {
      newest = false;
    };
  }, [on, branch, stale]);
}
