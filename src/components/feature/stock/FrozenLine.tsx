"use client";

import { primaryButton, secondaryButton } from "@/components/feature/settings/Field.tsx";

export const LOST = "The connection dropped, so this may or may not have been saved. Press Try again. It won't be counted twice.";
export const LOST_CLOSE = "Your last save may have gone through. Close and check the stock before you enter it again.";

// The line after a lost answer or a busy one: Try again sends the same request, and Close asks before it closes the form.
export function FrozenLine({
  frozen,
  busy,
  lostAsk,
  close,
  keepOpen,
  retry,
  closeAfterLost,
  closeWarning = LOST_CLOSE,
}: {
  frozen: string | null;
  busy: boolean;
  lostAsk: boolean;
  close: () => void;
  keepOpen: () => void;
  retry: () => void;
  closeAfterLost: () => void;
  closeWarning?: string;
}) {
  if (frozen === null) return null;
  return (
    <>
      <div className="space-y-3 rounded-xl border border-danger bg-danger-bg px-3.5 py-2.5">
        <p role="alert" className="text-[14px] font-semibold text-ink">
          {frozen}
        </p>
        <div className="flex flex-wrap gap-2.5">
          <button autoFocus type="button" aria-disabled={busy} onClick={retry} className={secondaryButton}>
            Try again
          </button>
          {/* Hidden, not removed, while the question is open: Keep open gives it the focus back. */}
          <button type="button" hidden={lostAsk} onClick={close} className={secondaryButton}>
            Close
          </button>
        </div>
      </div>
      {lostAsk && (
        <div className="space-y-3 rounded-xl border border-line bg-surface p-3.5">
          <p role="alert" className="text-[14px] font-semibold text-ink">
            {closeWarning}
          </p>
          <div className="flex gap-2.5">
            <button autoFocus type="button" onClick={keepOpen} className={`${secondaryButton} flex-1`}>
              Keep open
            </button>
            <button type="button" onClick={closeAfterLost} className={`${primaryButton} flex-1`}>
              Close
            </button>
          </div>
        </div>
      )}
    </>
  );
}
