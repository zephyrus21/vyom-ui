// Words, types and the few lookups of the asset screens.
import { useCallback, useEffect, useState } from "react";
import type { z } from "zod";
import { api, messageOf } from "@/lib/api.ts";
import type { CashHere } from "@/lib/cashbook.ts";
import { dayText } from "@/lib/receipt-text.ts";
import { ASSET_CONDITIONS, type AssetState, type GoneWhy } from "@/shared/asset-rules.ts";
import type { assetDetail, assetListResponse } from "@/shared/asset-schemas.ts";

export type AssetDetail = z.infer<typeof assetDetail>;
export type AssetRow = z.infer<typeof assetListResponse>["assets"][number];
export type AssetStep = AssetDetail["steps"][number];
export type AssetJob = AssetDetail["jobs"][number];

export const wrap = "[overflow-wrap:anywhere]";
export const tagClass = "num inline-block whitespace-nowrap rounded-md border border-line bg-panel px-1.5 text-[13px] font-semibold text-ink";

export const STATE_TEXT: Record<AssetState, string> = {
  shop: "In the shop",
  person: "With a person",
  repair: "Away for repair",
  broken: "Out of order",
  lost: "Lost",
  gone: "Gone",
};
export const CONDITION_TEXT = { new: "New", good: "Good", worn: "Worn", poor: "Poor" } as const;
export const CONDITIONS: [string, string][] = ASSET_CONDITIONS.map((c) => [c, CONDITION_TEXT[c]]);
export const WHY_TEXT: Record<GoneWhy, string> = { sold: "sold", scrapped: "scrapped", given: "given away", stolen: "stolen", cancelled: "purchase cancelled" };
export const KIND_TEXT = { repair: "Repair", service: "Service", contract: "Yearly contract" } as const;

/** What a row says of where the asset is. */
export const whereText = (a: Pick<AssetRow, "state" | "personName">) => (a.state === "person" ? `With ${a.personName}` : STATE_TEXT[a.state]);

export function stepText(s: AssetStep): string {
  if (s.kind === "branch") return `Moved to ${s.toBranchName}`;
  const text =
    s.to === "person"
      ? s.from === "person"
        ? `Passed from ${s.fromName} to ${s.personName}`
        : `Given to ${s.personName}`
      : s.to === "shop"
        ? s.from === "person"
          ? `Back from ${s.fromName}`
          : { repair: "Back from repair", lost: "Found", gone: "Brought back", broken: "Working again", shop: "In the shop" }[s.from]
        : s.to === "gone"
          ? `Gone: ${s.why ? WHY_TEXT[s.why] : ""}`
          : `${s.to === "repair" ? "Sent for repair" : STATE_TEXT[s.to]}${s.fromName ? ` while with ${s.fromName}` : ""}`;
  return s.condition ? `${text}, in ${s.condition} condition` : text;
}

/** "With Ravi since 3 Dec 2026". */
export function nowText(a: AssetDetail): string {
  const since = a.steps.find((s) => s.kind === "state");
  if (a.state === "shop" || !since) return whereText(a);
  return `${whereText(a)} since ${dayText(a.state === "repair" && a.awaySince ? a.awaySince : since.onDay)}`;
}

/** The drawer and accounts of one branch, which may not be the chosen one. */
export function useHereOf(branchId: string, on = true): { here: CashHere | null; error: string | null; reload: () => void } {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ of: string; here: CashHere | null; error: string | null } | null>(null);
  useEffect(() => {
    if (!on) return;
    let newest = true;
    api<CashHere>("GET", "/cashbook/here", undefined, branchId).then(
      (here) => newest && setResult({ of: branchId, here, error: null }),
      (failed: unknown) => newest && setResult({ of: branchId, here: null, error: messageOf(failed) }),
    );
    return () => {
      newest = false;
    };
  }, [branchId, on, attempt]);
  const reload = useCallback(() => {
    setResult(null);
    setAttempt((n) => n + 1);
  }, []);
  const mine = result?.of === branchId ? result : null;
  return { here: mine?.here ?? null, error: mine?.error ?? null, reload };
}

export type Named = { id: string; name: string };

/** A list to choose from: empty until it comes. When it doesn't, `error` says why and `reload` asks again. */
export function useNames<T>(path: string | null, read: (answer: T) => Named[], branchId?: string, stamp = 0): { names: Named[]; error: string | null; reload: () => void } {
  const [names, setNames] = useState<Named[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const reload = useCallback(() => (setError(null), setAttempt((n) => n + 1)), []);
  useEffect(() => {
    if (path === null) return;
    let newest = true;
    api<T>("GET", path, undefined, branchId).then(
      (answer) => newest && (setNames(read(answer)), setError(null)),
      (failed: unknown) => newest && setError(messageOf(failed)),
    );
    return () => {
      newest = false;
    };
    // `read` is a plain projection, the same each time.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, branchId, stamp, attempt]);
  return { names, error, reload };
}
