"use client";

// Reloads the current page in full. A Next Link to the same page keeps the layout that already rendered, so the error would stay.
export function TryAgain({ className = "inline-flex min-h-11 items-center justify-center rounded-xl border border-primary px-4 py-2.5 text-[14px] font-bold text-ink" }: { className?: string }) {
  return (
    <button type="button" onClick={() => window.location.reload()} className={className}>
      Try again
    </button>
  );
}
