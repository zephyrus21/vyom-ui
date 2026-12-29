"use client";

import { useEffect, useState } from "react";
import type { z } from "zod";
import { api, messageOf } from "@/lib/api.ts";
import type { settingsResponse } from "@/shared/product-schemas.ts";
import { secondaryButton } from "./Field.tsx";
import { openSection } from "@/components/ui/Strip.tsx";

type Settings = z.infer<typeof settingsResponse>;

// One switch, saved as it is turned. Until the save has worked it shows what is stored.
export function OwnPayCard() {
  const [on, setOn] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    api<Settings>("GET", "/shop/settings").then(
      (read) => (setOn(read.staffSeeOwn), setError(null)),
      (failed: unknown) => setError(messageOf(failed)),
    );
  }, [attempt]);

  const save = async (next: boolean) => {
    if (saving) return;
    setSaving(true);
    setError(null);
    try {
      setOn((await api<Settings>("PATCH", "/shop/settings", { staffSeeOwn: next })).staffSeeOwn);
    } catch (failed) {
      setError(messageOf(failed));
    }
    setSaving(false);
  };

  return (
    <section aria-labelledby="own-pay" className={openSection}>
      <h2 id="own-pay" className="text-lg font-semibold text-ink">
        Attendance and pay
      </h2>
      {on !== null && (
        <label className="mt-3 flex min-h-11 items-center justify-between gap-4 text-[15px] font-semibold text-ink">
          Staff see their own attendance and pay
          <input type="checkbox" role="switch" checked={on} aria-disabled={saving} onChange={(e) => void save(e.target.checked)} className="h-6 w-11 shrink-0 accent-primary-ink" />
        </label>
      )}
      {error !== null && (
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <p role="alert" className="text-[14px] font-medium text-ink">
            {error}
          </p>
          {on === null && (
            <button type="button" onClick={() => setAttempt((n) => n + 1)} className={secondaryButton}>
              Try again
            </button>
          )}
        </div>
      )}
    </section>
  );
}
