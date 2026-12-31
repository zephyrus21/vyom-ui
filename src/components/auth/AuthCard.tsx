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
  // The shop's colour (the default one without a shop) with one white sheet on it.
  return (
    <main className="flex min-h-dvh items-center justify-center bg-primary dark:bg-surface p-4 sm:p-6">
      {shop && <ThemeStyle theme={shop.theme} />}
      <AppManifest slug={shop?.slug ?? null} theme={shop?.theme ?? DEFAULT_THEME} />
      <div className="w-full min-w-0 max-w-[420px] rounded-[28px] bg-panel p-7 ring-1 ring-line sm:p-10">
        <div className="mb-7 flex flex-col items-center text-center">
          <ShopMark logoUrl={shop?.logoUrl ?? null} size="lg" />
          <h1 className={`mt-5 max-w-full leading-tight text-ink [overflow-wrap:anywhere] ${shop && title === shop.name ? "shop-name text-[28px]" : "text-2xl font-semibold"}`}>{title}</h1>
          {subtitle && <p className="mt-2 max-w-full text-[15px] text-ink-muted [overflow-wrap:anywhere]">{subtitle}</p>}
        </div>
        {children}
      </div>
    </main>
  );
}

export function FormError({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <div role="alert" className="rounded-xl border border-danger bg-danger-bg px-3.5 py-2.5 text-[14px] font-medium text-ink">
      {message}
    </div>
  );
}
