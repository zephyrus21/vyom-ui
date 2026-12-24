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
  if ((["cashbook.view", "cashbook.entry", "cashbook.close", "cashbook.bank"] as const).some((key) => hasPermission(who, key))) {
    items.push({ key: "cashbook", href: "/cashbook", label: "Cash book" });
  }
  if ((["expense.view", "expense.create", "expense.pay", "expense.cancel"] as const).some((key) => hasPermission(who, key))) {
    items.push({ key: "expenses", href: "/expenses", label: "Expenses" });
  }
  items.push({ key: "settings", href: "/settings", label: "Settings" });
  return items;
}

// A phone's bar has room for five places: with more entries, the first four and "More" for the rest.
export function phoneMenu(items: NavItem[]): { shown: NavItem[]; more: NavItem[] } {
  return items.length <= 5 ? { shown: items, more: [] } : { shown: items.slice(0, 4), more: items.slice(4) };
}

// The first menu entry, so the landing page is always one the person can open.
export function landingPath(who: Access): string {
  return navItems(who)[0].href;
}
