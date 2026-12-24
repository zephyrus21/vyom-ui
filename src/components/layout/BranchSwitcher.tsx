"use client";

import { useSession } from "@/components/system/SessionProvider.tsx";
import { useBranch } from "@/lib/branch-store.ts";

// Only shown to users with two or more branches; the Topbar decides that.
export function BranchSwitcher() {
  const { me } = useSession();
  const activeId = useBranch((state) => state.activeBranchId);

  return (
    <select
      aria-label="Branch"
      value={activeId ?? ""}
      onChange={(event) => useBranch.getState().setActive(me.shop.id, event.target.value)}
      className="h-11 max-w-[120px] lg:max-w-[170px] cursor-pointer truncate rounded-xl border border-line bg-panel py-2 pl-3 pr-8 text-[13px] font-semibold text-ink"
    >
      {me.branches.map((branch) => (
        <option key={branch.id} value={branch.id}>
          {branch.name}
        </option>
      ))}
    </select>
  );
}
