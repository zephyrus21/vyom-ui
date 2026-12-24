"use client";

import { useState } from "react";
import { labelClass, secondaryButton } from "@/components/feature/settings/Field.tsx";

// A shop's full sign-in address on this site. When the clipboard is unavailable, the address is selected for copying by hand.
export function LoginLink({ slug }: { slug: string }) {
  const url = `${window.location.origin}/login/${slug}`;
  const [copied, setCopied] = useState<"yes" | "no" | null>(null);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied("yes");
    } catch {
      setCopied("no");
    }
  };

  return (
    <div>
      <label htmlFor="login-link" className={labelClass}>
        Login link
      </label>
      <div className="flex flex-col gap-2.5 sm:flex-row">
        <input id="login-link" readOnly value={url} onFocus={(event) => event.currentTarget.select()} className="min-w-0 flex-1 [overflow-wrap:anywhere]" />
        <button type="button" onClick={copy} className={secondaryButton}>
          Copy link
        </button>
      </div>
      <p role="status" className="mt-2 text-[13px] text-ink-muted">
        {copied === "yes" && "Copied."}
        {copied === "no" && "Copying isn't available here. Select the link above and copy it by hand."}
      </p>
    </div>
  );
}
