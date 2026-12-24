"use client";

import type { ReactNode } from "react";
import { usePathname } from "next/navigation";
import { useSession } from "./SessionProvider.tsx";

// Decided from the client session, so the notice appears or clears after a refresh, not only on the next server render.
// Settings still renders below the notice, so a person without a branch can change their password. Every other page
// shows only the notice, so a branch page never mounts (and never calls the API) without a branch.
export function BranchGate({ children }: { children: ReactNode }) {
  const { me } = useSession();
  const pathname = usePathname();
  // The notice's slot stays in the tree (empty when there is a branch), so the page keeps its state when a branch is given.
  const hasBranch = me.branches.length > 0 || me.user.role === "Owner";
  const notice = (
    <p role="status" className="mb-5 rounded-[20px] border border-line bg-panel p-6 text-[15px] font-semibold text-ink">
      You have not been assigned to a branch. Please contact the shop owner.
    </p>
  );
  if (!hasBranch && pathname !== "/settings") return notice;
  return (
    <>
      {!hasBranch && notice}
      {children}
    </>
  );
}
