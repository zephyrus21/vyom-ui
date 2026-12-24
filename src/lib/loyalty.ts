// What the screens say about loyalty. Every figure is shared/loyalty.ts's or shared/bill-math.ts's own.
import { useEffect, useState } from "react";
import type { z } from "zod";
import { api } from "@/lib/api.ts";
import { moneyText } from "@/lib/money.ts";
import { formatMoney, parseMoney } from "@/shared/decimal.ts";
import { pointsValue, type LoyaltySettings, type Occasion } from "@/shared/loyalty.ts";
import type { settingsResponse } from "@/shared/product-schemas.ts";

// Typed points that can't be used are on no bill; this says why they went.
export const POINTS_TAKEN = "The points were taken off:";
export const pointsTaken = (has: number, s: LoyaltySettings) => `${POINTS_TAKEN} ${has > 0 ? `at least ${s.minPoints} are needed to use them` : "none can be used now"}.`;
export const OFFER_NAME: Record<Occasion, string> = { birthday: "Birthday offer", anniversary: "Anniversary offer" };
export const pointsText = (n: number) => `${n < 0 ? "−" : ""}${Math.abs(n)} ${Math.abs(n) === 1 ? "point" : "points"}`;

// The shop's rates while loyalty is on; nothing otherwise, and then no screen says a word about it.
export function loyaltyOf(s: Partial<z.infer<typeof settingsResponse>>): LoyaltySettings | undefined {
  const { loyaltyEnabled, earnPoints, earnPer, pointsPerRupee, minPoints, offerPercent, offerCap } = s;
  if (!loyaltyEnabled || earnPoints === undefined || !earnPer || !pointsPerRupee || minPoints === undefined || !offerPercent || !offerCap) return undefined;
  return { enabled: true, earnPoints, earnPer: parseMoney(earnPer), pointsPerRupee, minPoints, offerPercent: parseMoney(offerPercent), offerCap: parseMoney(offerCap) };
}

// For a screen that reads the settings for nothing else. Null while off, and while they can't be read.
export function useLoyalty(wanted = true): LoyaltySettings | null {
  const [rates, setRates] = useState<LoyaltySettings | null>(null);
  useEffect(() => {
    if (!wanted) return;
    let stale = false;
    api<z.infer<typeof settingsResponse>>("GET", "/shop/settings").then(
      (s) => !stale && setRates(loyaltyOf(s) ?? null),
      () => {},
    );
    return () => {
      stale = true;
    };
  }, [wanted]);
  return rates;
}

/** What points are worth, whether or not there are enough to use. */
export const pointsWorth = (points: number, s: LoyaltySettings) => pointsValue(points, { ...s, minPoints: 0 });

const rupees = (paise: bigint, currency: string) => moneyText(formatMoney(paise), currency);

/** "10% off, up to ₹200", or null while the shop has no offer. */
export const offerTerms = (s: LoyaltySettings, currency: string): string | null =>
  s.offerPercent === 0n || s.offerCap === 0n ? null : `${formatMoney(s.offerPercent).replace(/\.?0+$/, "")}% off, up to ${rupees(s.offerCap, currency)}`;

export function greetingText(o: { name: string; shop: string; currency: string; occasion: Occasion; today: boolean; day: string; points: number; offer: boolean; rates: LoyaltySettings }): string {
  const hello = o.name ? `, ${o.name}` : "";
  const worth = pointsWorth(o.points, o.rates);
  // An offer is named only when the server says it is due today: a greeting promises nothing else.
  const terms = o.offer ? offerTerms(o.rates, o.currency) : null;
  return [
    o.today ? `Happy ${o.occasion}${hello}! Best wishes from ${o.shop}.` : `Hello${hello}! ${o.shop} wishes you a happy ${o.occasion} on ${o.day}.`,
    terms && `Our ${o.occasion} offer: ${terms}.`,
    o.points > 0 && `You have ${pointsText(o.points)} with us${worth > 0n ? `, worth ${rupees(worth, o.currency)}` : ""}.`,
  ]
    .filter((line) => !!line)
    .join("\n");
}

// ─── A day and a month, held as "MM-DD" with either side empty while it is being chosen ───

export const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const DAYS = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

export function monthDayProblem(value: string): string | null {
  const [month, day] = value.split("-") as [string, string];
  if (!month && !day) return null;
  if (!month || !day) return "Choose both the day and the month, or neither.";
  const most = DAYS[Number(month) - 1]!;
  return Number(day) > most ? `${MONTHS[Number(month) - 1]} has only ${most} days.` : null;
}
export const monthDayValue = (value: string): string | null => (value === "-" ? null : value);
/** "12-24" -> "24 December". */
export const monthDayText = (value: string) => `${Number(value.slice(3))} ${MONTHS[Number(value.slice(0, 2)) - 1]}`;
