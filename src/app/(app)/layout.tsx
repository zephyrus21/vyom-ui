import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { BottomNav } from "@/components/layout/BottomNav.tsx";
import { Topbar } from "@/components/layout/Topbar.tsx";
import { SideMenu } from "@/components/layout/SideMenu.tsx";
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
      {/* The menu is dark in the shop's colour: a dock at the left of a computer, at the foot of a phone. The rest is grey. */}
      <div className="app-frame flex min-h-dvh flex-col bg-surface lg:flex-row">
        <SideMenu />
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <Topbar />
          <main className="flex min-h-0 min-w-0 flex-1 flex-col">
            <BranchGate>{children}</BranchGate>
          </main>
        </div>
        <BottomNav />
      </div>
    </SessionProvider>
  );
}
