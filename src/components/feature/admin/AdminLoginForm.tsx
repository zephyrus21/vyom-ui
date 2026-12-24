"use client";

import { useRef, useState, type FormEvent } from "react";
import { FormError } from "@/components/auth/AuthCard.tsx";
import { TextField, primaryButton } from "@/components/feature/settings/Field.tsx";
import { PasswordField } from "@/components/feature/settings/PasswordField.tsx";
import { ApiError, api, messageOf } from "@/lib/api.ts";

export function AdminLoginForm() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (inFlight.current) return;
    if (!email.trim() || !password) {
      setError("Enter your email address and password.");
      return;
    }
    inFlight.current = true;
    setBusy(true);
    setError(null);
    try {
      await api("POST", "/platform/auth/login", { email, password });
      // A full load, so the admin layout reads the new session cookie.
      window.location.assign("/admin");
    } catch (failure) {
      // The API's own message names a user ID; an admin signs in with an email address.
      setError(failure instanceof ApiError && failure.code === "BAD_LOGIN" ? "The email or password isn't right." : messageOf(failure));
      inFlight.current = false;
      setBusy(false);
    }
  };

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-5">
      <p className="rounded-xl border border-line-soft bg-surface px-3.5 py-2.5 text-[13px] text-ink-muted">
        Signing in here ends any shop session in this browser. Signing in to a shop later ends this admin session.
      </p>
      <TextField
        id="admin-email"
        label="Email"
        type="email"
        value={email}
        onChange={setEmail}
        autoComplete="username"
        autoCapitalize="none"
        spellCheck={false}
        inputMode="email"
      />
      <PasswordField id="admin-password" label="Password" value={password} onChange={setPassword} autoComplete="current-password" />
      <FormError message={error} />
      <button type="submit" disabled={busy} className={`${primaryButton} w-full`}>
        {busy ? "Signing in…" : "Sign in"}
      </button>
    </form>
  );
}
