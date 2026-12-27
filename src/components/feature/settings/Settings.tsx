"use client";

import { useState } from "react";
import { Page } from "@/components/ui/Page.tsx";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { hasPermission } from "@/shared/permissions.ts";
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

type TabKey = "shop" | "branches" | "products" | "staff" | "account";

// Shop and Branches need store.settings (the Shop tab also shows with loyalty.settings, for that card alone), Products needs store.lists or store.settings (each card needs its own), Logins and roles needs
// staff.manage, and all of them need a branch to act on (the Owner always has one to add). My account is for everyone.
// Staff with no branch see only My account, so there is no tab bar. `tab` is the one named in the address.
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
  ];
  const [picked, setPicked] = useState<TabKey>(tabs.find((t) => t.key === tab)?.key ?? tabs[0].key);
  const current = tabs.some((tab) => tab.key === picked) ? picked : tabs[0].key;

  return (
    <Page title="Settings">
      {/* The sections: a list at the left from 1024 px, a few buttons in a row above the chosen one below that. */}
      <div className={tabs.length > 1 ? "grid items-start gap-6 lg:grid-cols-[200px_minmax(0,1fr)] lg:gap-10" : undefined}>
        {tabs.length > 1 && (
          <nav aria-label="Settings sections" className="flex min-w-0 flex-wrap gap-1 lg:sticky lg:top-20 lg:flex-col">
            {tabs.map((tab) => (
              <button
                key={tab.key}
                type="button"
                aria-current={current === tab.key ? "true" : undefined}
                onClick={() => setPicked(tab.key)}
                className={`min-h-11 rounded-full px-4 text-left text-base text-ink ${current === tab.key ? "bg-ink/5 font-semibold" : "font-medium hover:bg-ink/5"}`}
              >
                {tab.label}
              </button>
            ))}
          </nav>
        )}

        <div className="min-w-0">
          {current === "shop" && (
            <div className="grid items-start gap-10 xl:grid-cols-2">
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
            <div className="grid items-start gap-10 xl:grid-cols-2">
              {listsAllowed && <ListsCard />}
              {settingsAllowed && <StockSettingsCard />}
            </div>
          )}
          {current === "staff" && <StaffList />}
          {current === "account" && <MyAccount />}
        </div>
      </div>
    </Page>
  );
}
