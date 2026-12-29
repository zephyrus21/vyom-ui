"use client";

import { useSearchParams } from "next/navigation";
import { Consumables } from "@/components/feature/consumables/Consumables.tsx";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { Sheet } from "@/components/ui/Page.tsx";
import { ERROR_MESSAGES } from "@/shared/errors.ts";
import { hasPermission } from "@/shared/permissions.ts";

// The menu hides this page without consumables.view; this covers a typed address.
export default function ConsumablesPage() {
  const { me } = useSession();
  // `?status=low` or `out` is the dashboard's way here.
  const address = useSearchParams().toString();
  if (!hasPermission(me.user, "consumables.view")) {
    return (
      <Sheet>
        <p role="alert" className="text-[15px] font-medium text-ink">
          {ERROR_MESSAGES.FORBIDDEN}
        </p>
      </Sheet>
    );
  }
  return <Consumables address={address} />;
}
