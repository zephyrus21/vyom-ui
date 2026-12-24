// Form helpers shared by the settings cards. Validation itself is the shared schemas' job; these only shape the results.
import { useEffect, useRef, useState } from "react";
import { ApiError, messageOf } from "@/lib/api.ts";
import { toast } from "@/lib/ui-store.ts";

export type Errors = Partial<Record<string, string>>;

// The first message for each field, keyed by the top-level name in the schema's path. A message with no path goes under "form".
export function fieldErrors(error: { issues: { path: PropertyKey[]; message: string }[] }): Errors {
  const out: Errors = {};
  for (const issue of error.issues) {
    const key = issue.path.length > 0 ? String(issue.path[0]) : "form";
    out[key] ??= issue.message;
  }
  return out;
}

// The fields of `next` that differ from `stored`. Only these are sent, so an edit never overwrites what nobody touched.
export function changedFields<T extends object>(stored: T, next: Partial<T>): Partial<T> {
  const out: Partial<T> = {};
  for (const key of Object.keys(next) as (keyof T)[]) {
    if (next[key] !== undefined && !sameValue(next[key], stored[key])) out[key] = next[key];
  }
  return out;
}

// Equal by content. Lists compare ignoring order (permissions, branch ids); everything else by value.
export function sameValue(a: unknown, b: unknown): boolean {
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());
  }
  return JSON.stringify(a) === JSON.stringify(b);
}

export type SavedForm<T extends object> = {
  // Each field's current value: the user's while they touch it, otherwise the latest saved value.
  values: T;
  set: (patch: Partial<T>) => void;
  // A save has started: the values now are what is sent. Typing during it is kept.
  begin: () => void;
  // The save worked: fields still equal to what was sent stop being touched; any changed since stay as typed.
  succeed: () => void;
  // The save failed: nothing typed is lost.
  fail: () => void;
  reset: () => void;
};

// The one place a settings form remembers what the person typed. A field is touched only while it differs from the saved value
// (or while a save that includes it is running).
export function useSavedForm<T extends object>(saved: T): SavedForm<T> {
  const [edits, setEdits] = useState<Partial<T>>({});
  const saving = useRef(false);
  const sent = useRef<Partial<T>>({});
  // fail() may run from a handler that began before the saved value last changed, so it reads the latest one from here.
  const latestSaved = useRef(saved);
  useEffect(() => {
    latestSaved.current = saved;
  });
  const values = { ...saved, ...edits } as T;

  const set = (patch: Partial<T>) => {
    const busy = saving.current;
    setEdits((current) => {
      const next = { ...current };
      for (const key of Object.keys(patch) as (keyof T)[]) {
        if (sameValue(patch[key], saved[key]) && !busy) delete next[key];
        else next[key] = patch[key];
      }
      return next;
    });
  };

  const begin = () => {
    saving.current = true;
    sent.current = values;
  };

  const succeed = () => {
    saving.current = false;
    const was = sent.current;
    setEdits((current) => {
      const next = { ...current };
      for (const key of Object.keys(next) as (keyof T)[]) {
        if (sameValue(next[key], was[key])) delete next[key];
      }
      return next;
    });
  };

  // A field the person set back to the saved value during the save is no longer touched, so the next server value shows.
  const fail = () => {
    saving.current = false;
    const now = latestSaved.current;
    setEdits((current) => {
      const next = { ...current };
      for (const key of Object.keys(next) as (keyof T)[]) {
        if (sameValue(next[key], now[key])) delete next[key];
      }
      return next;
    });
  };

  const reset = () => setEdits({});

  return { values, set, begin, succeed, fail, reset };
}

// A refusal can make the session drop the tab or branch the form sits in, which takes the form's own message with it.
// So the message also goes out as a toast, and the session is asked again.
export function isGone(error: unknown): boolean {
  return error instanceof ApiError && (error.code === "FORBIDDEN" || error.code === "NOT_FOUND");
}

export function onRefused(error: unknown, refresh: () => Promise<void>): void {
  if (!isGone(error)) return;
  toast(messageOf(error), "error");
  void refresh();
}

// The errors left after a field changes: its own message goes, the others stay.
export function withoutKeys(errors: Errors, keys: string[]): Errors {
  const next = { ...errors };
  for (const key of keys) delete next[key];
  return next;
}
