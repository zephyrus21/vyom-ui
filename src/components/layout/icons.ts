import { Armchair, Banknote, ChartColumn, IdCard, Package, PackageOpen, ReceiptText, ScrollText, Settings, Sparkles, Truck, Users, Wallet, LayoutDashboard, type LucideIcon } from "lucide-react";

// One for each menu key (lib/nav.ts).
export const ICONS: Record<string, LucideIcon> = { dashboard: LayoutDashboard, reports: ChartColumn, billing: ReceiptText, bills: ScrollText, customers: Users, cashbook: Wallet, expenses: Banknote, stock: Package, consumables: PackageOpen, assets: Armchair, purchases: Truck, staff: IdCard, settings: Settings, ai: Sparkles };
