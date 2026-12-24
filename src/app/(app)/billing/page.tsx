"use client";

import { useSession } from "@/components/system/SessionProvider.tsx";
import { Billing } from "@/components/feature/billing/Billing.tsx";
import { ERROR_MESSAGES } from "@/shared/errors.ts";
import { hasPermission } from "@/shared/permissions.ts";

// The menu hides this page without bill.create; this covers a typed address.
export default function BillingPage() {
  const { me } = useSession();
  if (!hasPermission(me.user, "bill.create")) {
    return (
      <p role="alert" className="rounded-[20px] border border-line bg-panel p-6 text-[15px] font-semibold text-ink">
        {ERROR_MESSAGES.FORBIDDEN}
      </p>
    );
  }
  return <Billing />;
}
