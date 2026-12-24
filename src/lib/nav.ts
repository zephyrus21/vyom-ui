import { hasPermission, type Access } from "@/shared/permissions.ts";

export type NavItem = { key: string; href: string; label: string };

// Settings is open to everyone signed in. Billing needs bill.create and comes first, so it is where people who sell land;
// then Bills (bill.history), Stock (stock.view) and Customers (to see them, or to receive udhaar).
export function navItems(who: Access): NavItem[] {
  const items: NavItem[] = [];
  if (hasPermission(who, "bill.create")) items.push({ key: "billing", href: "/billing", label: "Billing" });
  if (hasPermission(who, "bill.history")) items.push({ key: "bills", href: "/bills", label: "Bills" });
  if (hasPermission(who, "stock.view")) items.push({ key: "stock", href: "/stock", label: "Stock" });
  if ((["customers.view", "credit.receive"] as const).some((key) => hasPermission(who, key))) {
    items.push({ key: "customers", href: "/customers", label: "Customers" });
  }
  items.push({ key: "settings", href: "/settings", label: "Settings" });
  return items;
}

// The first menu entry, so the landing page is always one the person can open.
export function landingPath(who: Access): string {
  return navItems(who)[0].href;
}
