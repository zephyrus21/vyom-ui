"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { FormError } from "./AuthCard.tsx";

export function ShopCodeForm() {
  const router = useRouter();
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const value = code.trim().toLowerCase();
    if (!value) {
      setError("Enter the shop code.");
      return;
    }
    router.push(`/login/${encodeURIComponent(value)}`);
  };

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-5">
      <div>
        <label htmlFor="shop-code" className="mb-2 block text-[13px] font-bold text-ink-muted">
          Shop code
        </label>
        <input
          id="shop-code"
          name="shop"
          autoComplete="organization"
          autoCapitalize="none"
          spellCheck={false}
          value={code}
          onChange={(event) => setCode(event.target.value)}
        />
      </div>
      <FormError message={error} />
      <button
        type="submit"
        className="flex w-full items-center justify-center rounded-xl bg-primary px-4 py-3.5 text-[15px] font-bold text-on-primary"
      >
        Continue
      </button>
    </form>
  );
}
