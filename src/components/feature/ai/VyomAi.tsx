"use client";

import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { ArrowUp, BellRing, ChartColumn, HandCoins, History, Loader2, MessageSquareText, PackageSearch, Search, Sparkles, Square, SquarePen, Trash2, type LucideIcon } from "lucide-react";
import type { z } from "zod";
import { dangerSubmit, primaryButton, secondaryButton } from "@/components/feature/settings/Field.tsx";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { Modal } from "@/components/ui/Modal.tsx";
import { useWide } from "@/components/ui/Page.tsx";
import { askAi } from "@/lib/ai.ts";
import { api, ApiError, messageOf } from "@/lib/api.ts";
import { useGet } from "@/lib/cashbook.ts";
import { toast } from "@/lib/ui-store.ts";
import { AI_QUESTION_MAX, type aiChatResponse, type aiChatsResponse } from "@/shared/ai-schemas.ts";
import { hasPermission, type Access } from "@/shared/permissions.ts";
import { Answer } from "./Answer.tsx";

type Chats = z.infer<typeof aiChatsResponse>;
type Chat = Chats["chats"][number];
type Message = { role: "user" | "assistant"; text: string; looked?: string[]; error?: string };

/** Questions to start with: only such as this person's rights can answer. */
export function startersFor(who: Access): { icon: LucideIcon; text: string }[] {
  const all: [boolean, LucideIcon, string][] = [
    [hasPermission(who, "dashboard.view") || hasPermission(who, "reports.view"), ChartColumn, "How are sales this week compared with last week?"],
    [hasPermission(who, "stock.view"), PackageSearch, "Which products are running low?"],
    [hasPermission(who, "customers.view"), HandCoins, "Who owes the most udhaar, and since when?"],
    [true, BellRing, "Write a polite payment reminder for WhatsApp"],
    [true, MessageSquareText, "Write a short festival offer for my customers"],
  ];
  return all.filter(([may]) => may).slice(0, 4).map(([, icon, text]) => ({ icon, text }));
}

function Mark({ size = "sm" }: { size?: "sm" | "lg" }) {
  return (
    <span aria-hidden className={`tone-0 flex shrink-0 items-center justify-center ${size === "lg" ? "h-16 w-16 rounded-[22px]" : "h-8 w-8 rounded-[11px]"}`}>
      <Sparkles size={size === "lg" ? 30 : 16} strokeWidth={1.8} />
    </span>
  );
}

function ChatList({ chats, current, onOpen, onDelete }: { chats: Chat[]; current: string | null; onOpen: (id: string) => void; onDelete: (chat: Chat) => void }) {
  if (chats.length === 0) return <p className="px-3 py-2 text-[14px] text-ink-muted">Your chats will be kept here.</p>;
  return (
    <ul className="space-y-0.5">
      {chats.map((chat) => (
        <li key={chat.id} className={`group flex items-center rounded-xl ${chat.id === current ? "bg-tint" : "hover:bg-ink/5"}`}>
          <button type="button" aria-current={chat.id === current ? "true" : undefined} onClick={() => onOpen(chat.id)} className="min-h-11 min-w-0 flex-1 px-3 py-2 text-left">
            <span className="block truncate text-[15px] text-ink">{chat.title}</span>
            <span className="block text-[12.5px] text-ink-muted">{new Date(chat.updatedAt).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}</span>
          </button>
          <button
            type="button"
            aria-label={`Delete ${chat.title}`}
            onClick={(event) => (event.currentTarget.focus(), onDelete(chat))}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-ink-muted hover:text-danger lg:opacity-0 lg:focus-visible:opacity-100 lg:group-focus-within:opacity-100 lg:group-hover:opacity-100"
          >
            <Trash2 size={16} aria-hidden />
          </button>
        </li>
      ))}
    </ul>
  );
}

// The chat with Vyom AI, with one's earlier chats beside it (on a phone, behind the clock). The open chat is in the
// address, so that a reload comes back to it.
export function VyomAi() {
  const { me } = useSession();
  const [asked] = useState(useSearchParams().get("c"));
  const [chatId, setChatId] = useState<string | null>(asked);
  const [messages, setMessages] = useState<Message[]>([]);
  const [loading, setLoading] = useState(asked !== null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [history, setHistory] = useState(false);
  const [deleting, setDeleting] = useState<Chat | null>(null);
  const [removing, setRemoving] = useState(false);
  const wide = useWide();
  const list = useGet<Chats>("/ai/chats");
  const { reload } = list;
  // The answer being written, or the chat being opened. What an earlier one still brings is dropped.
  const running = useRef<AbortController | null>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const end = useRef<HTMLDivElement>(null);

  const off = list.data?.ready === false;
  const left = list.data?.left ?? null;
  const first = me.user.name.trim().split(/\s+/)[0];

  const begin = () => {
    running.current?.abort();
    running.current = new AbortController();
    return running.current.signal;
  };
  const address = (id: string | null) => window.history.replaceState(null, "", id ? `/ai?c=${id}` : "/ai");

  const load = async (id: string) => {
    const signal = begin();
    setBusy(false);
    setLoading(true);
    setLoadError(null);
    try {
      const chat = await api<z.infer<typeof aiChatResponse>>("GET", `/ai/chats/${id}`);
      if (signal.aborted) return;
      setMessages(chat.messages);
      requestAnimationFrame(() => end.current?.scrollIntoView?.({ block: "end" }));
    } catch (error) {
      if (signal.aborted) return;
      setLoadError(messageOf(error));
      // Deleted meanwhile: the next question begins a new one.
      if (error instanceof ApiError && error.code === "NOT_FOUND") {
        setChatId(null);
        address(null);
      }
    }
    setLoading(false);
  };
  const open = (id: string | null) => {
    setHistory(false);
    if (busy && id && id === chatId) return; // it is being written
    setChatId(id);
    setMessages([]);
    address(id);
    if (id) return void load(id);
    begin();
    setBusy(false);
    setLoading(false);
    setLoadError(null);
    box.current?.focus();
  };

  useEffect(() => {
    // The chat named in the address, once.
    if (asked) void load(asked);
    return () => running.current?.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [asked]);

  // The box grows with its text.
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 180)}px`;
  }, [typed]);

  const change = (patch: (last: Message) => Message) => {
    setMessages((all) => [...all.slice(0, -1), patch(all[all.length - 1])]);
    // Follows the answer, unless the reader has scrolled up.
    const at = end.current?.getBoundingClientRect().top ?? 0;
    if (at < window.innerHeight + 60) requestAnimationFrame(() => end.current?.scrollIntoView?.({ block: "end" }));
  };

  const ask = async (text: string) => {
    const question = text.trim();
    if (!question || busy || loading || off || left === 0) return;
    const signal = begin();
    const before = messages;
    setTyped("");
    setBusy(true);
    setLoadError(null);
    setMessages([...before, { role: "user", text: question }, { role: "assistant", text: "" }]);
    requestAnimationFrame(() => end.current?.scrollIntoView?.({ block: "end" }));
    let taken = false;
    try {
      await askAi(question, chatId, signal, (event) => {
        if (signal.aborted) return;
        if (event.type === "chat") {
          taken = true;
          setChatId(event.id);
          address(event.id);
          reload();
        } else if (event.type === "text") change((m) => ({ ...m, text: m.text + event.text }));
        else if (event.type === "look") change((m) => ({ ...m, looked: [...new Set([...(m.looked ?? []), event.text])] }));
        else if (event.type === "error") change((m) => ({ ...m, error: event.message }));
      });
    } catch (error) {
      if (signal.aborted) return;
      if (taken) change((m) => ({ ...m, error: messageOf(error) }));
      else {
        // Refused before it was kept: the question goes back into the box.
        setMessages(before);
        setTyped(question);
        setLoadError(messageOf(error));
        reload();
      }
    }
    if (signal.aborted) return;
    setBusy(false);
    if (wide) box.current?.focus(); // on a phone the keyboard would cover the answer
  };

  const stop = () => {
    running.current?.abort();
    setBusy(false);
    change((m) => (m.text ? m : { ...m, error: "Stopped." }));
    reload(); // the question may have been kept already
    if (wide) box.current?.focus();
  };

  const remove = async (chat: Chat) => {
    setRemoving(true);
    try {
      await api("DELETE", `/ai/chats/${chat.id}`);
      if (chat.id === chatId) open(null);
      setDeleting(null);
      toast("Chat deleted", "success");
    } catch (error) {
      toast(messageOf(error), "error");
    }
    setRemoving(false);
    reload();
  };

  const chats = list.data?.chats ?? [];
  const empty = messages.length === 0 && !loading;
  const roundButton = "press flex h-11 w-11 items-center justify-center rounded-full bg-ink/5 text-ink";

  return (
    <div className="fills-window flex min-h-0 flex-1 rounded-t-[22px] bg-panel ring-1 ring-line lg:overflow-hidden lg:rounded-none lg:rounded-b-[22px] lg:ring-0">
      <aside aria-label="Your chats" className="hidden w-[272px] shrink-0 flex-col border-r border-line bg-surface/60 p-3 lg:flex">
        <button type="button" onClick={() => open(null)} className={`${secondaryButton} mb-3 w-full bg-panel! ring-1 ring-line`}>
          <SquarePen size={17} aria-hidden /> New chat
        </button>
        <div className="min-h-0 flex-1 overflow-y-auto">
          <ChatList chats={chats} current={chatId} onOpen={open} onDelete={setDeleting} />
        </div>
      </aside>

      <section className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center gap-2.5 px-4 pb-2 pt-4 lg:px-7 lg:pt-5">
          <Mark />
          <h1 className="min-w-0 flex-1 text-[20px] font-semibold text-ink">Vyom AI</h1>
          <button type="button" aria-label="Your chats" aria-haspopup="dialog" onClick={(event) => (event.currentTarget.focus(), setHistory(true))} className={`${roundButton} lg:hidden`}>
            <History size={19} aria-hidden />
          </button>
          <button type="button" aria-label="New chat" onClick={() => open(null)} className={`${roundButton} lg:hidden`}>
            <SquarePen size={18} aria-hidden />
          </button>
        </header>

        <div className="flex min-h-0 flex-1 flex-col lg:overflow-y-auto">
          <div className="mx-auto flex w-full max-w-[780px] flex-1 flex-col px-4 pb-4 lg:px-7">
            {loading && <Loader2 role="img" aria-label="Loading" className="m-auto animate-spin text-ink-muted" size={24} />}
            {empty && (
              <div className="m-auto w-full py-6">
                <Mark size="lg" />
                <h2 className="mt-5 text-[28px] font-semibold leading-tight text-ink">Hello {first}, what would you like to know?</h2>
                <p className="mt-2 text-[15.5px] text-ink-muted">Ask about the shop, or for help with a message or a sum. It reads what you may see and changes nothing.</p>
                <ul className="mt-6 grid gap-2.5 sm:grid-cols-2">
                  {startersFor(me.user).map(({ icon: Icon, text }, i) => (
                    <li key={text}>
                      <button type="button" disabled={off || left === 0} onClick={() => ask(text)} className="flex h-full min-h-[72px] w-full items-center gap-3 rounded-2xl bg-panel p-3.5 text-left text-[15px] leading-snug text-ink ring-1 ring-line hover:bg-tint">
                        <span aria-hidden className={`tone-${i} flex h-9 w-9 shrink-0 items-center justify-center rounded-xl`}>
                          <Icon size={18} strokeWidth={1.8} />
                        </span>
                        {text}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <div role="log" aria-label="Chat" aria-busy={busy} className={empty || loading ? "" : "space-y-6 pt-3"}>
              {messages.map((m, i) =>
                m.role === "user" ? (
                  <div key={i} className="ml-auto w-fit max-w-[85%] whitespace-pre-wrap rounded-[20px] rounded-br-md bg-primary px-4 py-2.5 text-[15.5px] leading-relaxed text-on-primary [overflow-wrap:anywhere]">
                    {m.text}
                  </div>
                ) : (
                  <div key={i} className="flex gap-3">
                    <Mark />
                    <div className="min-w-0 flex-1 pt-1 text-ink">
                      {m.looked && (
                        <ul aria-label="Looked up" className="mb-2.5 flex flex-wrap gap-1.5">
                          {m.looked.map((what) => (
                            <li key={what} className="flex items-center gap-1.5 rounded-full bg-surface px-2.5 py-1 text-[13px] text-ink-muted">
                              <Search size={12} aria-hidden /> {what}
                            </li>
                          ))}
                        </ul>
                      )}
                      {m.text && <Answer text={m.text} />}
                      {busy && i === messages.length - 1 && !m.text && (
                        <p className="flex items-center gap-2 text-[15px] text-ink-muted">
                          <Loader2 size={15} className="animate-spin" aria-hidden /> {m.looked ? "Reading the figures…" : "Thinking…"}
                        </p>
                      )}
                      {m.error && <p role="alert" className="mt-2 rounded-xl bg-danger-bg px-3 py-2 text-[14.5px] text-danger">{m.error}</p>}
                    </div>
                  </div>
                ),
              )}
            </div>
            <div ref={end} className="scroll-mb-[230px] lg:scroll-mb-4" />
          </div>
        </div>

        <div className="sticky bottom-[75px] z-10 bg-panel px-4 pb-3 pt-1 lg:static lg:px-7 lg:pb-4">
          <div className="mx-auto w-full max-w-[724px]">
            {(loadError ?? list.error) && <p role="alert" className="mb-2 text-[14.5px] text-danger">{loadError ?? list.error}</p>}
            {off && <p role="alert" className="mb-2 rounded-xl bg-warn-bg px-3 py-2 text-[14.5px] text-warn">Vyom AI isn&apos;t set up yet. Ask whoever looks after Vyom to add its key.</p>}
            <form
              onSubmit={(event) => {
                event.preventDefault();
                void ask(typed);
              }}
              className="flex items-end gap-2 rounded-[26px] bg-panel p-1.5 pl-4 shadow-card ring-1 ring-line focus-within:ring-2 focus-within:ring-primary-ink"
            >
              <textarea
                ref={box}
                rows={1}
                name="question"
                value={typed}
                maxLength={AI_QUESTION_MAX}
                disabled={off}
                aria-label="Ask Vyom AI"
                placeholder="Ask Vyom AI"
                onChange={(event) => setTyped(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
                  event.preventDefault();
                  void ask(typed);
                }}
                className="min-w-0 flex-1 resize-none bg-transparent py-2.5 text-base leading-6 text-ink outline-none!"
              />
              {busy ? (
                <button type="button" aria-label="Stop" onClick={stop} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-ink text-panel">
                  <Square size={14} fill="currentColor" aria-hidden />
                </button>
              ) : (
                <button type="submit" aria-label="Send" disabled={!typed.trim() || loading || off || left === 0} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-primary text-on-primary">
                  <ArrowUp size={20} aria-hidden />
                </button>
              )}
            </form>
            <p className="mt-2 text-center text-[12.5px] leading-snug text-ink-muted">
              {left !== null && left <= 5 && !off ? `${left === 0 ? "No questions" : left === 1 ? "1 question" : `${left} questions`} left today. ` : ""}
              It can be wrong, so check important figures. What it reads goes to Claude, by Anthropic.
            </p>
          </div>
        </div>
      </section>

      {history && (
        <Modal title="Your chats" onClose={() => setHistory(false)}>
          <ChatList
            chats={chats}
            current={chatId}
            onOpen={open}
            onDelete={(chat) => {
              setHistory(false);
              setDeleting(chat);
            }}
          />
        </Modal>
      )}
      {deleting && (
        <Modal title="Delete this chat?" onClose={() => setDeleting(null)} busy={removing}>
          <p className="text-[15px] text-ink-muted [overflow-wrap:anywhere]">“{deleting.title}” will be gone for good.</p>
          <div className="mt-5 flex gap-2.5">
            <button type="button" disabled={removing} onClick={() => remove(deleting)} className={`${dangerSubmit} flex-1`}>Delete</button>
            <button type="button" data-modal-initial disabled={removing} onClick={() => setDeleting(null)} className={`${secondaryButton} flex-1`}>Cancel</button>
          </div>
        </Modal>
      )}
    </div>
  );
}
