import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { BottomNav } from "@/components/layout/BottomNav.tsx";
import { Sidebar } from "@/components/layout/Sidebar.tsx";
import { Topbar } from "@/components/layout/Topbar.tsx";
import { BranchGate } from "@/components/system/BranchGate.tsx";
import { SessionNotice } from "@/components/system/SessionNotice.tsx";
import { SessionProvider } from "@/components/system/SessionProvider.tsx";
import { messageOf } from "@/lib/api.ts";
import { logFailure } from "@/lib/log.ts";
import { getMe } from "@/lib/server-api.ts";
import type { Me } from "@/shared/schemas.ts";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const incoming = await headers();
  let me: Me | null;
  try {
    me = await getMe(incoming);
  } catch (error) {
    logFailure("GET", "/me", error);
    return <SessionNotice message={messageOf(error)} />;
  }
  if (!me) redirect("/login");
  if (me.user.mustChangePassword) redirect("/change-password");

  return (
    <SessionProvider me={me}>
      <div className="flex min-h-screen">
        <Sidebar />
        <div className="flex min-w-0 flex-1 flex-col">
          <Topbar />
          <main className="flex-1 p-4 lg:px-8 lg:py-6">
            <div className="mx-auto w-full max-w-[1100px]">
              <BranchGate>{children}</BranchGate>
            </div>
          </main>
          <BottomNav />
        </div>
      </div>
    </SessionProvider>
  );
}
