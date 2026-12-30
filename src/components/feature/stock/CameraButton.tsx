"use client";

import { useState } from "react";
import { ScanBarcode } from "lucide-react";
import { CameraScan } from "@/components/feature/billing/CameraScan.tsx";

/** At the right end of a box that takes a barcode (its parent is `relative`, the box has `pr-14`): the camera, for one barcode. */
export function CameraButton({ onCode }: { onCode: (code: string) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" aria-label="Scan with the camera" onClick={(e) => (e.currentTarget.focus(), setOpen(true))} className="absolute inset-y-0 right-0.5 z-[1] my-auto grid size-11 place-items-center rounded-control text-ink-muted hover:text-ink">
        <ScanBarcode size={22} aria-hidden />
      </button>
      {open && (
        <CameraScan
          hint="Hold the barcode inside the frame"
          done="Cancel"
          onClose={() => setOpen(false)}
          onScan={(code) => {
            setOpen(false);
            onCode(code);
          }}
        />
      )}
    </>
  );
}
