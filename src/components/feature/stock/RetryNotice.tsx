"use client";

import { secondaryButton } from "@/components/feature/settings/Field.tsx";

// A failed load: its message, and Try again.
export function RetryNotice({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="mb-4 flex flex-wrap items-center gap-3">
      <p role="alert" className="text-[14px] font-semibold text-ink">
        {message}
      </p>
      <button type="button" onClick={onRetry} className={secondaryButton}>
        Try again
      </button>
    </div>
  );
}
