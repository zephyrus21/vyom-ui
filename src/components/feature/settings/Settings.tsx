"use client";

import { useState } from "react";
import { card, Page } from "@/components/ui/Page.tsx";
import { Tabs } from "@/components/ui/Tabs.tsx";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { hasPermission } from "@/shared/permissions.ts";
import { ActivityLog } from "./ActivityLog.tsx";
import { BankAccountsCard } from "./BankAccountsCard.tsx";
import { BranchesCard } from "./BranchesCard.tsx";
import { ListsCard } from "./ListsCard.tsx";
import { LoyaltyCard } from "./LoyaltyCard.tsx";
import { MyAccount } from "./MyAccount.tsx";
import { OwnPayCard } from "./OwnPayCard.tsx";
import { ReturnsCard } from "./ReturnsCard.tsx";
import { ShopProfileCard } from "./ShopProfileCard.tsx";
import { StaffList } from "./StaffList.tsx";
import { StockSettingsCard } from "./StockSettingsCard.tsx";
import { ThemeCard } from "./ThemeCard.tsx";

type TabKey = "shop" | "branches" | "products" | "staff" | "account" | "activity";

// Shop and Branches need store.settings (the Shop tab also shows with loyalty.settings, for that card alone), Products needs store.lists or store.settings (each card needs its own), Logins and roles needs
// staff.manage, and all of them need a branch to act on (the Owner always has one to add). My account is for everyone.
// Activity needs activity.view and no branch: it also holds what concerns the whole shop.
// Staff with no branch and without it see only My account, so there is no tab bar. `tab` is the one named in the address.
export function Settings({ tab }: { tab?: string } = {}) {
  const { me } = useSession();
  const hasBranch = me.branches.length > 0 || me.user.role === "Owner";
  const storeTabs = hasBranch && hasPermission(me.user, "store.settings");
  const listsAllowed = hasPermission(me.user, "store.lists");
  const settingsAllowed = hasPermission(me.user, "store.settings");
  const loyaltyAllowed = hasBranch && hasPermission(me.user, "loyalty.settings");
  const productsTab = hasBranch && (listsAllowed || settingsAllowed);
  const staffTab = hasBranch && hasPermission(me.user, "staff.manage");
  const tabs: { key: TabKey; label: string }[] = [
    ...(storeTabs || loyaltyAllowed ? [{ key: "shop" as const, label: "Shop" }] : []),
    ...(storeTabs ? [{ key: "branches" as const, label: "Branches" }] : []),
    ...(productsTab ? [{ key: "products" as const, label: "Products" }] : []),
    ...(staffTab ? [{ key: "staff" as const, label: "Logins and roles" }] : []),
    { key: "account", label: "My account" },
    ...(hasPermission(me.user, "activity.view") ? [{ key: "activity" as const, label: "Activity" }] : []),
  ];
  const [picked, setPicked] = useState<TabKey>(tabs.find((t) => t.key === tab)?.key ?? tabs[0].key);
  const current = tabs.some((tab) => tab.key === picked) ? picked : tabs[0].key;

  return (
    <Page>
      <div className="min-w-0 space-y-6">
        {tabs.length > 1 && <Tabs label="Settings sections" options={tabs.map((t) => [t.key, t.label] as const)} value={current} onPick={setPicked} />}

        <div className="min-w-0">
          {current === "shop" && (
            <div className="grid items-start gap-4 lg:grid-cols-2 lg:gap-5">
              {storeTabs && (
                <>
                  <ShopProfileCard />
                  <ThemeCard />
                  <ReturnsCard />
                  <BankAccountsCard />
                  <OwnPayCard />
                </>
              )}
              {loyaltyAllowed && <LoyaltyCard />}
            </div>
          )}
          {current === "branches" && <BranchesCard />}
          {current === "products" && (
            <div className="grid items-start gap-4 lg:grid-cols-2 lg:gap-5">
              {listsAllowed && <ListsCard />}
              {settingsAllowed && <StockSettingsCard />}
            </div>
          )}
          {current === "staff" && <StaffList />}
          {current === "account" && <MyAccount />}
          {current === "activity" && (
            <div className={card}>
              <ActivityLog />
            </div>
          )}
        </div>
      </div>
    </Page>
  );
}
