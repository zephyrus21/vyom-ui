"use client";

import { useSession } from "@/components/system/SessionProvider.tsx";
import { Stock } from "@/components/feature/stock/Stock.tsx";
import { ERROR_MESSAGES } from "@/shared/errors.ts";
import { hasPermission } from "@/shared/permissions.ts";
import { Sheet } from "@/components/ui/Page.tsx";

// The menu hides this page without stock.view; this covers a typed address.
export default function StockPage() {
  const { me } = useSession();
  if (!hasPermission(me.user, "stock.view")) {
    return (
      <Sheet>
        <p role="alert" className="text-[15px] font-medium text-ink">
          {ERROR_MESSAGES.FORBIDDEN}
        </p>
      </Sheet>
    );
  }
  return <Stock />;
}
