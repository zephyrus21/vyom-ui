// @vitest-environment jsdom
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SessionProvider } from "@/components/system/SessionProvider.tsx";
import { useBranch } from "@/lib/branch-store.ts";
import type { Me } from "@/shared/schemas.ts";
import { B1, B2, apiError, button, json, makeMe, mount } from "@/test/dom.tsx";
import { ImportModal } from "./ImportModal.tsx";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }), usePathname: () => "/stock" }));

const PREVIEW = { products: 2, variants: 3, newCategories: ["Snacks"], detailLabels: ["Colour"], errors: [], moreErrors: 0, openingRows: 1 };
const RESULT = { products: 2, variants: 3 };
const TEMPLATE = "Name,Unit,Sell price\r\nSample item,pcs,100\r\n";
const OWNER = () => makeMe({ role: "Owner" });
const csv = (text: string, name = "products.csv") => new File([text], name, { type: "text/csv" });
const KEY = /key=([0-9a-f-]{36})/;

type Handler = (url: URL, init: RequestInit) => Response | Promise<Response>;

// Serves the import routes. Any call without a handler throws, so a stray request fails the test.
function fakeApi(routes: Record<string, Handler>) {
  return vi.fn(async (url: string, init: RequestInit = {}) => {
    const u = new URL(url, "http://localhost");
    const key = `${init.method ?? "GET"} ${u.pathname}`;
    const route = routes[key];
    if (!route) throw new Error(`unexpected call ${key}`);
    return route(u, init);
  });
}

const callsTo = (fetchMock: ReturnType<typeof fakeApi>, path: string) =>
  fetchMock.mock.calls
    .filter(([url]) => new URL(url as string, "http://localhost").pathname === path)
    .map(([url, init]) => ({ url: url as string, init: init as RequestInit }));
const keysSent = (fetchMock: ReturnType<typeof fakeApi>) =>
  callsTo(fetchMock, "/api/products/import").map((call) => KEY.exec(call.url)?.[1]);

function deferred<T>() {
  let resolve: (value: T) => void = () => {};
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

const settle = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

let mounted: ReturnType<typeof mount> | undefined;
beforeEach(() => {
  act(() => useBranch.getState().setActive(OWNER().shop.id, B1));
  // jsdom has no scrolling; the modal scrolls the status line into view when sending starts.
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  act(() => useBranch.getState().setActive(OWNER().shop.id, B1));
});

function renderImport(me: Me = OWNER()) {
  const onDone = vi.fn();
  const onClose = vi.fn();
  mounted = mount(
    <SessionProvider me={me}>
      <ImportModal onClose={onClose} onDone={onDone} />
    </SessionProvider>,
  );
  return { c: mounted.container, onDone, onClose };
}

const fileInput = (c: ParentNode) => c.querySelector<HTMLInputElement>('input[type="file"]');
const text = (c: ParentNode) => c.querySelector('[role="dialog"]')?.textContent ?? "";
const importButton = (c: ParentNode) => button(c, "Import");
const isOff = (el: HTMLElement) => el.getAttribute("aria-disabled") === "true";

async function choose(c: ParentNode, file: File) {
  const input = fileInput(c)!;
  Object.defineProperty(input, "files", { value: [file], configurable: true });
  act(() => {
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await settle();
}

const problems = (n: number, last?: string) =>
  Array.from({ length: n }, (_, i) => ({ row: i + 2, message: `Name is missing.` })).map((p, i) =>
    last !== undefined && i === n - 1 ? { row: p.row, message: last } : p,
  );

describe("ImportModal: template and file size", () => {
  it("saves the template under a sensible name", async () => {
    const fetchMock = fakeApi({
      "GET /api/products/import/template": () => new Response(TEMPLATE, { status: 200, headers: { "content-type": "text/csv" } }),
    });
    vi.stubGlobal("fetch", fetchMock);
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: vi.fn(() => "blob:template"), revokeObjectURL: vi.fn() }));
    const saved: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      saved.push(this.download);
    });
    const { c } = renderImport();
    await settle();
    button(c, "Download the template").click();
    await settle();
    expect(saved).toEqual(["product-import-template.csv"]);
    expect(fetchMock.mock.calls[0][0]).toBe("/api/products/import/template");
  });

  it("shows the API's message instead of saving an error as a file", async () => {
    vi.stubGlobal(
      "fetch",
      fakeApi({ "GET /api/products/import/template": () => apiError(403, "FORBIDDEN", "You can't add products here.") }),
    );
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    const { c } = renderImport();
    button(c, "Download the template").click();
    await settle();
    expect(click).not.toHaveBeenCalled();
    expect(c.querySelector('[role="alert"]')?.textContent).toContain("You can't add products here.");
  });

  it("refuses a file above 1,000,000 bytes before anything is sent", async () => {
    const fetchMock = fakeApi({});
    vi.stubGlobal("fetch", fetchMock);
    const { c } = renderImport();
    await choose(c, new File([new Uint8Array(1_000_001)], "big.csv", { type: "text/csv" }));
    expect(fetchMock).not.toHaveBeenCalled();
    expect(c.querySelector('[role="alert"]')?.textContent).toContain("1.1 MB");
    expect(c.querySelector('[role="alert"]')?.textContent).toContain("The limit is 1 MB");
  });

  it("accepts a file of exactly 1,000,000 bytes", async () => {
    const fetchMock = fakeApi({ "POST /api/products/import/preview": () => json(200, PREVIEW) });
    vi.stubGlobal("fetch", fetchMock);
    const { c } = renderImport();
    await choose(c, new File([new Uint8Array(1_000_000)], "edge.csv", { type: "text/csv" }));
    expect(callsTo(fetchMock, "/api/products/import/preview")).toHaveLength(1);
    expect(c.querySelector('[role="alert"]')).toBeNull();
  });
});

describe("ImportModal: the file and its preview", () => {
  it("reads the file once and sends the same bytes for the preview and the import", async () => {
    const first = new TextEncoder().encode("Name,Unit,Sell price\nTea,pcs,10\n");
    const later = new TextEncoder().encode("Name,Unit,Sell price\nEDITED,pcs,99\n");
    const file = csv("");
    const arrayBuffer = vi.fn().mockResolvedValueOnce(first.buffer).mockResolvedValueOnce(later.buffer);
    Object.defineProperty(file, "arrayBuffer", { value: arrayBuffer });
    const fetchMock = fakeApi({
      "POST /api/products/import/preview": () => json(200, PREVIEW),
      "POST /api/products/import": () => json(201, RESULT),
    });
    vi.stubGlobal("fetch", fetchMock);
    const { c } = renderImport();
    await choose(c, file);
    button(c, "Import").click();
    await settle();
    expect(arrayBuffer).toHaveBeenCalledTimes(1);
    const sent = [callsTo(fetchMock, "/api/products/import/preview")[0], callsTo(fetchMock, "/api/products/import")[0]];
    for (const call of sent) expect(new Uint8Array(await (call.init.body as Blob).arrayBuffer())).toEqual(new Uint8Array(first.buffer));
    expect((sent[1].init.headers as Record<string, string>)["content-type"]).toBe("text/csv");
  });

  it("shows the counts, new categories, extra details and the branch for opening stock", async () => {
    vi.stubGlobal("fetch", fakeApi({ "POST /api/products/import/preview": () => json(200, PREVIEW) }));
    const { c } = renderImport();
    await choose(c, csv("x"));
    expect(text(c)).toContain("2 products");
    expect(text(c)).toContain("3 rows");
    expect(text(c)).toContain("Snacks");
    expect(text(c)).toContain("Colour");
    expect(text(c)).toContain("mistyped");
    expect(text(c)).toContain("Opening stock goes to Main.");
    expect(importButton(c).getAttribute("aria-disabled")).toBe("false");
  });

  it("does not say where opening stock goes when the person cannot add stock", async () => {
    const me = makeMe({ role: "Staff", permissions: ["items.create"], branches: [{ id: B1, name: "Main", code: "MN", isOpen: true }] });
    vi.stubGlobal("fetch", fakeApi({ "POST /api/products/import/preview": () => json(200, PREVIEW) }));
    const { c } = renderImport(me);
    await choose(c, csv("x"));
    expect(text(c)).toContain("2 products");
    expect(text(c)).not.toContain("Opening stock goes to");
  });

  it("says where opening stock goes to someone who may bring in only what is for own use", async () => {
    const me = makeMe({ role: "Staff", permissions: ["consumables.create", "consumables.issue"], branches: [{ id: B1, name: "Main", code: "MN", isOpen: true }] });
    vi.stubGlobal("fetch", fakeApi({ "POST /api/products/import/preview": () => json(200, PREVIEW) }));
    const { c } = renderImport(me);
    await choose(c, csv("x"));
    expect(text(c)).toContain("Opening stock goes to Main.");
  });

  it("uses singular words for one product and one row", async () => {
    vi.stubGlobal(
      "fetch",
      fakeApi({ "POST /api/products/import/preview": () => json(200, { ...PREVIEW, products: 1, variants: 1, newCategories: [], detailLabels: [], openingRows: 0 }) }),
    );
    const { c } = renderImport();
    await choose(c, csv("x"));
    expect(text(c)).toContain("1 product,");
    expect(text(c)).toContain("1 product, 1 row");
    expect(text(c)).not.toContain("1 products");
    expect(text(c)).not.toContain("1 rows");
  });

  it("does not offer an import of nothing for a file with headings only", async () => {
    const fetchMock = fakeApi({
      "POST /api/products/import/preview": () =>
        json(200, { products: 0, variants: 0, newCategories: [], detailLabels: [], errors: [{ row: 1, message: "This file has no products." }], moreErrors: 0, openingRows: 0 }),
    });
    vi.stubGlobal("fetch", fetchMock);
    const { c } = renderImport();
    await choose(c, csv("Name,Unit,Sell price\n"));
    expect(text(c)).toContain("This file has no products.");
    expect(isOff(importButton(c))).toBe(true);
    button(c, "Import").click();
    await settle();
    expect(callsTo(fetchMock, "/api/products/import")).toHaveLength(0);
  });

  it("keeps Import off when the preview counts no products, even with no problems listed", async () => {
    const fetchMock = fakeApi({
      "POST /api/products/import/preview": () => json(200, { products: 0, variants: 0, newCategories: [], detailLabels: [], errors: [], moreErrors: 0, openingRows: 0 }),
    });
    vi.stubGlobal("fetch", fetchMock);
    const { c } = renderImport();
    await choose(c, csv("x"));
    expect(isOff(importButton(c))).toBe(true);
    button(c, "Import").click();
    await settle();
    expect(callsTo(fetchMock, "/api/products/import")).toHaveLength(0);
  });

  it("lists every problem with its row, and keeps Import off while there are any", async () => {
    vi.stubGlobal(
      "fetch",
      fakeApi({
        "POST /api/products/import/preview": () => json(200, { ...PREVIEW, errors: [{ row: 2, message: "Sell price is missing." }, { row: 5, message: "Unit is unknown." }] }),
      }),
    );
    const { c } = renderImport();
    await choose(c, csv("x"));
    expect(text(c)).toContain("Row 2: Sell price is missing.");
    expect(text(c)).toContain("Row 5: Unit is unknown.");
    expect(text(c)).toContain("2 problems to fix.");
    expect(isOff(importButton(c))).toBe(true);
    expect(button(c, "Choose another file")).toBeTruthy();
  });

  it("names no branch when the file has no opening stock", async () => {
    vi.stubGlobal("fetch", fakeApi({ "POST /api/products/import/preview": () => json(200, { ...PREVIEW, openingRows: 0 }) }));
    const { c } = renderImport();
    await choose(c, csv("x"));
    expect(text(c)).toContain("2 products, 3 rows");
    expect(text(c)).not.toContain("Opening stock goes to");
  });

  it("clears the file input on click, so the same file is read again", async () => {
    vi.stubGlobal("fetch", fakeApi({ "POST /api/products/import/preview": () => json(200, PREVIEW) }));
    const { c } = renderImport();
    await choose(c, csv("x"));
    const input = fileInput(c)!;
    const clear = vi.spyOn(input, "value", "set");
    input.click();
    expect(clear).toHaveBeenCalledWith("");
  });

  it("offers Try again for a preview that failed on the server", async () => {
    vi.stubGlobal("fetch", fakeApi({ "POST /api/products/import/preview": () => apiError(500, "INTERNAL", "Something went wrong.") }));
    const { c } = renderImport();
    await choose(c, csv("x"));
    expect(button(c, "Try again")).toBeTruthy();
  });

  it("shows at most the 200 problems the API sends, in a list that scrolls inside the dialog", async () => {
    const list = problems(200);
    vi.stubGlobal("fetch", fakeApi({ "POST /api/products/import/preview": () => json(200, { ...PREVIEW, errors: list, moreErrors: 57 }) }));
    const { c } = renderImport();
    await choose(c, csv("x"));
    const region = c.querySelector<HTMLElement>('[role="region"]')!;
    expect(region.querySelectorAll("li")).toHaveLength(200);
    expect(region.className).toContain("overflow-y-auto");
    expect(text(c)).toContain("257 problems to fix. The first 200 are listed.");
    expect(region.textContent).not.toContain("more problems");
  });

  it("runs the preview again after a branch change, and shows the new branch", async () => {
    const fetchMock = fakeApi({ "POST /api/products/import/preview": () => json(200, PREVIEW) });
    vi.stubGlobal("fetch", fetchMock);
    const { c } = renderImport();
    await choose(c, csv("x"));
    act(() => useBranch.getState().setActive(OWNER().shop.id, B2));
    await settle();
    expect(callsTo(fetchMock, "/api/products/import/preview")).toHaveLength(2);
    expect(text(c)).toContain("Opening stock goes to Annex.");
    expect(text(c)).not.toContain("Opening stock goes to Main.");
  });

  it("says the branch is closed before a file is chosen, and offers no file", async () => {
    const me = makeMe({ role: "Staff", permissions: ["items.create", "stock.in"], branches: [{ id: B2, name: "Annex", code: "AN", isOpen: false }] });
    act(() => useBranch.getState().setActive(me.shop.id, B2));
    const fetchMock = fakeApi({});
    vi.stubGlobal("fetch", fetchMock);
    const { c } = renderImport(me);
    expect(text(c)).toContain("This branch is closed. Choose another branch, or ask the owner to open it.");
    expect(fileInput(c)).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("ImportModal: the import", () => {
  it("imports once with a request key, then reloads the list once and shows the counts", async () => {
    const fetchMock = fakeApi({
      "POST /api/products/import/preview": () => json(200, PREVIEW),
      "POST /api/products/import": () => json(201, RESULT),
    });
    vi.stubGlobal("fetch", fetchMock);
    const { c, onDone } = renderImport();
    await choose(c, csv("x"));
    button(c, "Import").click();
    await settle();
    expect(keysSent(fetchMock)).toHaveLength(1);
    expect(keysSent(fetchMock)[0]).toBeTruthy();
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(c.querySelector('[role="status"]')?.textContent).toBe("Added 2 products from 3 rows.");
  });

  it("sends the same key when a lost answer is retried", async () => {
    let calls = 0;
    const fetchMock = fakeApi({
      "POST /api/products/import/preview": () => json(200, PREVIEW),
      "POST /api/products/import": () => (++calls === 1 ? apiError(502, "INTERNAL", "Something went wrong.") : json(201, RESULT)),
    });
    vi.stubGlobal("fetch", fetchMock);
    const { c, onDone } = renderImport();
    await choose(c, csv("first"));
    button(c, "Import").click();
    await settle();
    expect(text(c)).toContain("the import may or may not have finished");
    button(c, "Try again").click();
    await settle();
    expect(keysSent(fetchMock)).toHaveLength(2);
    expect(keysSent(fetchMock)[1]).toBe(keysSent(fetchMock)[0]);
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it("sends a new key for a new file", async () => {
    let calls = 0;
    const fetchMock = fakeApi({
      "POST /api/products/import/preview": () => json(200, PREVIEW),
      "POST /api/products/import": () => (++calls === 1 ? apiError(502, "INTERNAL", "Something went wrong.") : json(201, RESULT)),
    });
    vi.stubGlobal("fetch", fetchMock);
    const { c } = renderImport();
    await choose(c, csv("first"));
    button(c, "Import").click();
    await settle();
    button(c, "Choose another file").click();
    await choose(c, csv("second", "other.csv"));
    button(c, "Import").click();
    await settle();
    expect(keysSent(fetchMock)).toHaveLength(2);
    expect(keysSent(fetchMock)[1]).not.toBe(keysSent(fetchMock)[0]);
  });

  it("treats a dropped connection as a lost answer", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url.includes("/preview")) return json(200, PREVIEW);
        throw new TypeError("fetch failed");
      }),
    );
    const { c } = renderImport();
    await choose(c, csv("x"));
    button(c, "Import").click();
    await settle();
    expect(text(c)).toContain("the import may or may not have finished");
    expect(button(c, "Try again")).toBeTruthy();
  });

  it("uses a new key after the branch changes, and the import goes to the new branch", async () => {
    let calls = 0;
    const fetchMock = fakeApi({
      "POST /api/products/import/preview": () => json(200, PREVIEW),
      "POST /api/products/import": () => (++calls === 1 ? apiError(502, "INTERNAL", "Something went wrong.") : json(201, RESULT)),
    });
    vi.stubGlobal("fetch", fetchMock);
    const { c } = renderImport();
    await choose(c, csv("x"));
    button(c, "Import").click();
    await settle();
    act(() => useBranch.getState().setActive(OWNER().shop.id, B2));
    await settle();
    button(c, "Try again").click();
    await settle();
    expect(keysSent(fetchMock)[1]).not.toBe(keysSent(fetchMock)[0]);
    expect(callsTo(fetchMock, "/api/products/import")[1].init.headers).toMatchObject({ "x-branch-id": B2 });
  });

  it("shows BUSY with the API's message and a Try again that keeps the key", async () => {
    let calls = 0;
    const fetchMock = fakeApi({
      "POST /api/products/import/preview": () => json(200, PREVIEW),
      "POST /api/products/import": () => (++calls === 1 ? apiError(503, "BUSY", "Vyom is busy right now. Please try again in a moment.") : json(201, RESULT)),
    });
    vi.stubGlobal("fetch", fetchMock);
    const { c } = renderImport();
    await choose(c, csv("x"));
    button(c, "Import").click();
    await settle();
    expect(c.querySelector('[role="alert"]')?.textContent).toContain("Vyom is busy right now.");
    button(c, "Try again").click();
    await settle();
    expect(keysSent(fetchMock)[1]).toBe(keysSent(fetchMock)[0]);
  });

  it("shows IMPORT_INVALID and runs the preview again", async () => {
    let previews = 0;
    const fetchMock = fakeApi({
      "POST /api/products/import/preview": () => (++previews === 1 ? json(200, PREVIEW) : json(200, { ...PREVIEW, errors: [{ row: 3, message: "Name is taken." }] })),
      "POST /api/products/import": () => apiError(400, "IMPORT_INVALID", "Nothing was imported. The shop changed since the file was checked."),
    });
    vi.stubGlobal("fetch", fetchMock);
    const { c } = renderImport();
    await choose(c, csv("x"));
    button(c, "Import").click();
    await settle();
    expect(callsTo(fetchMock, "/api/products/import/preview")).toHaveLength(2);
    expect(text(c).split("Nothing was imported. The shop changed since the file was checked.")).toHaveLength(2);
    expect(text(c)).toContain("Row 3: Name is taken.");
    expect(isOff(importButton(c))).toBe(true);
  });

  it("warns before the page is left while the import runs, and not after", async () => {
    const answer = deferred<Response>();
    vi.stubGlobal(
      "fetch",
      fakeApi({
        "POST /api/products/import/preview": () => json(200, PREVIEW),
        "POST /api/products/import": () => answer.promise,
      }),
    );
    const { c } = renderImport();
    await choose(c, csv("x"));
    button(c, "Import").click();
    await settle();
    const warn = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(warn);
    expect(warn.defaultPrevented).toBe(true);
    expect(text(c)).toContain("up to a minute");
    await act(async () => answer.resolve(json(201, RESULT)));
    await settle();
    const after = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(after);
    expect(after.defaultPrevented).toBe(false);
  });

  it("cannot be closed while the import runs, and can be closed once it has failed", async () => {
    const answer = deferred<Response>();
    const { c, onClose } = renderImport();
    vi.stubGlobal(
      "fetch",
      fakeApi({
        "POST /api/products/import/preview": () => json(200, PREVIEW),
        "POST /api/products/import": () => answer.promise,
      }),
    );
    await choose(c, csv("x"));
    button(c, "Import").click();
    await settle();
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(onClose).not.toHaveBeenCalled();
    await act(async () => answer.resolve(apiError(502, "INTERNAL", "Something went wrong.")));
    await settle();
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
  it("ignores the answer of a preview for a file that was replaced", async () => {
    const slow = deferred<Response>();
    let previews = 0;
    vi.stubGlobal(
      "fetch",
      fakeApi({
        "POST /api/products/import/preview": () => (++previews === 1 ? slow.promise : json(200, { ...PREVIEW, products: 9, variants: 9 })),
      }),
    );
    const { c } = renderImport();
    await choose(c, csv("old"));
    await choose(c, csv("new", "new.csv"));
    await act(async () => {
      slow.resolve(json(200, { ...PREVIEW, products: 1, variants: 1, errors: [{ row: 2, message: "Old problem." }] }));
    });
    await settle();
    expect(text(c)).toContain("9 products, 9 rows");
    expect(text(c)).not.toContain("Old problem.");
  });

  it("sends one import at a time, even when Import is pressed twice", async () => {
    const pending = deferred<Response>();
    const fetchMock = fakeApi({
      "POST /api/products/import/preview": () => json(200, PREVIEW),
      "POST /api/products/import": () => pending.promise,
    });
    vi.stubGlobal("fetch", fetchMock);
    const { c } = renderImport();
    await choose(c, csv("x"));
    button(c, "Import").click();
    button(c, "Import").click();
    await settle();
    expect(keysSent(fetchMock)).toHaveLength(1);
    await act(async () => {
      pending.resolve(json(201, RESULT));
    });
    await settle();
  });

  it("holds Choose another file and the file input off while importing", async () => {
    const pending = deferred<Response>();
    vi.stubGlobal(
      "fetch",
      fakeApi({
        "POST /api/products/import/preview": () => json(200, PREVIEW),
        "POST /api/products/import": () => pending.promise,
      }),
    );
    const { c } = renderImport();
    await choose(c, csv("x"));
    button(c, "Import").click();
    await settle();
    expect(isOff(button(c, "Choose another file"))).toBe(true);
    expect(fileInput(c)!.disabled).toBe(true);
    button(c, "Choose another file").click();
    await settle();
    expect(text(c)).toContain("Importing");
    expect(button(c, "Choose another file")).toBeTruthy();
    await act(async () => {
      pending.resolve(json(201, RESULT));
    });
    await settle();
  });

  it("treats a 504 as a lost answer and offers Try again", async () => {
    vi.stubGlobal(
      "fetch",
      fakeApi({
        "POST /api/products/import/preview": () => json(200, PREVIEW),
        "POST /api/products/import": () => apiError(504, "TIMEOUT", "Timed out."),
      }),
    );
    const { c } = renderImport();
    await choose(c, csv("x"));
    button(c, "Import").click();
    await settle();
    expect(text(c)).toContain("the import may or may not have finished");
    expect(button(c, "Try again")).toBeTruthy();
    expect(c.textContent).not.toContain("Import Choose");
  });

  it("removes an old failure when Try again starts, and when a new file is chosen", async () => {
    let calls = 0;
    const pending = deferred<Response>();
    vi.stubGlobal(
      "fetch",
      fakeApi({
        "POST /api/products/import/preview": () => json(200, PREVIEW),
        "POST /api/products/import": () => (++calls === 1 ? apiError(502, "INTERNAL", "Something went wrong.") : pending.promise),
      }),
    );
    const { c } = renderImport();
    await choose(c, csv("x"));
    button(c, "Import").click();
    await settle();
    expect(text(c)).toContain("the import may or may not have finished");
    button(c, "Try again").click();
    await settle();
    expect(text(c)).not.toContain("the import may or may not have finished");
    await act(async () => {
      pending.resolve(json(201, RESULT));
    });
    await settle();
  });

  it("lets a failed preview be tried again, and shows its error", async () => {
    let previews = 0;
    vi.stubGlobal(
      "fetch",
      fakeApi({
        "POST /api/products/import/preview": () => (++previews === 1 ? apiError(502, "INTERNAL", "Something went wrong.") : json(200, PREVIEW)),
      }),
    );
    const { c } = renderImport();
    await choose(c, csv("x"));
    expect(text(c)).toContain("Something went wrong.");
    button(c, "Try again").click();
    await settle();
    expect(text(c)).toContain("2 products, 3 rows");
  });

  it("offers only Choose another file for a file that cannot be sent as it is", async () => {
    vi.stubGlobal(
      "fetch",
      fakeApi({
        "POST /api/products/import/preview": () => apiError(400, "IMPORT_INVALID", "The file must be UTF-8."),
      }),
    );
    const { c } = renderImport();
    await choose(c, csv("x"));
    expect(text(c)).toContain("The file must be UTF-8.");
    expect(c.querySelectorAll("button").length).toBeGreaterThan(0);
    expect([...c.querySelectorAll("button")].some((b) => b.textContent === "Try again")).toBe(false);
    expect(button(c, "Choose another file")).toBeTruthy();
  });

  it("says 1 problem to fix in the singular", async () => {
    vi.stubGlobal(
      "fetch",
      fakeApi({ "POST /api/products/import/preview": () => json(200, { ...PREVIEW, errors: [{ row: 2, message: "Name is missing." }] }) }),
    );
    const { c } = renderImport();
    await choose(c, csv("x"));
    expect(text(c)).toContain("1 problem to fix. Import is off until it is fixed.");
  });

  it("moves the focus to Done when the result appears", async () => {
    vi.stubGlobal(
      "fetch",
      fakeApi({
        "POST /api/products/import/preview": () => json(200, PREVIEW),
        "POST /api/products/import": () => json(201, RESULT),
      }),
    );
    const { c } = renderImport();
    await choose(c, csv("x"));
    button(c, "Import").click();
    await settle();
    expect(document.activeElement).toBe(button(c, "Done"));
  });

  it("reloads the list when the dialog closes after a lost answer", async () => {
    vi.stubGlobal(
      "fetch",
      fakeApi({
        "POST /api/products/import/preview": () => json(200, PREVIEW),
        "POST /api/products/import": () => apiError(0, "NETWORK", "Network"),
      }),
    );
    const { c, onDone, onClose } = renderImport();
    await choose(c, csv("x"));
    button(c, "Import").click();
    await settle();
    expect(onDone).not.toHaveBeenCalled();
    button(c, "Close").click();
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
  it("after a refused import, the sentence has the focus and sits above the problem count", async () => {
    let previews = 0;
    vi.stubGlobal(
      "fetch",
      fakeApi({
        "POST /api/products/import/preview": () => (++previews === 1 ? json(200, PREVIEW) : json(200, { ...PREVIEW, errors: [{ row: 3, message: "Name: a product named \"Rice\" is already in your shop." }] })),
        "POST /api/products/import": () => apiError(400, "IMPORT_INVALID", "Nothing was imported. The shop changed since the file was checked."),
      }),
    );
    const { c } = renderImport();
    await choose(c, csv("x"));
    button(c, "Import").click();
    await settle();
    const active = document.activeElement as HTMLElement;
    expect(active.getAttribute("role")).toBe("alert");
    expect(active.textContent).toBe("Nothing was imported. The shop changed since the file was checked.");
    const problemLine = [...c.querySelectorAll('[role="status"]')].find((e) => e.textContent?.includes("problem to fix"))!;
    expect(active.compareDocumentPosition(problemLine) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("moves the focus to the message of a lost answer, and of a BUSY answer", async () => {
    let calls = 0;
    vi.stubGlobal(
      "fetch",
      fakeApi({
        "POST /api/products/import/preview": () => json(200, PREVIEW),
        "POST /api/products/import": () => (++calls === 1 ? apiError(504, "TIMEOUT", "Timed out.") : apiError(409, "BUSY", "Another import is running. Try again in a minute.")),
      }),
    );
    const { c } = renderImport();
    await choose(c, csv("x"));
    button(c, "Import").click();
    await settle();
    expect((document.activeElement as HTMLElement).textContent).toContain("the import may or may not have finished");
    button(c, "Try again").click();
    await settle();
    expect((document.activeElement as HTMLElement).textContent).toContain("Another import is running.");
  });

  it("keeps the focus on the status line when the preview's Try again goes away", async () => {
    let previews = 0;
    vi.stubGlobal(
      "fetch",
      fakeApi({ "POST /api/products/import/preview": () => (++previews === 1 ? apiError(500, "INTERNAL", "Something went wrong.") : json(200, PREVIEW)) }),
    );
    const { c } = renderImport();
    await choose(c, csv("x"));
    expect((document.activeElement as HTMLElement).textContent).toContain("Something went wrong.");
    button(c, "Try again").click();
    await settle();
    expect(document.activeElement).not.toBe(document.body);
    expect(document.activeElement?.getAttribute("role")).toBe("status");
  });

  it("puts the status line above the buttons, with no band above the title", async () => {
    vi.stubGlobal("fetch", fakeApi({ "POST /api/products/import/preview": () => json(200, PREVIEW) }));
    const { c } = renderImport();
    await choose(c, csv("x"));
    const status = [...c.querySelectorAll('[role="status"]')].find((e) => e.className.includes("min-h-6"))!;
    expect(status.compareDocumentPosition(importButton(c)) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("clears the preview when the picker is cancelled after a click, so no old file is shown as chosen", async () => {
    vi.stubGlobal("fetch", fakeApi({ "POST /api/products/import/preview": () => json(200, PREVIEW) }));
    const { c } = renderImport();
    await choose(c, csv("x"));
    expect(text(c)).toContain("2 products, 3 rows");
    act(() => fileInput(c)!.click());
    await settle();
    expect(text(c)).not.toContain("2 products, 3 rows");
    expect(c.querySelector('input[type="file"]')).toBeTruthy();
  });
  it("brings the status line into view when sending starts, since the button is below a long preview", async () => {
    const pending = deferred<Response>();
    vi.stubGlobal(
      "fetch",
      fakeApi({
        "POST /api/products/import/preview": () => json(200, PREVIEW),
        "POST /api/products/import": () => pending.promise,
      }),
    );
    const { c } = renderImport();
    await choose(c, csv("x"));
    vi.mocked(Element.prototype.scrollIntoView).mockClear();
    button(c, "Import").click();
    await settle();
    const scrolled = vi.mocked(Element.prototype.scrollIntoView).mock.contexts[0] as HTMLElement;
    expect(scrolled.textContent).toContain("Importing");
    await act(async () => {
      pending.resolve(json(201, RESULT));
    });
    await settle();
  });

  it("keeps Try again and its sentence when the picker is opened after a lost answer", async () => {
    vi.stubGlobal(
      "fetch",
      fakeApi({
        "POST /api/products/import/preview": () => json(200, PREVIEW),
        "POST /api/products/import": () => apiError(504, "TIMEOUT", "Timed out."),
      }),
    );
    const { c } = renderImport();
    await choose(c, csv("x"));
    button(c, "Import").click();
    await settle();
    expect(fileInput(c)!.disabled).toBe(true);
    act(() => fileInput(c)!.click());
    await settle();
    expect(text(c)).toContain("the import may or may not have finished");
    expect(button(c, "Try again")).toBeTruthy();
  });

  it("puts the refusal sentence first in the dialog, above the file and the preview", async () => {
    vi.stubGlobal(
      "fetch",
      fakeApi({
        "POST /api/products/import/preview": () => json(200, PREVIEW),
        "POST /api/products/import": () => apiError(400, "IMPORT_INVALID", "Nothing was imported. The shop changed since the file was checked."),
      }),
    );
    const { c } = renderImport();
    await choose(c, csv("x"));
    button(c, "Import").click();
    await settle();
    const sentence = c.querySelector('[role="alert"]')!;
    const dialog = c.querySelector('[role="dialog"]')!;
    const firstChild = dialog.querySelector("div.min-w-0.space-y-4")!.firstElementChild;
    expect(firstChild).toBe(sentence);
    expect(vi.mocked(Element.prototype.scrollIntoView).mock.contexts).toContain(sentence);
  });

  it("opens the picker from Choose another file after a lost answer", async () => {
    vi.stubGlobal(
      "fetch",
      fakeApi({
        "POST /api/products/import/preview": () => json(200, PREVIEW),
        "POST /api/products/import": () => apiError(504, "TIMEOUT", "Timed out."),
      }),
    );
    const { c } = renderImport();
    await choose(c, csv("x"));
    button(c, "Import").click();
    await settle();
    const input = fileInput(c)!;
    const picks = vi.fn();
    input.addEventListener("click", picks);
    button(c, "Choose another file").click();
    await settle();
    expect(picks).toHaveBeenCalledTimes(1);
    expect(input.disabled).toBe(false);
  });

});

describe("ImportModal: before a file is chosen", () => {
  it("says what becomes of a missing GST rate and of other columns, and speaks of options, not variants", () => {
    vi.stubGlobal("fetch", fakeApi({}));
    const { c } = renderImport();
    expect(text(c)).toContain("one row for each product or option");
    expect(text(c)).toContain("A product without a GST rate gets 0%.");
    expect(text(c)).toContain("Any other column becomes an extra detail of the product.");
    expect(text(c)).not.toMatch(/variant/i);
    // jsdom applies no styles, so the class is what says a switched-off input looks switched off.
    expect(fileInput(c)!.className).toContain("disabled:opacity-50");
  });
});

describe("ImportModal help", () => {
  it("explains the column Can be returned", () => {
    const { c } = renderImport();
    expect(text(c)).toContain("“Can be returned” takes Yes or No. Left empty it means Yes.");
  });
});
