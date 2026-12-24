// @vitest-environment jsdom
import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SessionProvider } from "@/components/system/SessionProvider.tsx";
import { makeReturn, type ReturnSpec } from "@/test/return-detail.ts";
import { apiError, button, json, makeMe, mount } from "@/test/dom.tsx";
import { ReturnView } from "./ReturnView.tsx";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

let mounted: ReturnType<typeof mount> | undefined;
afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
  vi.unstubAllGlobals();
});

async function open(spec: ReturnSpec = {}, o: { me?: ReturnType<typeof makeMe>; onOpenBill?: (id: string) => void; reply?: () => Response } = {}) {
  const note = makeReturn(spec);
  const fetchMock = vi.fn(async (_url: string) => (o.reply ? o.reply() : json(200, note)));
  vi.stubGlobal("fetch", fetchMock);
  const onClose = vi.fn();
  mounted = mount(
    <SessionProvider me={o.me ?? makeMe()}>
      <ReturnView returnId={note.id} onClose={onClose} onOpenBill={o.onOpenBill} />
    </SessionProvider>,
  );
  await act(async () => {});
  return { note, fetchMock, onClose };
}
const dialog = () => document.querySelector('[role="dialog"]')!;
// What is on the screen, not the hidden copy that Print takes.
const shown = () => [...dialog().querySelectorAll("[hidden]")].reduce((t, h) => t.replace(h.textContent!, ""), dialog().textContent!);

describe("ReturnView", () => {
  it("reads the return and shows its slip, with print and WhatsApp", async () => {
    const { note, fetchMock } = await open({ kind: "gst", customer: { id: null, name: "Meena", phone: "9876543210", gstin: "", address: "" } });
    expect(fetchMock.mock.calls[0]![0]).toBe(`/api/returns/${note.id}`);
    expect(dialog().textContent).toContain("Credit note MN/C2627/0001");
    expect(dialog().querySelector(".receipt")!.textContent).toContain("MN/2627/0042");
    expect(button(dialog(), "Print")).toBeTruthy();
    expect(dialog().querySelector("a")!.getAttribute("href")).toContain("https://wa.me/919876543210?text=");
  });

  it("is titled Return for a normal bill", async () => {
    await open();
    expect(dialog().textContent).toContain("Return MN/NC2627/0001");
    expect(dialog().textContent).not.toContain("Credit note");
  });

  it("tells staff, on screen only, that the tax of an old invoice can't be lowered, and what else only they need", async () => {
    const note = makeReturn({ kind: "gst", lateForGst: true, outsideRules: true, reason: "Gift, no date" });
    note.lines[0]!.stockProblem = "The product was deleted.";
    note.lines.push({ ...note.lines[0]!, lineNo: 2, name: "Lamp", stockProblem: null, sellable: false });
    await open({}, { reply: () => json(200, note) });
    for (const part of ["too old for its tax to be lowered", "Taken outside the return rules", "Reason: Gift, no date", "Item 1: nothing went back into stock. The product was deleted.", "Lamp: can't be sold again"]) {
      expect(shown()).toContain(part);
    }
    expect(dialog().querySelector("[hidden]")!.textContent).not.toMatch(/too old|Gift|outside|deleted|sold again/);
  });

  it("says nothing of that on an ordinary return", async () => {
    await open();
    expect(shown()).not.toMatch(/too old|outside|Reason|stock|sold again/);
  });

  it("opens the bill it came from, and the exchange's new bill, when asked to", async () => {
    const onOpenBill = vi.fn();
    const { note } = await open({ exchangeBill: { id: "44444444-4444-4444-8444-444444444444", number: "MN/N2627/0050" } }, { onOpenBill });
    await act(async () => button(dialog(), "Open bill MN/N2627/0042").click());
    await act(async () => button(dialog(), "Open bill MN/N2627/0050").click());
    expect(onOpenBill.mock.calls).toEqual([[note.billId], ["44444444-4444-4444-8444-444444444444"]]);
  });

  it("has no such buttons without a way to open a bill, and no Print without bill.print", async () => {
    await open({}, { me: makeMe({ role: "Staff", permissions: ["bill.return"] }) });
    expect(dialog().textContent).not.toContain("Open bill");
    expect(() => button(dialog(), "Print")).toThrow();
    expect(dialog().querySelector(".receipt")).not.toBeNull();
  });

  it("can be closed and tried again when it can't be read", async () => {
    let down = true;
    const { onClose } = await open({}, { reply: () => (down ? apiError(500, "INTERNAL", "Something went wrong. Please try again.") : json(200, makeReturn())) });
    expect(dialog().querySelector('[role="alert"]')!.textContent).toBe("Something went wrong. Please try again.");
    down = false;
    await act(async () => button(dialog(), "Try again").click());
    expect(dialog().querySelector(".receipt")).not.toBeNull();
    await act(async () => button(dialog(), "Close").click());
    expect(onClose).toHaveBeenCalled();
  });
});
