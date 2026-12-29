"use client";

import { useSession } from "@/components/system/SessionProvider.tsx";
import { useBranch } from "@/lib/branch-store.ts";

// Only shown to users with two or more branches; the Topbar decides that. `ink`: on the white part of the top bar.
export function BranchSwitcher({ ink = false }: { ink?: boolean }) {
  const { me } = useSession();
  const activeId = useBranch((state) => state.activeBranchId);

  return (
    <select
      aria-label="Branch"
      value={activeId ?? ""}
      onChange={(event) => useBranch.getState().setActive(me.shop.id, event.target.value)}
      className={`on-frame appearance-auto bg-none h-11 max-w-[170px] lg:max-w-[120px] cursor-pointer truncate rounded-full border-0 bg-transparent px-2 text-[15px] font-medium text-on-primary hover:bg-on-primary/15 xl:max-w-[170px] [&>option]:bg-panel [&>option]:text-ink ${ink ? "lg:text-ink lg:hover:bg-ink/5" : ""}`}
    >
      {me.branches.map((branch) => (
        <option key={branch.id} value={branch.id}>
          {branch.name}
        </option>
      ))}
    </select>
  );
}
