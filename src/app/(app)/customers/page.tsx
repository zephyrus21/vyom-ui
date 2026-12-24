"use client";

import { useSession } from "@/components/system/SessionProvider.tsx";
import { Customers } from "@/components/feature/customers/Customers.tsx";
import { ERROR_MESSAGES } from "@/shared/errors.ts";
import { hasPermission } from "@/shared/permissions.ts";

// The lists need customers.view; someone who only takes payments gets the quick way. This covers a typed address too.
export default function CustomersPage() {
  const { me } = useSession();
  if (!hasPermission(me.user, "customers.view") && !hasPermission(me.user, "credit.receive")) {
    return (
      <p role="alert" className="rounded-[20px] border border-line bg-panel p-6 text-[15px] font-semibold text-ink">
        {ERROR_MESSAGES.FORBIDDEN}
      </p>
    );
  }
  return <Customers />;
}
