import { create } from "zustand";
import { persist } from "zustand/middleware";

// The branch to use: the remembered one while the user is still assigned to it, else the first, else null.
export function pickBranch(branches: { id: string }[], remembered: string | null): string | null {
  if (remembered !== null && branches.some((branch) => branch.id === remembered)) return remembered;
  return branches[0]?.id ?? null;
}

interface BranchState {
  // The branch last picked in each shop, kept on this device. Keyed by shop id, so shops never share a choice.
  byShop: Record<string, string>;
  // The branch sent as X-Branch-Id. Not stored: the session sets it for the shop on screen.
  activeBranchId: string | null;
  setActive: (shopId: string, branchId: string | null) => void;
}

export const useBranch = create<BranchState>()(
  persist(
    (set) => ({
      byShop: {},
      activeBranchId: null,
      setActive: (shopId, branchId) =>
        set((state) => ({
          activeBranchId: branchId,
          byShop: branchId === null ? state.byShop : { ...state.byShop, [shopId]: branchId },
        })),
    }),
    { name: "vyom-branch", partialize: (state) => ({ byShop: state.byShop }) },
  ),
);
