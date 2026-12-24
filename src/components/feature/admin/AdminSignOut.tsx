"use client";

import { useState } from "react";
import { secondaryButton } from "@/components/feature/settings/Field.tsx";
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
    <button type="button" onClick={signOut} disabled={busy} className={secondaryButton}>
      Sign out
    </button>
  );
}
