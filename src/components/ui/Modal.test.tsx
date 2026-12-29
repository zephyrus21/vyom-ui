// @vitest-environment jsdom
import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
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

describe("the places of a dialog", () => {
  let view: ReturnType<typeof mount> | undefined;
  afterEach(() => {
    view?.unmount();
    view = undefined;
    vi.unstubAllGlobals();
    document.body.innerHTML = "";
  });

  const wide = () => vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} }));
  const escape = () => act(() => void document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })));
  const openerButton = () => {
    const opener = document.createElement("button");
    document.body.append(opener);
    opener.focus();
    return opener;
  };

  it.each(["window", "bill", "beside"] as const)("has its way back at the left on a phone, in a head that stays (%s)", (place) => {
    const onClose = vi.fn();
    view = mount(<Modal title="Pay" place={place} onClose={onClose}>x</Modal>);
    const back = document.querySelector<HTMLButtonElement>('[aria-label="Close"]')!;
    expect(back.className).toContain("max-lg:order-first");
    expect(back.querySelector("svg.lucide-arrow-left")!.getAttribute("class")).toContain("lg:hidden");
    expect(back.querySelector("svg.lucide-x")!.getAttribute("class")).toContain("max-lg:hidden");
    expect(back.parentElement!.className).toContain("max-lg:sticky");
    act(() => back.click());
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("is a modal dialog over the bill", () => {
    view = mount(<Modal title="Pay" place="bill" onClose={() => {}}>x</Modal>);
    expect(document.querySelector('[role="dialog"]')?.getAttribute("aria-modal")).toBe("true");
    expect(document.body.style.overflow).toBe("hidden");
  });

  it("is not closed by a press on the dimmed page over the bill, as a window is", () => {
    const onClose = vi.fn();
    view = mount(<Modal title="Pay" place="bill" onClose={onClose}>x</Modal>);
    act(() => (document.querySelector('[role="dialog"]')!.parentElement as HTMLElement).click());
    expect(onClose).not.toHaveBeenCalled();
    act(() => document.querySelector<HTMLButtonElement>('[aria-label="Close"]')!.click());
    escape();
    expect(onClose).toHaveBeenCalledTimes(2);
    view.unmount();
    view = mount(<Modal title="Ask" onClose={onClose}>x</Modal>);
    act(() => (document.querySelector('[role="dialog"]')!.parentElement as HTMLElement).click());
    expect(onClose).toHaveBeenCalledTimes(3);
  });

  it("is a modal dialog beside when the screen is not wide", () => {
    view = mount(<Modal title="Detail" place="beside" onClose={() => {}}>x</Modal>);
    expect(document.querySelector('[role="dialog"]')).not.toBeNull();
    expect(document.body.style.overflow).toBe("hidden");
  });

  it("is a region on a wide screen: focus on its heading, the page scrolls, Escape closes, focus goes back", () => {
    wide();
    const opener = openerButton();
    const onClose = vi.fn();
    view = mount(<Modal title="Detail" place="beside" onClose={onClose}><button type="button">Act</button></Modal>);
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(document.querySelector('[role="region"]')).not.toBeNull();
    expect(document.activeElement?.textContent).toBe("Detail");
    expect(document.body.style.overflow).toBe("");
    escape();
    expect(onClose).toHaveBeenCalledTimes(1);
    view.unmount();
    view = undefined;
    expect(document.activeElement).toBe(opener);
  });

  it("leaves focus on what was pressed outside when the region closes for it", () => {
    wide();
    openerButton();
    view = mount(<Modal title="Detail" place="beside" onClose={() => {}}>x</Modal>);
    const other = openerButton();
    view.unmount();
    view = undefined;
    expect(document.activeElement).toBe(other);
  });

  it("leaves Escape to a field of the page beside it", () => {
    wide();
    const onClose = vi.fn();
    view = mount(<Modal title="Detail" place="beside" onClose={onClose}><p>Text</p></Modal>);
    const search = document.createElement("input");
    document.body.append(search);
    const key = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
    act(() => void search.dispatchEvent(key));
    expect(onClose).not.toHaveBeenCalled();
    expect(key.defaultPrevented).toBe(false);
    search.remove();
  });

  it("ignores Escape while a dialog is open over it, and gets focus back from that dialog", () => {
    wide();
    const beside = vi.fn();
    const inner = vi.fn();
    const ui = (asking: boolean) => (
      <Modal title="Detail" place="beside" onClose={beside}>
        <button type="button">Cancel bill</button>
        {asking && <Modal title="Sure?" onClose={inner}>x</Modal>}
      </Modal>
    );
    view = mount(ui(false));
    const act2 = view.container.querySelector<HTMLButtonElement>('[role="region"] button:not([data-modal-close])')!;
    act2.focus();
    view.rerender(ui(true));
    escape();
    expect(inner).toHaveBeenCalledTimes(1);
    expect(beside).not.toHaveBeenCalled();
    view.rerender(ui(false));
    expect(document.activeElement).toBe(act2);
  });

  it("while busy, lays a clear layer over the page and keeps the keys in itself", () => {
    wide();
    const onClose = vi.fn();
    const ui = (busy: boolean) => <Modal title="Detail" place="beside" busy={busy} onClose={onClose}><button type="button">Save</button></Modal>;
    view = mount(ui(false));
    expect(document.querySelector("[data-busy-layer]")).toBeNull();
    view.rerender(ui(true));
    const layer = document.querySelector<HTMLElement>("[data-busy-layer]")!;
    expect(layer.className).toContain("fixed inset-0");
    act(() => layer.click());
    escape();
    expect(onClose).not.toHaveBeenCalled();
    openerButton();
    const tab = new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true });
    act(() => void document.dispatchEvent(tab));
    expect(tab.defaultPrevented).toBe(true);
  });

  it("closes only the upper of two dialogs on Escape, and leaves the page scrolling when both go at once", () => {
    const lower = vi.fn();
    const upper = vi.fn();
    view = mount(
      <Modal title="Detail" onClose={lower}>
        <Modal title="Sure?" onClose={upper}>x</Modal>
      </Modal>,
    );
    escape();
    expect([upper.mock.calls.length, lower.mock.calls.length]).toEqual([1, 0]);
    view.unmount();
    view = undefined;
    expect(document.body.style.overflow).toBe("");
  });
});
