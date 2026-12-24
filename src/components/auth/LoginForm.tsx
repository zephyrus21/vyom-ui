"use client";

import { Eye, EyeOff } from "lucide-react";
import { useState, type FormEvent } from "react";
import { FormError } from "./AuthCard.tsx";
import { api, messageOf } from "@/lib/api.ts";
import { rememberShop, signedInAs } from "@/lib/session.ts";
import type { Me } from "@/shared/schemas.ts";

export function LoginForm({ slug }: { slug: string }) {
  const [userId, setUserId] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!userId.trim() || !password) {
      setError("Enter your User ID and password.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const me = await api<Me>("POST", "/auth/login", { slug, userId, password });
      rememberShop(me.shop.slug);
      signedInAs(me.user.id);
      // A full load, so the server reads the new session cookie and picks the first page (or the password change).
      window.location.assign("/");
    } catch (failure) {
      setError(messageOf(failure));
      setBusy(false);
    }
  };

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-5">
      <div>
        <label htmlFor="user-id" className="mb-2 block text-[13px] font-bold text-ink-muted">
          User ID
        </label>
        <input
          id="user-id"
          name="userId"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          value={userId}
          onChange={(event) => setUserId(event.target.value)}
        />
      </div>

      <div>
        <label htmlFor="password" className="mb-2 block text-[13px] font-bold text-ink-muted">
          Password
        </label>
        <div className="relative">
          <input
            id="password"
            name="password"
            type={showPassword ? "text" : "password"}
            autoComplete="current-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            className="pr-12"
          />
          <button
            type="button"
            onClick={() => setShowPassword((shown) => !shown)}
            aria-label={showPassword ? "Hide password" : "Show password"}
            className="absolute inset-y-0 right-0 flex items-center px-3.5 text-ink-muted"
          >
            {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
          </button>
        </div>
      </div>

      <FormError message={error} />
      <button
        type="submit"
        disabled={busy}
        className="flex w-full items-center justify-center rounded-xl bg-primary px-4 py-3.5 text-[15px] font-bold text-on-primary"
      >
        {busy ? "Signing in…" : "Sign in"}
      </button>
    </form>
  );
}
