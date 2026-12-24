// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { button, mount } from "@/test/dom.tsx";
import { TryAgain } from "./TryAgain.tsx";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("TryAgain", () => {
  it("reloads the current page in full, so the layout is rendered again", () => {
    const reload = vi.fn();
    vi.stubGlobal("location", { ...window.location, reload });
    const m = mount(<TryAgain />);
    button(m.container, "Try again").click();
    expect(reload).toHaveBeenCalledTimes(1);
    m.unmount();
  });
});
