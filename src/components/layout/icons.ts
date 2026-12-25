import { Banknote, Package, ReceiptText, ScrollText, Settings, Users, Wallet, type LucideIcon } from "lucide-react";

// One for each menu key (lib/nav.ts).
export const ICONS: Record<string, LucideIcon> = { billing: ReceiptText, bills: ScrollText, customers: Users, cashbook: Wallet, expenses: Banknote, stock: Package, settings: Settings };
