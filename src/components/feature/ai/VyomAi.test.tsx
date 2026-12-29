// @vitest-environment jsdom
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SessionProvider } from "@/components/system/SessionProvider.tsx";
import { useBranch } from "@/lib/branch-store.ts";
import type { AiEvent } from "@/shared/ai-schemas.ts";
import type { Me } from "@/shared/schemas.ts";
import { apiError, B1, button, json, makeMe, mount, typeInto } from "@/test/dom.tsx";
import { Answer } from "./Answer.tsx";
import { VyomAi } from "./VyomAi.tsx";

const CHAT = "11111111-1111-4111-8111-111111111111";
const NEW = "22222222-2222-4222-8222-222222222222";
let address = "";
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(address), useRouter: () => ({ refresh: vi.fn() }), usePathname: () => "/ai" }));

let mounted: ReturnType<typeof mount> | undefined;
let calls: { method: string; url: string; body: any; signal?: AbortSignal | null }[];
let list: { ready: boolean; left: number };
let askReply: () => Response;
let feed: (...events: AiEvent[]) => Promise<void>;
let finish: () => Promise<void>;

beforeEach(() => {
  address = "";
  calls = [];
  list = { ready: true, left: 30 };
  useBranch.setState({ byShop: {}, activeBranchId: B1 });
  askReply = () => {
    let c!: ReadableStreamDefaultController<Uint8Array>;
    const body = new ReadableStream<Uint8Array>({ start: (x) => void (c = x) });
    const settle = () => act(async () => void (await new Promise((done) => setTimeout(done, 5))));
    feed = async (...events) => {
      // Cut in the middle, as a network may.
      const bytes = new TextEncoder().encode(events.map((e) => `${JSON.stringify(e)}\n`).join(""));
      const half = Math.floor(bytes.length / 2);
      c.enqueue(bytes.slice(0, half));
      c.enqueue(bytes.slice(half));
      await settle();
    };
    finish = async () => (c.close(), await settle());
    return new Response(body, { status: 200 });
  };
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit = {}) => {
    const method = init.method ?? "GET";
    calls.push({ method, url: String(url), body: init.body ? JSON.parse(String(init.body)) : null, signal: init.signal });
    if (method === "DELETE") return new Response(null, { status: 204 });
    if (method === "POST") return askReply();
    if (String(url).endsWith(CHAT)) return json(200, { id: CHAT, title: "Old", messages: [{ role: "user", text: "Old question" }, { role: "assistant", text: "Old **answer**" }] });
    return json(200, { ...list, chats: [{ id: CHAT, title: "Old", updatedAt: "2026-12-28T10:00:00.000Z" }] });
  }));
});
afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
  vi.unstubAllGlobals();
});

async function show(me: Me = makeMe()) {
  await act(async () => void (mounted = mount(<SessionProvider me={me}><VyomAi /></SessionProvider>)));
  return mounted!.container;
}
const box = (c: HTMLElement) => c.querySelector("textarea")!;
const log = (c: HTMLElement) => c.querySelector('[role="log"]')!.textContent;
async function ask(c: HTMLElement, text: string) {
  act(() => typeInto(box(c), text));
  await act(async () => button(c, "Send").click());
}

describe("Vyom AI", () => {
  it("sends the question, shows what is looked up and the answer as it comes, and goes on in the same chat", async () => {
    const c = await show();
    await ask(c, " Sales? ");
    expect(calls.at(-1)!.body).toEqual({ chatId: null, question: "Sales?" });
    expect(c.textContent).toContain("Thinking…");
    await feed({ type: "chat", id: NEW, title: "Sales?" }, { type: "look", text: "Sales by day" });
    expect(c.querySelector('[aria-label="Looked up"]')!.textContent).toContain("Sales by day");
    await feed({ type: "text", text: "You sold **₹5" });
    await feed({ type: "text", text: "00**." }, { type: "done" });
    await finish();
    expect(log(c)).toContain("You sold ₹500.");
    expect(window.location.search).toBe(`?c=${NEW}`);
    await ask(c, "And before?");
    expect(calls.at(-1)!.body).toEqual({ chatId: NEW, question: "And before?" });
  });

  it("stops the answer and keeps what had come", async () => {
    const c = await show();
    await ask(c, "Long");
    await feed({ type: "chat", id: NEW, title: "Long" }, { type: "text", text: "Half" });
    const sent = calls.find((x) => x.method === "POST")!;
    await act(async () => button(c, "Stop").click());
    expect(sent.signal!.aborted).toBe(true);
    expect(log(c)).toContain("Half");
    expect(c.querySelector('[role="alert"]')).toBeNull();
    button(c, "Send");
  });

  it("says that it was stopped when nothing had come, and shows the chat that was kept", async () => {
    const c = await show();
    await ask(c, "Never mind");
    const lists = () => calls.filter((x) => x.url.endsWith("/ai/chats")).length;
    const before = lists();
    await act(async () => button(c, "Stop").click());
    expect(log(c)).toContain("Stopped.");
    expect(lists()).toBe(before + 1);
  });

  it("goes on writing when the open chat is chosen again", async () => {
    address = `c=${CHAT}`;
    const c = await show();
    await ask(c, "More");
    await feed({ type: "chat", id: CHAT, title: "Old" }, { type: "text", text: "One" });
    await act(async () => [...c.querySelectorAll<HTMLElement>("aside button")].find((b) => b.textContent!.startsWith("Old"))!.click());
    await feed({ type: "text", text: " two" });
    expect(log(c)).toContain("One two");
  });

  it("starts a new chat when the one in the address is gone", async () => {
    address = `c=${NEW}`;
    const list = globalThis.fetch;
    vi.stubGlobal("fetch", (url: string, init?: RequestInit) => (String(url).endsWith(NEW) ? Promise.resolve(apiError(404, "NOT_FOUND", "Not found.")) : list(url, init)));
    const c = await show();
    expect(c.querySelector('[role="alert"]')!.textContent).toBe("Not found.");
    await ask(c, "Hello");
    expect(calls.at(-1)!.body.chatId).toBeNull();
  });

  it("gives the question back when it was refused, and says why", async () => {
    askReply = () => apiError(429, "AI_LIMIT", "You have used all your questions for today.");
    const c = await show();
    await ask(c, "One more");
    expect(box(c).value).toBe("One more");
    expect(c.querySelector('[role="alert"]')!.textContent).toContain("used all your questions");
  });

  it("says so when the answer fails or is cut off halfway", async () => {
    const c = await show();
    await ask(c, "A");
    await feed({ type: "chat", id: NEW, title: "A" }, { type: "text", text: "Part" }, { type: "error", message: "Busy." });
    await finish();
    expect(log(c)).toContain("PartBusy.");
    await ask(c, "B");
    await feed({ type: "chat", id: NEW, title: "A" }, { type: "text", text: "Other" });
    await finish();
    expect(c.querySelectorAll('[role="log"] [role="alert"]')).toHaveLength(2);
  });

  it("opens the chat in the address, and deletes one only after asking", async () => {
    address = `c=${CHAT}`;
    const c = await show();
    expect(log(c)).toContain("Old answer");
    await act(async () => button(c, "Delete Old").click());
    expect(calls.some((x) => x.method === "DELETE")).toBe(false);
    await act(async () => button(document.querySelector('[role="dialog"]')!, "Delete").click());
    expect(calls.find((x) => x.method === "DELETE")!.url).toContain(CHAT);
    expect(log(c)).toBe("");
  });

  it("drops what a left answer still brings when another chat is opened", async () => {
    const c = await show();
    await ask(c, "First");
    await feed({ type: "chat", id: NEW, title: "First" });
    await act(async () => [...c.querySelectorAll("aside button")].find((b) => b.textContent!.startsWith("Old"))!.dispatchEvent(new MouseEvent("click", { bubbles: true })));
    await feed({ type: "text", text: "LATE" }).catch(() => undefined);
    expect(log(c)).toContain("Old answer");
    expect(log(c)).not.toContain("LATE");
  });

  it("asks nothing without a key or with no question left", async () => {
    list = { ready: false, left: 30 };
    let c = await show();
    expect(c.textContent).toContain("isn't set up yet");
    expect(box(c).disabled).toBe(true);
    mounted!.unmount();
    list = { ready: true, left: 0 };
    c = await show();
    expect(c.textContent).toContain("No questions left today");
    await ask(c, "Hello");
    expect(calls.some((x) => x.method === "POST")).toBe(false);
  });

  it("suggests only what the person's rights can answer", async () => {
    const c = await show(makeMe({ role: "Staff", permissions: ["ai.use"] }));
    expect(c.textContent).not.toMatch(/udhaar|running low|sales this week/);
    expect(c.textContent).toContain("festival offer");
  });
});

describe("an answer", () => {
  it("shows tables, and no link, picture or HTML", () => {
    mounted = mount(<Answer text={"| A | B |\n|---|--:|\n| x | 1 |\n\n[here](https://evil.test/?q=1) ![p](https://evil.test/p.png) <img src=x> https://evil.test/a"} />);
    expect(mounted.container.querySelectorAll("td")).toHaveLength(2);
    expect(mounted.container.querySelector("a, img")).toBeNull();
    expect(mounted.container.textContent).toContain("here");
  });
});
