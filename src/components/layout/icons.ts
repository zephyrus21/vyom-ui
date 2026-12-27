import { Banknote, IdCard, Package, ReceiptText, ScrollText, Settings, Truck, Users, Wallet, type LucideIcon } from "lucide-react";

// One for each menu key (lib/nav.ts).
export const ICONS: Record<string, LucideIcon> = { billing: ReceiptText, bills: ScrollText, customers: Users, cashbook: Wallet, expenses: Banknote, stock: Package, purchases: Truck, staff: IdCard, settings: Settings };
