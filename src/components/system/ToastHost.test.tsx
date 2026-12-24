// @vitest-environment jsdom
import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mount } from "@/test/dom.tsx";
import { toast, useUIStore } from "@/lib/ui-store.ts";
import { ToastHost } from "./ToastHost.tsx";

afterEach(() => {
  vi.useRealTimers();
  useUIStore.setState({ message: null });
});

describe("ToastHost", () => {
  it("keeps an error message for 6 seconds", () => {
    vi.useFakeTimers();
    const m = mount(<ToastHost />);
    act(() => toast("Something failed", "error"));
    act(() => vi.advanceTimersByTime(3000));
    expect(document.body.textContent).toContain("Something failed");
    act(() => vi.advanceTimersByTime(3100));
    expect(document.body.textContent).not.toContain("Something failed");
    m.unmount();
  });

  it("clears other messages after 2.6 seconds", () => {
    vi.useFakeTimers();
    const m = mount(<ToastHost />);
    act(() => toast("Saved", "success"));
    act(() => vi.advanceTimersByTime(2700));
    expect(document.body.textContent).not.toContain("Saved");
    m.unmount();
  });
});
