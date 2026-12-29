"use client";

import { Stock } from "@/components/feature/stock/Stock.tsx";

// The consumables screen is the stock screen for what is for own use: Use, Count and Add instead of selling's Stock in
// and out. `address` is the page's query, where its filters live.
export function Consumables({ address }: { address: string }) {
  return <Stock own={address} />;
}
