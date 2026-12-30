"use client";

import { useState } from "react";
import { api, messageOf } from "@/lib/api.ts";
import { toast } from "@/lib/ui-store.ts";
import { leaveIfSignedOut } from "./session.ts";

export function AdminSignOut() {
  const [busy, setBusy] = useState(false);

  const signOut = async () => {
    setBusy(true);
    try {
      await api("POST", "/platform/auth/logout");
      window.location.assign("/admin/login");
    } catch (error) {
      if (leaveIfSignedOut(error)) return;
      toast(messageOf(error), "error");
      setBusy(false);
    }
  };

  return (
    <button type="button" onClick={signOut} disabled={busy} className="on-frame min-h-11 shrink-0 rounded-control bg-on-primary/15 px-5 text-base font-medium text-on-primary">
      Sign out
    </button>
  );
}
