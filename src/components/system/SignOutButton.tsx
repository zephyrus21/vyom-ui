"use client";

import { useState } from "react";
import { Loader2, LogOut } from "lucide-react";
import { messageOf } from "@/lib/api.ts";
import { signOut } from "@/lib/session.ts";
import { toast } from "@/lib/ui-store.ts";

// Usable outside SessionProvider too, such as on the error notice.
export function SignOutButton({ iconOnly = false, className = "" }: { iconOnly?: boolean; className?: string }) {
  const [busy, setBusy] = useState(false);

  const onClick = async () => {
    setBusy(true);
    try {
      await signOut();
    } catch (error) {
      toast(messageOf(error), "error");
      setBusy(false);
    }
  };

  return (
    <button
      type="button"
      onClick={onClick}
      disabled={busy}
      aria-label={iconOnly ? "Sign out" : undefined}
      className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-line bg-panel px-3 py-2.5 text-[14px] font-semibold text-ink ${className}`}
    >
      {busy ? <Loader2 size={18} className="animate-spin" /> : <LogOut size={18} strokeWidth={1.9} />}
      {iconOnly ? null : "Sign out"}
    </button>
  );
}
