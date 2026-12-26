"use client";

import { useState } from "react";
import { pill } from "@/components/feature/customers/PagedList.tsx";
import { Purchases } from "@/components/feature/purchases/Purchases.tsx";
import { Suppliers } from "@/components/feature/suppliers/Suppliers.tsx";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { Sheet } from "@/components/ui/Page.tsx";
import { ERROR_MESSAGES } from "@/shared/errors.ts";
import { hasPermission } from "@/shared/permissions.ts";

// The menu hides this page without suppliers.view; this covers a typed address.
export default function PurchasesPage() {
  const { me } = useSession();
  const [tab, setTab] = useState<"purchases" | "suppliers">("purchases");
  if (!hasPermission(me.user, "suppliers.view")) {
    return (
      <Sheet>
        <p role="alert" className="text-[15px] font-medium text-ink">
          {ERROR_MESSAGES.FORBIDDEN}
        </p>
      </Sheet>
    );
  }
  const tabs = (
    <div className="flex flex-wrap gap-2">
      {(["purchases", "suppliers"] as const).map((value) => (
        <button key={value} type="button" aria-pressed={tab === value} onClick={() => setTab(value)} className={`${pill} flex-1 sm:flex-none`}>
          {value === "purchases" ? "Purchases" : "Suppliers"}
        </button>
      ))}
    </div>
  );
  return tab === "purchases" ? <Purchases tabs={tabs} /> : <Suppliers tabs={tabs} />;
}
