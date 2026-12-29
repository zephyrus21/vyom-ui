// @vitest-environment jsdom
import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useUIStore } from "@/lib/ui-store.ts";
import { button, field, typeInto } from "@/test/dom.tsx";
import { C, counted, routes, server } from "@/test/consumables.tsx";
import { down, renderStock, settle } from "@/test/stock.tsx";
import { CountForm } from "./CountForm.tsx";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }), usePathname: () => "/consumables" }));

let unmount: (() => void) | undefined;
afterEach(() => {
  unmount?.();
  unmount = undefined;
  vi.unstubAllGlobals();
});

const bags = counted({ variantId: C.bagV, productId: C.bag, name: "Carry bag", barcode: null, unitName: "box", pieceName: "pcs", packSize: "100", packs: "3", loose: "10" });
const mop = counted({ variantId: "00000000-0000-4000-8000-000000000999", name: "Mop", barcode: null, packs: "2" });

async function open(extra = {}, items = [counted(), bags, mop]) {
  const onClose = vi.fn();
  const onSaved = vi.fn();
  const api = server(routes({ "GET /consumables/count": Response.json({ items }), ...extra }));
  vi.stubGlobal("fetch", api.fetchMock);
  unmount = renderStock(<CountForm onClose={onClose} onSaved={onSaved} />).unmount;
  await settle();
  return { ...api, onClose, onSaved };
}
const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]')!;
const box = (label: string) => document.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!;
const type = (label: string, value: string) => act(() => typeInto(box(label), value));
const click = async (text: string) => {
  act(() => button(dialog(), text).click());
  await settle();
};
const posted = (sent: { method: string; body?: Record<string, unknown> }[]) => sent.filter((s) => s.method === "POST").map((s) => s.body!);

describe("counting", () => {
  it("shows the difference while typing, and sends only what was counted", async () => {
    const answer = Response.json({ lines: [{ variantId: C.rollV, state: "saved" }, { variantId: C.bagV, state: "same" }] });
    const { sent, onClose, onSaved } = await open({ "POST /consumables/count": answer });
    type("Counted pcs of Till roll", "17");
    expect(dialog().textContent).toContain("3 pcs less");
    type("Counted pcs of Till roll", "22");
    expect(dialog().textContent).toContain("2 pcs more");
    type("Counted box of Carry bag", "3");
    type("Counted pcs of Carry bag", "10");
    expect(dialog().textContent).toContain("As expected");
    await click("Save count");
    expect(posted(sent)[0]!.lines).toEqual([
      { variantId: C.rollV, seen: { packs: "20", loose: "0" }, found: { packs: "22", loose: "0" } },
      { variantId: C.bagV, seen: { packs: "3", loose: "10" }, found: { packs: "3", loose: "10" } },
    ]);
    expect(onSaved).toHaveBeenCalled();
    expect(onClose).toHaveBeenCalled();
  });

  it("asks for both boxes of packs when both are expected, so loose pieces aren't used up unseen", async () => {
    const { sent } = await open();
    type("Counted box of Carry bag", "3");
    await click("Save count");
    expect(posted(sent)).toHaveLength(0);
    expect(dialog().textContent).toContain("Enter the pcs too, 0 if there are none.");
  });

  it("keeps a line that changed meanwhile open, with the new figure", async () => {
    let reads = 0;
    const { onClose } = await open({
      "GET /consumables/count": () => Response.json({ items: reads++ === 0 ? [counted(), mop] : [counted({ packs: "19" }), mop] }),
      "POST /consumables/count": Response.json({ lines: [{ variantId: C.rollV, state: "changed" }, { variantId: mop.variantId, state: "saved" }] }),
    });
    type("Counted pcs of Till roll", "18");
    type("Counted pcs of Mop", "1");
    await click("Save count");
    expect(onClose).not.toHaveBeenCalled();
    expect(dialog().textContent).toContain("1 saved, 1 changed meanwhile");
    expect(box("Counted pcs of Till roll").value).toBe("18");
    expect(box("Counted pcs of Mop").value).toBe("");
    expect(dialog().textContent).toContain("Expected 19 pcs");
    expect(dialog().textContent).toContain("1 pcs less");
  });

  it("says so when a changed item is no longer on the list", async () => {
    let reads = 0;
    await open({
      "GET /consumables/count": () => Response.json({ items: reads++ === 0 ? [counted(), mop] : [mop] }),
      "POST /consumables/count": Response.json({ lines: [{ variantId: C.rollV, state: "changed" }] }),
    });
    type("Counted pcs of Till roll", "18");
    await click("Save count");
    expect(dialog().textContent).toContain("Till roll is no longer on this list, so its count was not saved.");
  });

  it("sends the same key again after a lost connection, and can be closed", async () => {
    let tries = 0;
    const { sent, onClose } = await open({
      "POST /consumables/count": () => (tries++ === 0 ? down() : Response.json({ lines: [{ variantId: C.rollV, state: "saved" }] })),
    });
    type("Counted pcs of Till roll", "18");
    await click("Save count");
    expect(dialog().textContent).toContain("The connection dropped");
    await click("Try again");
    const [first, second] = posted(sent);
    expect(second).toEqual(first);
    expect(onClose).toHaveBeenCalled();
  });

  it("asks before it is closed with counts typed", async () => {
    const { onClose } = await open();
    await click("Cancel");
    expect(onClose).toHaveBeenCalledTimes(1);
    type("Counted pcs of Till roll", "18");
    await click("Cancel");
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(dialog().textContent).toContain("Close without saving?");
  });
});

describe("counting more than 200 items", () => {
  const many = Array.from({ length: 201 }, (_, i) => counted({ variantId: `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`, name: `Item ${i}`, barcode: null }));
  const states = (body: unknown, changed: number[] = []) => Response.json({ lines: (body as { lines: { variantId: string }[] }).lines.map((l, i) => ({ variantId: l.variantId, state: changed.includes(i) ? "changed" : "saved" })) });
  const all = () => many.forEach((m) => type(`Counted pcs of ${m.name}`, "19"));
  const lines = (body: Record<string, unknown>) => (body.lines as unknown[]).length;

  it("sends the first 200, keeps the rest typed, and sends those next under a new key", async () => {
    const { sent, onClose } = await open({ "POST /consumables/count": (init: RequestInit) => states(JSON.parse(init.body as string)) }, many);
    all();
    await click("Save count");
    expect(lines(posted(sent)[0]!)).toBe(200);
    expect(dialog().textContent).toContain("200 saved, 1 still to save. Press Save count again.");
    expect(box("Counted pcs of Item 200").value).toBe("19");
    expect(box("Counted pcs of Item 0").value).toBe("");
    await click("Save count");
    const [first, second] = posted(sent);
    expect(lines(second!)).toBe(1);
    expect(second!.requestKey).not.toBe(first!.requestKey);
    expect(onClose).toHaveBeenCalled();
  });

  it("keeps a changed line of the first batch too", async () => {
    const { sent } = await open({ "POST /consumables/count": (init: RequestInit) => states(JSON.parse(init.body as string), [0]) }, many);
    all();
    await click("Save count");
    expect(dialog().textContent).toContain("199 saved, 1 changed meanwhile, 1 still to save. Check the new figure and save again.");
    expect(box("Counted pcs of Item 0").value).toBe("19");
    expect(box("Counted pcs of Item 200").value).toBe("19");
    await click("Save count");
    expect(lines(posted(sent)[1]!)).toBe(2);
  });

  it("says on closing after a lost answer that the counts not sent yet will be dropped", async () => {
    await open({ "POST /consumables/count": () => down() }, many);
    all();
    await click("Save count");
    await click("Close");
    expect(dialog().textContent).toContain("Your last save may have gone through.");
    expect(dialog().textContent).toContain("1 count not sent yet will be dropped.");
  });

  it("counts an item typed again once", async () => {
    const { sent } = await open({ "POST /consumables/count": (init: RequestInit) => states(JSON.parse(init.body as string)) }, many);
    all();
    await click("Save count");
    type("Counted pcs of Item 0", "18");
    await click("Save count");
    expect(lines(posted(sent)[1]!)).toBe(2);
    expect(useUIStore.getState().message).toBe("Count saved for 201 items.");
  });

  it("repeats the same batch with its key after a lost answer", async () => {
    let tries = 0;
    const { sent } = await open({ "POST /consumables/count": (init: RequestInit) => (tries++ === 0 ? down() : states(JSON.parse(init.body as string))) }, many);
    all();
    await click("Save count");
    await click("Try again");
    const [first, second] = posted(sent);
    expect(second).toEqual(first);
    expect(dialog().textContent).toContain("200 saved, 1 still to save.");
  });
});

describe("an item that is gone", () => {
  it("leaves what is typed, so there is nothing left to lose", async () => {
    let reads = 0;
    const { onClose } = await open({
      "GET /consumables/count": () => Response.json({ items: reads++ === 0 ? [counted(), mop] : [mop] }),
      "POST /consumables/count": Response.json({ lines: [{ variantId: C.rollV, state: "changed" }] }),
    });
    type("Counted pcs of Till roll", "18");
    await click("Save count");
    expect(dialog().textContent).toContain("Till roll is no longer on this list, so its count was not saved.");
    expect(button(dialog(), "Save count").getAttribute("aria-disabled")).toBe("true");
    await click("Cancel");
    expect(onClose).toHaveBeenCalled();
  });
});
