"use client";

import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { Purchases } from "@/components/feature/purchases/Purchases.tsx";
import { Suppliers } from "@/components/feature/suppliers/Suppliers.tsx";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { Sheet } from "@/components/ui/Page.tsx";
import { Tabs } from "@/components/ui/Tabs.tsx";
import { ERROR_MESSAGES } from "@/shared/errors.ts";
import { hasPermission } from "@/shared/permissions.ts";

// The menu hides this page without suppliers.view; this covers a typed address.
export default function PurchasesPage() {
  const { me } = useSession();
  // `?state=` and `?tab=suppliers&sort=overdue` are the dashboard's way here.
  const params = useSearchParams();
  const asked = params.get("tab") === "suppliers" ? "suppliers" : "purchases";
  const [tab, setTab] = useState<"purchases" | "suppliers">(asked);
  // The top's "Needs you" leads here from this page too: a new address chooses the tab again, and the keys below its filter.
  const address = params.toString();
  const [seen, setSeen] = useState(address);
  if (seen !== address) {
    setSeen(address);
    setTab(asked);
  }
  if (!hasPermission(me.user, "suppliers.view")) {
    return (
      <Sheet>
        <p role="alert" className="text-[15px] font-medium text-ink">
          {ERROR_MESSAGES.FORBIDDEN}
        </p>
      </Sheet>
    );
  }
  const tabs = <Tabs label="Purchases" options={[["purchases", "Purchases"], ["suppliers", "Suppliers"]]} value={tab} onPick={setTab} />;
  return tab === "purchases" ? (
    <Purchases key={address} tabs={tabs} state={params.get("state") === "prices_missing" ? "prices_missing" : undefined} />
  ) : (
    // Sorting by what is overdue needs the right to see it: the API refuses it, for ever, otherwise.
    <Suppliers key={address} tabs={tabs} sort={params.get("sort") === "overdue" && hasPermission(me.user, "suppliers.financial") ? "overdue" : "name"} />
  );
}
