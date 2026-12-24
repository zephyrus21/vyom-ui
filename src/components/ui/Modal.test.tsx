// @vitest-environment jsdom
import { act } from "react";
import { describe, expect, it } from "vitest";
import { mount } from "@/test/dom.tsx";
import { Modal } from "./Modal.tsx";

describe("Modal", () => {
  it("keeps Tab inside the dialog when every button is disabled during a save", () => {
    const { unmount } = mount(
      <Modal title="Busy" onClose={() => {}} busy>
        <button type="button" disabled>Save</button>
      </Modal>,
    );
    const tab = new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true });
    act(() => {
      document.dispatchEvent(tab);
    });
    expect(tab.defaultPrevented).toBe(true);
    expect(document.querySelector('[role="dialog"]')!.contains(document.activeElement)).toBe(true);
    unmount();
  });
});
