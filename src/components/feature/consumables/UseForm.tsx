"use client";

import type { ComponentProps } from "react";
import { StockMovementModal } from "@/components/feature/stock/StockMovementModal.tsx";

// Using up what is for own use: the stock forms' line, with who took it. See StockMovementModal.
export function UseForm(props: Omit<ComponentProps<typeof StockMovementModal>, "mode" | "note">) {
  return <StockMovementModal mode="use" {...props} />;
}
