import { hasPermission, type Access } from "@/shared/permissions.ts";

export type NavItem = { key: string; href: string; label: string };

export type StaffTab = "attendance" | "pay" | "people";
export function staffTabs(who: Access): StaffTab[] {
  const tabs: [StaffTab, boolean][] = [
    ["attendance", hasPermission(who, "attendance.view")],
    ["pay", hasPermission(who, "salary.view")],
    ["people", (["staff.manage", "salary.view", "advance.view"] as const).some((key) => hasPermission(who, key))],
  ];
  return tabs.filter(([, may]) => may).map(([tab]) => tab);
}

// Settings is open to everyone signed in. Billing needs bill.create and comes first, so it is where people who sell land;
// then Bills (bill.history), Stock (stock.view),
// Purchases (suppliers.view) and Customers (to see them, or to receive udhaar). Staff shows when one of its tabs does.
export function navItems(who: Access): NavItem[] {
  const items: NavItem[] = [];
  if (hasPermission(who, "bill.create")) items.push({ key: "billing", href: "/billing", label: "Billing" });
  if (hasPermission(who, "bill.history")) items.push({ key: "bills", href: "/bills", label: "Bills" });
  if (hasPermission(who, "stock.view")) items.push({ key: "stock", href: "/stock", label: "Stock" });
  if (hasPermission(who, "suppliers.view")) items.push({ key: "purchases", href: "/purchases", label: "Purchases" });
  if ((["customers.view", "credit.receive"] as const).some((key) => hasPermission(who, key))) {
    items.push({ key: "customers", href: "/customers", label: "Customers" });
  }
  if ((["cashbook.view", "cashbook.entry", "cashbook.close", "cashbook.bank"] as const).some((key) => hasPermission(who, key))) {
    items.push({ key: "cashbook", href: "/cashbook", label: "Cash book" });
  }
  if ((["expense.view", "expense.create", "expense.pay", "expense.cancel"] as const).some((key) => hasPermission(who, key))) {
    items.push({ key: "expenses", href: "/expenses", label: "Expenses" });
  }
  if (staffTabs(who).length > 0) items.push({ key: "staff", href: "/staff", label: "Staff" });
  items.push({ key: "settings", href: "/settings", label: "Settings" });
  return items;
}

// A menu has room for so many places: with more entries, one place less, and "More" for the rest.
export function fitMenu(items: NavItem[], room: number): { shown: NavItem[]; more: NavItem[] } {
  return items.length <= room ? { shown: items, more: [] } : { shown: items.slice(0, room - 1), more: items.slice(room - 1) };
}

// The first menu entry, so the landing page is always one the person can open.
export function landingPath(who: Access): string {
  return navItems(who)[0].href;
}
