"use client";

import { useSearchParams } from "next/navigation";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { Stock } from "@/components/feature/stock/Stock.tsx";
import { ERROR_MESSAGES } from "@/shared/errors.ts";
import { hasPermission } from "@/shared/permissions.ts";
import { Sheet } from "@/components/ui/Page.tsx";

// The menu hides this page without stock.view; this covers a typed address.
export default function StockPage() {
  const { me } = useSession();
  // `?status=` and `?do=in` are the dashboard's ways here.
  const params = useSearchParams();
  const status = params.get("status");
  // `?id=` is a product the search opened; only an id is ever passed on.
  const id = params.get("id");
  if (!hasPermission(me.user, "stock.view")) {
    return (
      <Sheet>
        <p role="alert" className="text-[15px] font-medium text-ink">
          {ERROR_MESSAGES.FORBIDDEN}
        </p>
      </Sheet>
    );
  }
  // Keyed: the top's "Needs you" leads here from this page too.
  return <Stock key={status} takeIn={params.get("do") === "in"} initialStatus={status === "low" || status === "expiring" ? status : null} openId={id !== null && /^[0-9a-f-]{36}$/i.test(id) ? id : null} />;
}
