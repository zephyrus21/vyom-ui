"use client";

import { useSession } from "@/components/system/SessionProvider.tsx";
import { Billing } from "@/components/feature/billing/Billing.tsx";
import { ERROR_MESSAGES } from "@/shared/errors.ts";
import { hasPermission } from "@/shared/permissions.ts";
import { Sheet } from "@/components/ui/Page.tsx";

// The menu hides this page without bill.create; this covers a typed address.
export default function BillingPage() {
  const { me } = useSession();
  if (!hasPermission(me.user, "bill.create")) {
    return (
      <Sheet>
        <p role="alert" className="text-[15px] font-medium text-ink">
          {ERROR_MESSAGES.FORBIDDEN}
        </p>
      </Sheet>
    );
  }
  // Billing brings its own two sheets.
  return <Billing />;
}
