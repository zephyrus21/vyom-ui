"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { labelClass, primaryButton } from "@/components/feature/settings/Field.tsx";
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
        <label htmlFor="shop-code" className={labelClass}>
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
        className={`${primaryButton} w-full`}
      >
        Continue
      </button>
    </form>
  );
}
