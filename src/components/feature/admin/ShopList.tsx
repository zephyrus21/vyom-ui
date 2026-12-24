"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Loader2, Plus } from "lucide-react";
import { primaryButton, secondaryButton } from "@/components/feature/settings/Field.tsx";
import { api, messageOf } from "@/lib/api.ts";
import type { PlatformShopRow } from "@/shared/schemas.ts";
import { NewShopModal } from "./NewShopModal.tsx";
import { leaveIfSignedOut } from "./session.ts";

const CREATED = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric" });

export function ShopList() {
  const [shops, setShops] = useState<PlatformShopRow[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [adding, setAdding] = useState(false);

  useEffect(() => {
    let alive = true;
    api<PlatformShopRow[]>("GET", "/platform/shops").then(
      (rows) => {
        if (!alive) return;
        setShops(rows);
        setLoadError(null);
      },
      (error: unknown) => {
        if (alive && !leaveIfSignedOut(error)) setLoadError(messageOf(error));
      },
    );
    return () => {
      alive = false;
    };
  }, [attempt]);

  const failure = loadError && (
    <div className="flex flex-wrap items-center gap-3">
      <p role="alert" className="text-[14px] font-semibold text-ink">
        {loadError}
      </p>
      <button
        type="button"
        onClick={() => {
          setLoadError(null);
          setAttempt((n) => n + 1);
        }}
        className={secondaryButton}
      >
        Try again
      </button>
    </div>
  );

  return (
    <section className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-extrabold text-ink">Shops</h1>
        <button type="button" onClick={() => setAdding(true)} className={primaryButton}>
          <Plus size={18} />
          New shop
        </button>
      </div>

      <div className="rounded-[20px] border border-line bg-panel p-5 shadow-card">
        {shops === null && !loadError && (
          <p className="flex items-center gap-2 text-[14px] text-ink-muted">
            <Loader2 size={16} className="animate-spin" /> Loading shops…
          </p>
        )}
        {shops === null && failure}
        {shops !== null && (
          <>
            {failure}
            {shops.length === 0 ? (
              <p className="text-[14px] text-ink-muted">No shops yet. Use New shop to add the first one.</p>
            ) : (
              <ul className="divide-y divide-line-soft">
                {shops.map((shop) => (
                  <li key={shop.id} className="flex flex-col gap-3 py-4 first:pt-0 last:pb-0 sm:flex-row sm:items-center">
                    <div className="min-w-0 flex-1">
                      <Link href={`/admin/shops/${shop.id}`} className="inline-flex min-h-11 items-center text-[15px] font-bold text-ink underline-offset-2 hover:underline [overflow-wrap:anywhere]">
                        {shop.name}
                      </Link>
                      <p className="text-[13px] text-ink-muted [overflow-wrap:anywhere]">
                        Code {shop.slug} · {shop.branchCount} {shop.branchCount === 1 ? "branch" : "branches"} · Created{" "}
                        {CREATED.format(new Date(shop.createdAt))}
                      </p>
                    </div>
                    <span
                      className={`self-start rounded-lg px-2.5 py-1 text-[12.5px] font-bold text-ink sm:self-center ${shop.status === "suspended" ? "bg-danger-bg" : "bg-success-bg"}`}
                    >
                      {shop.status === "suspended" ? "Suspended" : "Active"}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </div>

      {adding && <NewShopModal onClose={() => setAdding(false)} onCreated={() => setAttempt((n) => n + 1)} />}
    </section>
  );
}
