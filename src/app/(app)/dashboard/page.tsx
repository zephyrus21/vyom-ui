"use client";

import { Dashboard } from "@/components/feature/dashboard/Dashboard.tsx";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { Sheet } from "@/components/ui/Page.tsx";
import { ERROR_MESSAGES } from "@/shared/errors.ts";
import { hasPermission } from "@/shared/permissions.ts";

// The menu hides this page without dashboard.view; this covers a typed address.
export default function DashboardPage() {
  const { me } = useSession();
  if (!hasPermission(me.user, "dashboard.view")) {
    return (
      <Sheet>
        <p role="alert" className="text-[15px] font-medium text-ink">
          {ERROR_MESSAGES.FORBIDDEN}
        </p>
      </Sheet>
    );
  }
  return <Dashboard />;
}
