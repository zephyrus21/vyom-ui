import { create } from "zustand";

export type ToastVariant = "info" | "success" | "error";

interface UIState {
  message: string | null;
  variant: ToastVariant;
  // Bumped on every toast, so a repeated message restarts its timer.
  nonce: number;
  show: (message: string, variant: ToastVariant) => void;
  clear: () => void;
}

export const useUIStore = create<UIState>()((set) => ({
  message: null,
  variant: "info",
  nonce: 0,
  show: (message, variant) => set((state) => ({ message, variant, nonce: state.nonce + 1 })),
  clear: () => set({ message: null }),
}));

export const toast = (message: string, variant: ToastVariant = "info") => useUIStore.getState().show(message, variant);
