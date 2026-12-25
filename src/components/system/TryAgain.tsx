"use client";

import { secondaryButton } from "@/components/feature/settings/Field.tsx";

// Reloads the current page in full. A Next Link to the same page keeps the layout that already rendered, so the error would stay.
export function TryAgain({ className = secondaryButton }: { className?: string }) {
  return (
    <button type="button" onClick={() => window.location.reload()} className={className}>
      Try again
    </button>
  );
}
