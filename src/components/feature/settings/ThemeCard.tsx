"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Loader2 } from "lucide-react";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { api, messageOf } from "@/lib/api.ts";
import { useDark } from "@/lib/look.ts";
import { toast } from "@/lib/ui-store.ts";
import { DEFAULT_THEME, THEME_PRESETS, themeTokens, type Theme } from "@/shared/theme.ts";
import type { Shop } from "@/shared/schemas.ts";
import { changedFields, onRefused, useSavedForm } from "./form.ts";
import { labelClass, primaryButton, secondaryButton } from "./Field.tsx";
import { card } from "@/components/ui/Page.tsx";

const TOKEN_PROPERTIES = Object.keys(themeTokens(DEFAULT_THEME)).map((name) => `--color-${name}`);

// The preview sets the page's custom properties from the same tokens the server prints. Clearing them lets the
// saved theme in the page's own style element show again.
export function applyTheme(theme: Theme, dark: boolean): void {
  const style = document.documentElement.style;
  for (const [name, value] of Object.entries(themeTokens(theme, dark))) style.setProperty(`--color-${name}`, value);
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
  const dark = useDark();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const draft = form.values;
  const { primary, background } = draft;
  const dirty = Object.keys(changedFields(saved, draft)).length > 0;
  // The preview follows the pick. When there is nothing to preview (the draft is the saved theme), the page's own
  // saved style is used. Leaving the card restores the saved colours too.
  useEffect(() => {
    if (!dirty) clearTheme();
    else applyTheme({ primary, background }, dark);
  }, [primary, background, dirty, dark]);
  useEffect(() => clearTheme, []);

  const cancel = () => {
    form.reset();
    setError(null);
  };

  const onSave = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving || !dirty) return;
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

  const isPicked = (theme: Theme) => theme.primary === primary;

  return (
    <section aria-labelledby="theme" className={card}>
      <h2 id="theme" className="text-[19px] font-bold text-ink">
        Colours
      </h2>
      <p className="mt-1 text-[13px] text-ink-muted">
        The colour shows here as you pick it. The other shades are worked out from it.
      </p>

      <div className="mt-4 flex flex-wrap gap-2" role="group" aria-label="Presets">
        {THEME_PRESETS.map((preset) => (
          <button
            key={preset.name}
            type="button"
            aria-pressed={isPicked(preset.theme)}
            onClick={() => form.set({ primary: preset.theme.primary })}
            className={`flex min-h-11 items-center gap-2 rounded-chip border px-3.5 text-sm font-medium text-ink ${
              isPicked(preset.theme) ? "border-primary-ink bg-tint" : "border-line bg-panel"
            }`}
          >
            <span aria-hidden className="h-5 w-5 rounded-full border border-line" style={{ background: preset.theme.primary }} />
            {preset.name}
          </button>
        ))}
      </div>

      <form onSubmit={onSave} noValidate className="mt-5 space-y-4">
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
          />
        </div>
        {error && (
          <p role="alert" className="rounded-xl border border-danger bg-danger-bg px-3.5 py-2.5 text-[14px] font-medium text-ink">
            {error}
          </p>
        )}
        <div className="flex flex-col gap-2.5 sm:flex-row">
          <button type="submit" disabled={saving || !dirty} className={`${primaryButton} sm:flex-1`}>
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
