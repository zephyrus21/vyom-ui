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
      <main className="flex min-h-screen items-center justify-center p-4">
        <div className="w-full max-w-[420px] space-y-5 rounded-[24px] border border-line bg-panel p-7 text-center shadow-card">
          <p role="alert" className="text-[15px] font-semibold text-ink">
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
      <header className="sticky top-0 z-40 flex items-center gap-3 border-b border-line bg-panel px-4 py-3 lg:px-8">
        <div className="min-w-0 flex-1">
          <p className="text-base font-extrabold text-ink">Vyom</p>
          <p className="text-[13px] text-ink-muted">Platform admin</p>
        </div>
        <AdminSignOut />
      </header>
      <main className="mx-auto w-full max-w-[1100px] p-4 lg:px-8 lg:py-6">{children}</main>
    </>
  );
}
