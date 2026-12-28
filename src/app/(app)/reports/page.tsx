"use client";

import { Reports } from "@/components/feature/reports/Reports.tsx";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { Sheet } from "@/components/ui/Page.tsx";
import { ERROR_MESSAGES } from "@/shared/errors.ts";
import { hasPermission } from "@/shared/permissions.ts";

// The menu hides this page without a right to any report; this covers a typed address.
export default function ReportsPage() {
  const { me } = useSession();
  if (!(["reports.view", "cashbook.reports", "suppliers.reports"] as const).some((key) => hasPermission(me.user, key))) {
    return (
      <Sheet>
        <p role="alert" className="text-[15px] font-medium text-ink">
          {ERROR_MESSAGES.FORBIDDEN}
        </p>
      </Sheet>
    );
  }
  return <Reports />;
}
