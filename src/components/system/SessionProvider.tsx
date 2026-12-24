"use client";

import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { BRANCH_REFUSED, SESSION_ENDED } from "@/lib/api.ts";
import { pickBranch, useBranch } from "@/lib/branch-store.ts";
import { clearReloadMark, markReloaded, reloadMarked } from "@/lib/reload-mark.ts";
import { rememberShop, signOut } from "@/lib/session.ts";
import { toast } from "@/lib/ui-store.ts";
import type { Me } from "@/shared/schemas.ts";
import { AppManifest } from "./AppManifest.tsx";
import { ThemeStyle } from "./ThemeStyle.tsx";

export interface Session {
  me: Me;
  refresh: () => Promise<void>;
  signOut: () => Promise<void>;
  // Applies a change the API has just returned, to the copy on screen at the time it runs. refresh() catches up with
  // the server later and is not awaited.
  updateMe: (change: (me: Me) => Me) => void;
}

const SessionContext = createContext<Session | null>(null);

// The server layout decides which screen a session that ended should show, so the page reloads to ask it.
// Only one such reload happens until the app talks to the API successfully again, or the user does something (see reload-mark.ts).
export function reloadOnce(message: string, reload: () => void = () => window.location.reload()): void {
  if (reloadMarked()) {
    toast(message, "error");
    return;
  }
  markReloaded();
  reload();
}

const INPUT_EVENTS = ["pointerdown", "keydown"] as const;

export function SessionProvider({ me: serverMe, children }: { me: Me; children: ReactNode }) {
  const router = useRouter();
  // router.refresh re-runs the server layout, which passes the new `me` down; the context follows the prop.
  const refresh = useCallback(async () => router.refresh(), [router]);

  // The copy on screen. A new copy from the server replaces it, and a change from the page is applied to whatever is
  // on screen when it runs, so a save that overlaps a refresh is not lost.
  const [me, setMe] = useState(serverMe);
  const [fromServer, setFromServer] = useState(serverMe);
  if (serverMe !== fromServer) {
    setFromServer(serverMe);
    setMe(serverMe);
  }
  const updateMe = useCallback((change: (current: Me) => Me) => setMe(change), []);

  // Layout effect: runs before any child's effect, so a child's first API call already carries the branch.
  // The branch lives in localStorage, so it is chosen here rather than during render (which must match the server).
  // It runs again after updateMe, so a branch that was archived or renamed is followed.
  useLayoutEffect(() => {
    const { byShop, setActive } = useBranch.getState();
    setActive(me.shop.id, pickBranch(me.branches, byShop[me.shop.id] ?? null));
    rememberShop(me.shop.slug);
  }, [me]);

  useEffect(() => {
    const onRefused = () => void refresh();
    const onEnded = (event: Event) => reloadOnce((event as CustomEvent<string>).detail);
    window.addEventListener(BRANCH_REFUSED, onRefused);
    window.addEventListener(SESSION_ENDED, onEnded);
    return () => {
      window.removeEventListener(BRANCH_REFUSED, onRefused);
      window.removeEventListener(SESSION_ENDED, onEnded);
    };
  }, [refresh]);

  // A reload that the server ended again has no user input behind it, so the first press or key after a load clears the mark.
  useEffect(() => {
    const onFirstInput = () => {
      clearReloadMark();
      for (const name of INPUT_EVENTS) window.removeEventListener(name, onFirstInput);
    };
    for (const name of INPUT_EVENTS) window.addEventListener(name, onFirstInput);
    return () => {
      for (const name of INPUT_EVENTS) window.removeEventListener(name, onFirstInput);
    };
  }, []);

  // The theme style sits here, not in the layout, so an update made from the page repaints at once.
  return (
    <SessionContext.Provider value={{ me, refresh, signOut, updateMe }}>
      <ThemeStyle theme={me.shop.theme} />
      <AppManifest slug={me.shop.slug} theme={me.shop.theme} />
      {children}
    </SessionContext.Provider>
  );
}

export function useSession(): Session {
  const session = useContext(SessionContext);
  if (!session) throw new Error("useSession must be used inside SessionProvider");
  return session;
}
