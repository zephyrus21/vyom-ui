import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { BottomNav } from "@/components/layout/BottomNav.tsx";
import { Topbar } from "@/components/layout/Topbar.tsx";
import { TopMenu } from "@/components/layout/TopMenu.tsx";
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
      {/* The frame in the shop's colour. The pages bring their own white sheets. */}
      <div className="app-frame flex min-h-dvh flex-col bg-primary">
        <Topbar menu={<TopMenu />} />
        {/* A paragraph straight on the frame is BranchGate's notice. */}
        <main className="flex min-h-0 min-w-0 flex-1 flex-col lg:px-[var(--edge)] lg:pb-[var(--edge)] [&>p]:m-2.5 lg:[&>p]:mx-0 lg:[&>p]:mt-0">
          <BranchGate>{children}</BranchGate>
        </main>
        <BottomNav />
      </div>
    </SessionProvider>
  );
}
