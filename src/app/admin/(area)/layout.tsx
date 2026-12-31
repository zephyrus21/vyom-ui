import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import type { PlatformMe } from "@/shared/schemas.ts";
import { AdminSignOut } from "@/components/feature/admin/AdminSignOut.tsx";
import { TryAgain } from "@/components/system/TryAgain.tsx";
import { AppManifest } from "@/components/system/AppManifest.tsx";
import { ThemeStyle } from "@/components/system/ThemeStyle.tsx";
import { messageOf } from "@/lib/api.ts";
import { logFailure } from "@/lib/log.ts";
import { getPlatformMe } from "@/lib/server-api.ts";
import { Sheet } from "@/components/ui/Page.tsx";
import { DEFAULT_THEME } from "@/shared/theme.ts";

export const metadata: Metadata = { title: "Platform admin · Vyom" };

// Only a platform admin's session opens this area. The area has its own theme and name, never a shop's.
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const incoming = await headers();
  let admin: PlatformMe | null;
  try {
    admin = await getPlatformMe(incoming);
  } catch (error) {
    logFailure("GET", "/platform/me", error);
    return (
      <main className="flex min-h-dvh items-center justify-center bg-primary dark:bg-surface p-4">
        <div className="w-full max-w-[420px] space-y-5 rounded-[28px] bg-panel p-7 text-center ring-1 ring-line">
          <p role="alert" className="text-[15px] font-medium text-ink">
            {messageOf(error)}
          </p>
          <TryAgain />
        </div>
      </main>
    );
  }
  if (!admin) redirect("/admin/login");

  return (
    <>
      <ThemeStyle theme={DEFAULT_THEME} />
      <AppManifest slug={null} theme={DEFAULT_THEME} />
      {/* The same frame as a shop's pages, in the default colour. */}
      <div className="app-frame flex min-h-dvh flex-col bg-primary">
        <header className="sticky top-0 z-40 flex shrink-0 items-center gap-3 bg-primary px-4 py-2 text-on-primary lg:h-16 lg:px-[22px] lg:py-0">
          <div className="min-w-0 flex-1">
            <p className="shop-name text-[21px] leading-tight">Vyom</p>
            <p className="text-[13px]">Platform admin</p>
          </div>
          <AdminSignOut />
        </header>
        <main className="flex min-w-0 flex-1 flex-col lg:px-2.5 lg:pb-2.5">
          <Sheet white className="lg:rounded-[22px]!">{children}</Sheet>
        </main>
      </div>
    </>
  );
}
