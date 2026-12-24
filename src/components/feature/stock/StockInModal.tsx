"use client";

import type { ComponentProps } from "react";
import { StockMovementModal } from "./StockMovementModal.tsx";

// Stock in: a delivery or an opening count. See StockMovementModal.
export function StockInModal(props: Omit<ComponentProps<typeof StockMovementModal>, "mode">) {
  return <StockMovementModal mode="in" {...props} />;
}
