"use client";

import { useSession } from "@/components/system/SessionProvider.tsx";
import { Bills } from "@/components/feature/bills/Bills.tsx";
import { ERROR_MESSAGES } from "@/shared/errors.ts";
import { hasPermission } from "@/shared/permissions.ts";
import { Sheet } from "@/components/ui/Page.tsx";

// The menu hides this page without bill.history; this covers a typed address.
export default function BillsPage() {
  const { me } = useSession();
  if (!hasPermission(me.user, "bill.history")) {
    return (
      <Sheet>
        <p role="alert" className="text-[15px] font-medium text-ink">
          {ERROR_MESSAGES.FORBIDDEN}
        </p>
      </Sheet>
    );
  }
  return <Bills />;
}
