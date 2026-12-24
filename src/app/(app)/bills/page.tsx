"use client";

import { useSession } from "@/components/system/SessionProvider.tsx";
import { Bills } from "@/components/feature/bills/Bills.tsx";
import { ERROR_MESSAGES } from "@/shared/errors.ts";
import { hasPermission } from "@/shared/permissions.ts";

// The menu hides this page without bill.history; this covers a typed address.
export default function BillsPage() {
  const { me } = useSession();
  if (!hasPermission(me.user, "bill.history")) {
    return (
      <p role="alert" className="rounded-[20px] border border-line bg-panel p-6 text-[15px] font-semibold text-ink">
        {ERROR_MESSAGES.FORBIDDEN}
      </p>
    );
  }
  return <Bills />;
}
