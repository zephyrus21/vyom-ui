// @vitest-environment jsdom
import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SessionProvider } from "@/components/system/SessionProvider.tsx";
import { makeBill } from "@/test/bill-detail.ts";
import { button, makeMe, mount } from "@/test/dom.tsx";
import { printPaper, readPaper, savePaper } from "./print.ts";
import { PrintBar } from "./PrintBar.tsx";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

let mounted: ReturnType<typeof mount> | undefined;
afterEach(() => {
  window.dispatchEvent(new Event("afterprint"));
  mounted?.unmount();
  mounted = undefined;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  localStorage.clear();
  document.body.innerHTML = "";
});

const root = () => document.getElementById("print-root");
const css = () => [...document.head.querySelectorAll("style[data-print]")].map((s) => s.textContent).join();
const node = () => {
  const el = document.createElement("div");
  el.textContent = "slip";
  return el;
};

describe("printPaper", () => {
  it.each([[80, "size: 80mm"], [58, "size: 58mm"], ["a4", "size: A4"]] as const)("prints a copy at %s with one @page rule", (paper, size) => {
    const print = vi.fn(() => {
      expect(root()!.textContent).toBe("slip");
      expect(root()!.parentElement).toBe(document.body);
      expect(document.documentElement.dataset.printing).toBeDefined();
      expect(css()).toContain(size);
    });
    vi.stubGlobal("print", print);
    const el = node();
    printPaper(el, paper);
    expect(print).toHaveBeenCalledOnce();
    expect(el.isConnected).toBe(false);
  });

  it("never makes a thermal page wider than high", () => {
    vi.stubGlobal("print", vi.fn());
    printPaper(node(), 80);
    expect(css()).toMatch(/size: 80mm 8[1-9]mm/);
  });

  it("cleans up after printing or cancelling, and prints again", () => {
    const print = vi.fn();
    vi.stubGlobal("print", print);
    printPaper(node(), 80);
    window.dispatchEvent(new Event("afterprint"));
    expect(root()).toBeNull();
    expect(css()).toBe("");
    expect(document.documentElement.dataset.printing).toBeUndefined();
    printPaper(node(), 58);
    printPaper(node(), 58);
    expect(print).toHaveBeenCalledTimes(3);
    expect(document.querySelectorAll("#print-root")).toHaveLength(1);
    expect(document.head.querySelectorAll("style[data-print]")).toHaveLength(1);
  });

  it("on a phone keeps the page until the next touch, as the preview is made after print() returns", () => {
    vi.stubGlobal("print", vi.fn());
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    printPaper(node(), 80);
    window.dispatchEvent(new Event("afterprint"));
    expect(root()).not.toBeNull();
    window.dispatchEvent(new Event("pointerdown"));
    expect(root()).toBeNull();
  });
});

describe("the remembered paper", () => {
  it("is 80 at first, then what was chosen", () => {
    expect(readPaper()).toBe(80);
    savePaper("a4");
    expect(readPaper()).toBe("a4");
    savePaper(58);
    expect(readPaper()).toBe(58);
  });
  it("does not fail where storage is blocked", () => {
    vi.stubGlobal("localStorage", { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("blocked"); }, clear: () => {} });
    expect(readPaper()).toBe(80);
    expect(() => savePaper(58)).not.toThrow();
  });
});

describe("PrintBar", () => {
  const show = (me = makeMe()) => {
    mounted = mount(
      <SessionProvider me={me}>
        <PrintBar bill={makeBill({ customer: { id: null, name: "Meena", phone: "9876543210", gstin: "", address: "" } })} />
      </SessionProvider>,
    );
    return mounted.container;
  };

  it("is not there without bill.print", () => {
    const box = show(makeMe({ role: "Staff", permissions: ["bill.create"] }));
    expect(box.querySelector("button, a")).toBeNull();
    expect(box.textContent).not.toContain("Sharma");
  });

  it("prints the chosen size, remembers it, and opens WhatsApp only by a press on its link", () => {
    const print = vi.fn(() => expect(root()!.textContent).toContain("Sharma Stores"));
    const open = vi.fn();
    vi.stubGlobal("print", print);
    vi.stubGlobal("open", open);
    const box = show();
    act(() => button(box, "A4").click());
    expect(button(box, "A4").getAttribute("aria-pressed")).toBe("true");
    act(() => button(box, "Print").click());
    expect(print).toHaveBeenCalledOnce();
    expect(css()).toContain("size: A4");
    expect(root()!.querySelector("table")).not.toBeNull();
    expect(readPaper()).toBe("a4");
    const link = box.querySelector("a")!;
    expect(link.getAttribute("href")).toMatch(/^https:\/\/wa\.me\/919876543210\?text=/);
    expect(link.getAttribute("target")).toBe("_blank");
    expect(open).not.toHaveBeenCalled();
  });
});

describe("the paper's font", () => {
  it("is fetched as soon as a Print button shows, so the first print already has it", () => {
    const load = vi.fn(async () => []);
    Object.defineProperty(document, "fonts", { configurable: true, value: { load } });
    document.documentElement.style.setProperty("--font-figtree", "Figtree");
    mounted = mount(
      <SessionProvider me={makeMe()}>
        <PrintBar bill={makeBill()} />
      </SessionProvider>,
    );
    for (const weight of [400, 700, 800]) expect(load).toHaveBeenCalledWith(`${weight} 1em Figtree`, "A₹");
    document.documentElement.removeAttribute("style");
    delete (document as { fonts?: unknown }).fonts;
  });
});
