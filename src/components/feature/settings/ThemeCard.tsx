"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Loader2 } from "lucide-react";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { api, messageOf } from "@/lib/api.ts";
import { toast } from "@/lib/ui-store.ts";
import { DEFAULT_THEME, THEME_PRESETS, themeProblem, themeTokens, type Theme } from "@/shared/theme.ts";
import { themeBody, type Shop } from "@/shared/schemas.ts";
import { changedFields, onRefused, useSavedForm } from "./form.ts";
import { FieldNotes, labelClass, primaryButton, secondaryButton } from "./Field.tsx";

const FORMAT = "Enter colours as # and six hex digits, such as #7c4a1e.";
export const BACKGROUND_PROBLEM = "Choose a lighter background.";
export const FAR_FROM_BACKGROUND_PROBLEM = "Main colour is too close to the background.";
const ERROR_ID = "theme-error";
const TOKEN_PROPERTIES = Object.keys(themeTokens(DEFAULT_THEME)).map((name) => `--color-${name}`);

// The preview sets the page's custom properties from the same tokens the server prints. Clearing them lets the
// saved theme in the page's own style element show again.
export function applyTheme(theme: Theme): void {
  const style = document.documentElement.style;
  for (const [name, value] of Object.entries(themeTokens(theme))) style.setProperty(`--color-${name}`, value);
}

export function clearTheme(): void {
  const style = document.documentElement.style;
  for (const property of TOKEN_PROPERTIES) style.removeProperty(property);
}

// Only a colour the person picked is kept; an untouched colour follows the saved theme, including when it changes.
export function ThemeCard() {
  const session = useSession();
  const { me, updateMe, refresh } = session;
  const saved = me.shop.theme;
  const form = useSavedForm<Theme>(saved);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const draft = form.values;
  const { primary, background } = draft;
  const problem = themeBody.safeParse(draft).success ? themeProblem(draft) : FORMAT;
  const dirty = Object.keys(changedFields(saved, draft)).length > 0;
  // Only the input the message names is marked invalid; a format problem does not say which one.
  const invalidPrimary = problem === FAR_FROM_BACKGROUND_PROBLEM;
  const invalidBackground = problem === BACKGROUND_PROBLEM;

  // The preview follows the picks while they are readable. When there is nothing to preview (the draft is the saved
  // theme, or it is unreadable), the page's own saved style is used. Leaving the card restores the saved colours too.
  useEffect(() => {
    if (problem || !dirty) clearTheme();
    else applyTheme({ primary, background });
  }, [primary, background, problem, dirty]);
  useEffect(() => clearTheme, []);

  const cancel = () => {
    form.reset();
    setError(null);
  };

  const onSave = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving || problem || !dirty) return;
    setSaving(true);
    setError(null);
    form.begin();
    try {
      const shop = await api<Shop>("PATCH", "/shop", { theme: draft });
      updateMe((current) => ({ ...current, shop }));
      form.succeed();
      void refresh();
      toast("Theme saved", "success");
    } catch (failure) {
      // The saved colours go back on the page; the picks stay in the inputs so the user can correct them.
      form.fail();
      clearTheme();
      setError(messageOf(failure));
      onRefused(failure, session.refresh);
    } finally {
      setSaving(false);
    }
  };

  const isPicked = (theme: Theme) => theme.primary === primary && theme.background === background;

  return (
    <section aria-labelledby="theme" className="rounded-[20px] border border-line bg-panel p-5 shadow-card">
      <h2 id="theme" className="text-lg font-bold text-ink">
        Colours
      </h2>
      <p className="mt-1 text-[13px] text-ink-muted">
        The colours show here as you pick them. Other shades are worked out from the main colour and the background.
      </p>

      <div className="mt-4 flex flex-wrap gap-2" role="group" aria-label="Presets">
        {THEME_PRESETS.map((preset) => (
          <button
            key={preset.name}
            type="button"
            aria-pressed={isPicked(preset.theme)}
            onClick={() => form.set(preset.theme)}
            className={`flex min-h-11 items-center gap-2 rounded-xl border px-3 text-[13px] font-bold text-ink ${
              isPicked(preset.theme) ? "border-primary bg-surface" : "border-line bg-panel"
            }`}
          >
            <span aria-hidden className="h-5 w-5 rounded-full border border-line" style={{ background: preset.theme.primary }} />
            {preset.name}
          </button>
        ))}
      </div>

      <form onSubmit={onSave} noValidate className="mt-5 space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="theme-primary" className={labelClass}>
              Main colour
            </label>
            <input
              id="theme-primary"
              type="color"
              value={primary}
              onChange={(event) => form.set({ primary: event.target.value })}
              className="h-11 w-full cursor-pointer p-1"
              aria-invalid={invalidPrimary || undefined}
              aria-describedby={problem ? ERROR_ID : undefined}
            />
          </div>
          <div>
            <label htmlFor="theme-background" className={labelClass}>
              Background colour
            </label>
            <input
              id="theme-background"
              type="color"
              value={background}
              onChange={(event) => form.set({ background: event.target.value })}
              className="h-11 w-full cursor-pointer p-1"
              aria-invalid={invalidBackground || undefined}
              aria-describedby={problem ? ERROR_ID : undefined}
            />
          </div>
        </div>
        <FieldNotes id="theme" error={problem} />
        {error && (
          <p role="alert" className="rounded-xl border border-danger bg-danger-bg px-3.5 py-2.5 text-[14px] font-semibold text-ink">
            {error}
          </p>
        )}
        <div className="flex flex-col gap-2.5 sm:flex-row">
          <button type="submit" disabled={saving || !!problem || !dirty} className={`${primaryButton} sm:flex-1`}>
            {saving && <Loader2 size={18} className="animate-spin" />}
            {saving ? "Saving…" : "Save theme"}
          </button>
          <button type="button" onClick={cancel} disabled={saving || !dirty} className={`${secondaryButton} sm:flex-1`}>
            Cancel
          </button>
        </div>
      </form>
    </section>
  );
}
