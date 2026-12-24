import type { ReactNode } from "react";
import { AppManifest } from "@/components/system/AppManifest.tsx";
import { ShopMark } from "@/components/system/ShopMark.tsx";
import { ThemeStyle } from "@/components/system/ThemeStyle.tsx";
import { DEFAULT_THEME, type Theme } from "@/shared/theme.ts";

// What a signed-out page may show of a shop. Its name, logo and colours are public.
export type ShopLook = { slug: string; name: string; logoUrl: string | null; theme: Theme };

export function AuthCard({
  shop,
  title,
  subtitle,
  children,
}: {
  shop: ShopLook | null;
  title: string;
  subtitle?: string;
  children: ReactNode;
}) {
  return (
    <main className="flex min-h-screen items-center justify-center p-4 sm:p-6">
      {shop && <ThemeStyle theme={shop.theme} />}
      <AppManifest slug={shop?.slug ?? null} theme={shop?.theme ?? DEFAULT_THEME} />
      <div className="w-full max-w-[400px] rounded-[28px] border border-line bg-panel p-8 shadow-card sm:p-10">
        <div className="mb-7 flex flex-col items-center text-center">
          <ShopMark logoUrl={shop?.logoUrl ?? null} size="lg" />
          <h1 className="mt-5 text-2xl font-extrabold leading-tight text-ink">{title}</h1>
          {subtitle && <p className="mt-2 text-[14px] text-ink-muted">{subtitle}</p>}
        </div>
        {children}
      </div>
    </main>
  );
}

export function FormError({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <div role="alert" className="rounded-xl border border-danger bg-danger-bg px-3.5 py-2.5 text-[14px] font-semibold text-ink">
      {message}
    </div>
  );
}
