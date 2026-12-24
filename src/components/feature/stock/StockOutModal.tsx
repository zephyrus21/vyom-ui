"use client";

import type { ComponentProps } from "react";
import { StockMovementModal } from "./StockMovementModal.tsx";

// Stock out: a sale, a sample or a loss. See StockMovementModal.
export function StockOutModal(props: Omit<ComponentProps<typeof StockMovementModal>, "mode">) {
  return <StockMovementModal mode="out" {...props} />;
}
