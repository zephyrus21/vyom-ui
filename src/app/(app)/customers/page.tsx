"use client";

import { useSession } from "@/components/system/SessionProvider.tsx";
import { Customers } from "@/components/feature/customers/Customers.tsx";
import { ERROR_MESSAGES } from "@/shared/errors.ts";
import { hasPermission } from "@/shared/permissions.ts";
import { Sheet } from "@/components/ui/Page.tsx";

// The lists need customers.view; someone who only takes payments gets the quick way. This covers a typed address too.
export default function CustomersPage() {
  const { me } = useSession();
  if (!hasPermission(me.user, "customers.view") && !hasPermission(me.user, "credit.receive")) {
    return (
      <Sheet>
        <p role="alert" className="text-[15px] font-medium text-ink">
          {ERROR_MESSAGES.FORBIDDEN}
        </p>
      </Sheet>
    );
  }
  return <Customers />;
}
