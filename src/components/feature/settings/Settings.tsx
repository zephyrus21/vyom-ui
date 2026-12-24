"use client";

import { useState } from "react";
import { useSession } from "@/components/system/SessionProvider.tsx";
import { hasPermission } from "@/shared/permissions.ts";
import { BankAccountsCard } from "./BankAccountsCard.tsx";
import { BranchesCard } from "./BranchesCard.tsx";
import { ListsCard } from "./ListsCard.tsx";
import { LoyaltyCard } from "./LoyaltyCard.tsx";
import { MyAccount } from "./MyAccount.tsx";
import { ReturnsCard } from "./ReturnsCard.tsx";
import { ShopProfileCard } from "./ShopProfileCard.tsx";
import { StaffList } from "./StaffList.tsx";
import { StockSettingsCard } from "./StockSettingsCard.tsx";
import { ThemeCard } from "./ThemeCard.tsx";

type TabKey = "shop" | "branches" | "products" | "staff" | "account";

// Shop and Branches need store.settings (the Shop tab also shows with loyalty.settings, for that card alone), Products needs store.lists or store.settings (each card needs its own), Staff needs
// staff.manage, and all of them need a branch to act on (the Owner always has one to add). My account is for everyone.
// Staff with no branch see only My account, so there is no tab bar.
export function Settings() {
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
    ...(staffTab ? [{ key: "staff" as const, label: "Staff" }] : []),
    { key: "account", label: "My account" },
  ];
  const [picked, setPicked] = useState<TabKey>(tabs[0].key);
  const current = tabs.some((tab) => tab.key === picked) ? picked : tabs[0].key;

  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-extrabold text-ink">Settings</h1>
      {tabs.length > 1 && (
        <nav aria-label="Settings sections" className="flex max-w-full gap-1.5 overflow-x-auto rounded-xl bg-surface-dark p-1">
          {tabs.map((tab) => (
            <button
              key={tab.key}
              type="button"
              aria-current={current === tab.key ? "true" : undefined}
              onClick={() => setPicked(tab.key)}
              className={`min-h-11 shrink-0 rounded-lg px-4 text-[14px] font-bold text-ink ${
                current === tab.key ? "bg-panel shadow-card" : ""
              }`}
            >
              {tab.label}
            </button>
          ))}
        </nav>
      )}

      {current === "shop" && (
        <div className="grid items-start gap-5 lg:grid-cols-2">
          {storeTabs && (
            <>
              <ShopProfileCard />
              <ThemeCard />
              <ReturnsCard />
              <BankAccountsCard />
            </>
          )}
          {loyaltyAllowed && <LoyaltyCard />}
        </div>
      )}
      {current === "branches" && <BranchesCard />}
      {current === "products" && (
        <div className="grid items-start gap-5 lg:grid-cols-2">
          {listsAllowed && <ListsCard />}
          {settingsAllowed && <StockSettingsCard />}
        </div>
      )}
      {current === "staff" && <StaffList />}
      {current === "account" && <MyAccount />}
    </div>
  );
}
