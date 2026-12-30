"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Flashlight, Loader2, X } from "lucide-react";
import { primaryButton, secondaryButton } from "@/components/feature/settings/Field.tsx";
import { barcodeReader } from "@/lib/read-barcode.ts";

const LOOK_MS = 150;
// A barcode kept in sight counts once: it must be gone this long to count again. Each has its own time, for two in sight.
const GONE_MS = 1_200;
const NEEDS_HTTPS = "The camera opens only at a secure address, one that starts with https. Type the barcode in the box, or use a scanner.";

function whyNot(error: unknown): string {
  const name = error instanceof DOMException ? error.name : "";
  if (name === "NotAllowedError") return "Allow the camera for this site in the browser's settings, then try again.";
  if (name === "NotFoundError" || name === "OverconstrainedError") return "This device has no camera that can be used. Type the barcode in the box, or use a scanner.";
  if (name === "NotReadableError") return "Another app is using the camera. Close it, then try again.";
  return "The camera could not be started. Check the connection, then try again.";
}

type Torch = { getCapabilities?: () => { torch?: boolean }; applyConstraints?: (c: unknown) => Promise<void> };

/** The phone's camera over the whole screen. Each barcode it sees goes to `onScan`, and it stays open for the next.
 *  `children`: what came of the last one. `hint`: what to do, under the frame. */
export function CameraScan({ onScan, onClose, done, hint = "Keep scanning: each one goes on the bill", children }: { onScan: (code: string) => void; onClose: () => void; done: string; hint?: string; children?: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const [state, setState] = useState<"starting" | "on" | { error: string }>("starting");
  const [attempt, setAttempt] = useState(0);
  const [light, setLight] = useState<{ track: Torch; on: boolean } | null>(null);
  const scanned = useRef(onScan);
  useEffect(() => {
    scanned.current = onScan;
  });

  // The browser's own dialog keeps the focus in and what lies behind out of reach.
  useEffect(() => {
    const el = dialog.current!;
    const opener = document.activeElement;
    if (el.showModal) el.showModal();
    else el.setAttribute("open", "");
    return () => {
      el.close?.();
      if (opener instanceof HTMLElement) opener.focus({ preventScroll: true });
    };
  }, []);

  useEffect(() => {
    let live = true;
    let stream: MediaStream | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const letGo = () => stream?.getTracks().forEach((track) => track.stop());
    const start = async () => {
      if (!navigator.mediaDevices?.getUserMedia) return setState({ error: NEEDS_HTTPS });
      try {
        const reader = barcodeReader();
        reader.catch(() => {}); // said below, once it is waited for
        stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } } });
        if (!live) return letGo();
        const el = video.current!;
        el.srcObject = stream;
        await el.play();
        const read = await reader;
        if (!live) return;
        const track = stream.getVideoTracks()[0] as Torch | undefined;
        setLight(track?.getCapabilities?.().torch ? { track, on: false } : null);
        setState("on");
        const seen = new Map<string, number>();
        const look = async () => {
          // A picture that can't be read is a picture without a barcode.
          const code = (await read(el).catch(() => null))?.trim();
          if (!live) return;
          if (code) {
            const now = Date.now();
            const again = now - (seen.get(code) ?? -Infinity) < GONE_MS;
            seen.set(code, now);
            if (!again) {
              navigator.vibrate?.(60);
              scanned.current(code);
            }
          }
          timer = setTimeout(look, LOOK_MS);
        };
        void look();
      } catch (error) {
        letGo();
        if (live) setState({ error: whyNot(error) });
      }
    };
    void start();
    return () => {
      live = false;
      clearTimeout(timer);
      letGo();
    };
  }, [attempt]);

  const round = "press grid size-12 place-items-center rounded-[14px] bg-white/15";
  return (
    <dialog
      ref={dialog}
      role="dialog"
      aria-label="Scan barcodes"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      className="fixed inset-0 m-0 h-dvh max-h-none w-screen max-w-none overflow-hidden bg-deep text-white"
    >
      <video ref={video} muted playsInline aria-hidden className={`absolute inset-0 h-full w-full object-cover ${state === "on" ? "" : "invisible"}`} />
      <div className="relative flex h-full flex-col">
        <div className="on-dark flex items-center justify-between gap-3 bg-linear-to-b from-black/60 to-transparent p-4 pt-[max(16px,env(safe-area-inset-top))]">
          <button type="button" aria-label="Close the camera" onClick={onClose} className={round}>
            <X size={22} aria-hidden />
          </button>
          <h2 className="text-[19px] font-bold">Scan barcode</h2>
          {light ? (
            <button
              type="button"
              aria-label="Light"
              aria-pressed={light.on}
              onClick={() => {
                const on = !light.on;
                void light.track.applyConstraints?.({ advanced: [{ torch: on }] }).then(() => setLight({ ...light, on }), () => setLight(null));
              }}
              className={`${round} aria-pressed:bg-white aria-pressed:text-black`}
            >
              <Flashlight size={22} aria-hidden />
            </button>
          ) : (
            <span aria-hidden className="size-12" />
          )}
        </div>

        <div className="on-dark grid min-h-0 flex-1 place-content-center justify-items-center gap-5 p-6 text-center">
          {typeof state === "object" ? (
            <>
              <p role="alert" className="max-w-[34ch] text-[17px] font-medium">
                {state.error}
              </p>
              {state.error !== NEEDS_HTTPS && (
                <button
                  type="button"
                  onClick={() => {
                    setState("starting");
                    setAttempt((n) => n + 1);
                  }}
                  className={secondaryButton}
                >
                  Try again
                </button>
              )}
            </>
          ) : state === "starting" ? (
            <Loader2 size={30} className="animate-spin" role="img" aria-label="Starting the camera" />
          ) : (
            <>
              <div aria-hidden className="relative h-[min(220px,30dvh)] w-[min(270px,76vw)] rounded-[18px] shadow-[0_0_0_100vmax_rgb(0_0_0/0.45)]">
                {["top-0 left-0 rounded-tl-[18px] border-t-4 border-l-4", "top-0 right-0 rounded-tr-[18px] border-t-4 border-r-4", "bottom-0 left-0 rounded-bl-[18px] border-b-4 border-l-4", "bottom-0 right-0 rounded-br-[18px] border-r-4 border-b-4"].map((corner) => (
                  <i key={corner} className={`absolute size-11 border-glow ${corner}`} />
                ))}
                <i className="scan-line absolute inset-x-3.5 top-1/2 h-[3px] rounded-full bg-glow shadow-[0_0_18px_var(--color-glow)]" />
              </div>
              <p className="relative text-[15px] [text-shadow:0_1px_3px_black]">{hint}</p>
            </>
          )}
        </div>

        <div className="relative m-3 mb-[max(12px,env(safe-area-inset-bottom))] space-y-3 rounded-3xl bg-panel p-4 text-ink">
          <div className="max-h-[38dvh] overflow-y-auto empty:hidden">{children}</div>
          <button type="button" onClick={onClose} className={`${primaryButton} min-h-14 w-full`}>
            {done}
          </button>
        </div>
      </div>
    </dialog>
  );
}
