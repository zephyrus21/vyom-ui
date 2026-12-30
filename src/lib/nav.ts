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

// Dashboard leads the menu. Settings is open to everyone signed in. Billing needs bill.create and comes next;
// then Bills (bill.history), Stock (stock.view), Consumables (consumables.view), Assets (assets.view),
// Purchases (suppliers.view) and Customers (to see them, or to receive udhaar). Staff shows when one of its tabs does.
// Reports stands after the daily work, so that on a phone it is under "More" and not one of those.
export function navItems(who: Access): NavItem[] {
  const items: NavItem[] = [];
  if (hasPermission(who, "dashboard.view")) items.push({ key: "dashboard", href: "/dashboard", label: "Dashboard" });
  if (hasPermission(who, "bill.create")) items.push({ key: "billing", href: "/billing", label: "Billing" });
  if (hasPermission(who, "bill.history")) items.push({ key: "bills", href: "/bills", label: "Bills" });
  if (hasPermission(who, "stock.view")) items.push({ key: "stock", href: "/stock", label: "Stock" });
  if (hasPermission(who, "consumables.view")) items.push({ key: "consumables", href: "/consumables", label: "Consumables" });
  if (hasPermission(who, "assets.view")) items.push({ key: "assets", href: "/assets", label: "Assets" });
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
  if ((["reports.view", "cashbook.reports", "suppliers.reports"] as const).some((key) => hasPermission(who, key))) {
    items.push({ key: "reports", href: "/reports", label: "Reports" });
  }
  if (hasPermission(who, "ai.use")) items.push({ key: "ai", href: "/ai", label: "Vyom AI" });
  if (staffTabs(who).length > 0) items.push({ key: "staff", href: "/staff", label: "Staff" });
  items.push({ key: "settings", href: "/settings", label: "Settings" });
  return items;
}

// A menu has room for so many places: with more entries, one place less, and "More" for the rest.
export function fitMenu(items: NavItem[], room: number): Menu {
  return items.length <= room ? { shown: items, more: [] } : { shown: items.slice(0, room - 1), more: items.slice(room - 1) };
}

export type Menu = { shown: NavItem[]; more: NavItem[] };

// Settings is behind the initials at the top of every page, and Vyom AI has its button there: the menus leave them out.
const menuItems = (who: Access) => navItems(who).filter((item) => item.key !== "settings" && item.key !== "ai");

// The named entries first, then the others; those under More keep the menu's own order.
function menuOf(items: NavItem[], first: string[], fit: (ordered: NavItem[]) => Menu): Menu {
  const rank = (item: NavItem) => (first.includes(item.key) ? first.indexOf(item.key) : first.length);
  const { shown } = fit([...items].sort((a, b) => rank(a) - rank(b)));
  return { shown, more: items.filter((item) => !shown.includes(item)) };
}

/** The computer's menu: eight places, More among them. The scan button is besides. */
export const sideMenu = (who: Access): Menu =>
  menuOf(menuItems(who), ["dashboard", "billing", "bills", "customers", "stock", "purchases", "cashbook"], (items) => fitMenu(items, 8));

/** The phone's: five places, one of them the scan button of whoever may bill. With the search, which is under More, More is always there. */
export function bottomMenu(who: Access, searching: boolean): Menu {
  const scan = hasPermission(who, "bill.create");
  const room = scan ? 4 : 5;
  return menuOf(menuItems(who), scan ? ["dashboard", "billing", "stock"] : [], (items) => (searching ? { shown: items.slice(0, room - 1), more: [] } : fitMenu(items, room)));
}

/** The dashboard is the day in a menu; its page keeps its name. */
export const menuLabel = (item: NavItem) => (item.key === "dashboard" ? "Today" : item.label);

// The Owner lands on the Dashboard. Everyone else on their first entry of the work itself, so the landing page is always
// one the person can open.
export function landingPath(who: Access): string {
  const items = navItems(who);
  return (who.role === "Owner" ? items : items.filter((item) => !["dashboard", "reports", "ai"].includes(item.key)))[0].href;
}
