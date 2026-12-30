// @vitest-environment jsdom
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { button, mount } from "@/test/dom.tsx";
import { CameraScan } from "./CameraScan.tsx";

const seen = vi.hoisted(() => ({ code: null as string | null }));
vi.mock("@/lib/read-barcode.ts", () => ({ barcodeReader: async () => async () => seen.code }));

let view: ReturnType<typeof mount> | undefined;
const stop = vi.fn();
const camera = (answer: () => Promise<unknown>) => vi.stubGlobal("navigator", { ...navigator, vibrate: vi.fn(), mediaDevices: { getUserMedia: vi.fn(answer) } });
const works = () => camera(async () => ({ getTracks: () => [{ stop }], getVideoTracks: () => [{ getCapabilities: () => ({}) }] }));
beforeEach(() => {
  vi.useFakeTimers();
  seen.code = null;
  stop.mockClear();
  vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
});
afterEach(() => {
  view?.unmount();
  view = undefined;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});
const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
async function open() {
  const onScan = vi.fn();
  const onClose = vi.fn();
  view = mount(<CameraScan onScan={onScan} onClose={onClose} done="Done" />);
  await pass(50);
  return { onScan, onClose };
}

describe("the camera", () => {
  it("scans what it sees once, and again only after it was out of sight", async () => {
    works();
    const { onScan } = await open();
    seen.code = "8901234567890";
    await pass(3000);
    expect(onScan.mock.calls).toEqual([["8901234567890"]]);
    seen.code = null;
    await pass(2000);
    seen.code = "8901234567890";
    await pass(500);
    expect(onScan).toHaveBeenCalledTimes(2);
    seen.code = "8900000000001";
    await pass(500);
    expect(onScan).toHaveBeenLastCalledWith("8900000000001");
  });

  it("counts each of two barcodes in sight once, though it sees now the one and now the other", async () => {
    works();
    const { onScan } = await open();
    for (let i = 0; i < 12; i++) {
      seen.code = i % 2 === 0 ? "8901234567890" : "8900000000001";
      await pass(150);
    }
    expect(onScan.mock.calls.map(([code]) => code).sort()).toEqual(["8900000000001", "8901234567890"]);
  });

  it("gives the focus back to what opened it", async () => {
    works();
    const opener = document.createElement("button");
    document.body.append(opener);
    opener.focus();
    await open();
    act(() => button(document.body, "Done").focus());
    view!.unmount();
    view = undefined;
    expect(document.activeElement).toBe(opener);
    opener.remove();
  });

  it("is let go when it is closed", async () => {
    works();
    const { onClose } = await open();
    act(() => button(document.body, "Done").click());
    expect(onClose).toHaveBeenCalledTimes(1);
    view!.unmount();
    view = undefined;
    expect(stop).toHaveBeenCalled();
  });

  it("is let go also when it opens only after the screen was closed", async () => {
    let give = (_: unknown) => {};
    camera(() => new Promise((resolve) => (give = resolve)));
    await open();
    view!.unmount();
    view = undefined;
    give({ getTracks: () => [{ stop }], getVideoTracks: () => [] });
    await vi.advanceTimersByTimeAsync(10);
    expect(stop).toHaveBeenCalled();
  });

  it("says what to do when it was refused, and tries again", async () => {
    let refuse = true;
    camera(async () => {
      if (refuse) throw new DOMException("no", "NotAllowedError");
      return { getTracks: () => [{ stop }], getVideoTracks: () => [] };
    });
    await open();
    expect(document.querySelector('[role="alert"]')!.textContent).toContain("Allow the camera");
    refuse = false;
    act(() => button(document.body, "Try again").click());
    await pass(50);
    expect(document.querySelector('[role="alert"]')).toBeNull();
  });

  it("says that it needs https where the browser offers no camera", async () => {
    vi.stubGlobal("navigator", { userAgent: "x" });
    await open();
    expect(document.querySelector('[role="alert"]')!.textContent).toContain("https");
  });
});
