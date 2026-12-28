"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { ArrowDown, ArrowUp, Loader2 } from "lucide-react";
import { secondaryButton } from "@/components/feature/settings/Field.tsx";
import { onRefused } from "@/components/feature/settings/form.ts";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { Modal } from "@/components/ui/Modal.tsx";
import { api, ApiError, messageOf } from "@/lib/api.ts";
import type { Card, CardPrefs } from "@/shared/dashboard-schemas.ts";
import { CARD_VIEWS } from "./cards.tsx";

/**
 * Hide and order one's own cards. Each press shows at once and is saved for every device; one that could not be saved
 * is put back. `cards` are those the person may see, in their order.
 */
export function MyCards({ prefs, cards, visible, onClose }: { prefs: CardPrefs; cards: Card[]; visible: Card[]; onClose: () => void }) {
  const { updateMe, refresh } = useSession();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<{ words: string; wanted: CardPrefs; at: Card | null } | null>(null);
  const pressed = useRef<string | null>(null);
  // A card that moves takes its button out of the page for a moment, and the focus with it.
  useLayoutEffect(() => {
    if (pressed.current) document.getElementById(pressed.current)?.focus();
    // After the focus, which scrolls to its button only: what went wrong stands under it.
    document.getElementById("cards-failed")?.scrollIntoView?.({ block: "nearest" });
  }, [prefs, failed]);

  const save = async (wanted: CardPrefs) => {
    if (busy) return;
    setBusy(true);
    setFailed(null);
    updateMe((me) => ({ ...me, dashboard: wanted }));
    try {
      await api("PUT", "/me/dashboard", wanted);
    } catch (error) {
      updateMe((me) => ({ ...me, dashboard: prefs }));
      // The card whose button was pressed: the message goes there.
      // Without the API's own answer (the connection, or the proxy's 502 and up) it may have been saved all the same.
      const lost = !(error instanceof ApiError) || error.status === 0 || error.status >= 502;
      setFailed({ words: `${lost ? "This may not have been saved." : "Not saved."} ${messageOf(error)}`, wanted, at: (pressed.current?.split("-")[1] as Card | undefined) ?? null });
      onRefused(error, refresh);
    } finally {
      setBusy(false);
    }
  };
  const move = (card: Card, by: -1 | 1) => {
    const other = cards[cards.indexOf(card) + by];
    if (other) void save({ ...prefs, order: prefs.order.map((c) => (c === card ? other : c === other ? card : c)) });
  };
  const toggle = (card: Card) => {
    const hidden = !visible.includes(card);
    if (!hidden && visible.length === 1) return;
    // Showing also unhides what is on screen: a card that only stood in must not vanish.
    void save({ ...prefs, hidden: hidden ? prefs.hidden.filter((c) => c !== card && !visible.includes(c)) : [...prefs.hidden, card] });
  };

  // A button that cannot act keeps the focus, so it is never `disabled`.
  const button = (id: string, label: string, off: boolean, act: () => void, children: React.ReactNode) => (
    <button
      type="button"
      id={id}
      aria-label={label}
      aria-disabled={off || busy}
      onClick={(event) => {
        event.currentTarget.focus();
        pressed.current = id;
        if (!off) act();
      }}
      className={`${secondaryButton} flex-1 !gap-1 !px-3 !py-2 aria-disabled:opacity-45 sm:flex-none`}
    >
      {children}
    </button>
  );

  return (
    <Modal title="My cards" onClose={onClose} busy={busy}>
      <p className="mb-2 text-sm text-ink-muted">Your choice is for you only, on every device.</p>
      {visible.length === 1 && <p className="mb-2 text-sm font-medium text-ink">At least one card stays.</p>}
      <ul className="divide-y divide-line-soft">
        {cards.map((card, i) => {
          const title = CARD_VIEWS[card].title;
          const shown = visible.includes(card);
          return (
            <li key={card} className="py-3">
              <p className={`mb-1.5 text-[15px] font-semibold ${shown ? "text-ink" : "text-ink-muted"}`}>{shown ? title : `${title} (hidden)`}</p>
              <div className="flex gap-2">
                {button(`up-${card}`, `Move ${title} up`, i === 0, () => move(card, -1), <><ArrowUp size={16} aria-hidden />Up</>)}
                {button(`down-${card}`, `Move ${title} down`, i === cards.length - 1, () => move(card, 1), <><ArrowDown size={16} aria-hidden />Down</>)}
                {button(`show-${card}`, `${shown ? "Hide" : "Show"} ${title}`, shown && visible.length === 1, () => toggle(card), shown ? "Hide" : "Show")}
              </div>
              {failed?.at === card && (
                <div id="cards-failed" className="mt-2 flex flex-wrap items-center gap-3">
                  <p role="alert" className="text-sm font-medium text-ink [overflow-wrap:anywhere]">{failed.words}</p>
                  <button type="button" onClick={() => void save(failed.wanted)} className={secondaryButton}>
                    Try again
                  </button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {busy && <Loader2 size={18} className="animate-spin text-ink-muted" role="img" aria-label="Saving" />}
    </Modal>
  );
}
