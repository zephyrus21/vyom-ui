// One card's request. What it showed stays, marked stale, while another period or branch is asked for; an answer that
// comes late for an older question is dropped.
import { useEffect, useState } from "react";
import type { Period } from "@/components/ui/PeriodPicker.tsx";
import { ApiError, api, messageOf } from "@/lib/api.ts";
import type { DashboardResponse, dashboardResponses } from "@/shared/dashboard-schemas.ts";

/** `branch` "" is all of one's own. */
export type Asked = { period: Period; branch: string };
type Answer = keyof typeof dashboardResponses;

function path(card: Answer, { period, branch }: Asked): string {
  const query = new URLSearchParams({ from: period.from, to: period.to, ...(period.kind === "month" && { compare: "month" }), ...(branch && { branch }) });
  return `/dashboard/${card}?${query}`;
}

/** `on` false: nothing is asked for, for a card that is hidden or that the person may not see. */
export function useCard<C extends Answer>(card: C, asked: Asked, on = true) {
  const [attempt, setAttempt] = useState(0);
  // `asked` is kept with its answer, so that the words over the figures are those of the figures.
  const [loaded, setLoaded] = useState<{ key: string; asked: Asked; data: DashboardResponse<C> } | null>(null);
  const [failed, setFailed] = useState<{ key: string; message: string; status: number } | null>(null);
  const url = path(card, asked);
  const key = `${url} ${asked.period.kind} ${attempt}`;
  useEffect(() => {
    if (!on) return;
    let newest = true;
    api<DashboardResponse<C>>("GET", url).then(
      (data) => newest && (setLoaded({ key, asked, data }), setFailed(null)),
      (failure: unknown) => newest && setFailed({ key, message: messageOf(failure), status: failure instanceof ApiError ? failure.status : 0 }),
    );
    return () => {
      newest = false;
    };
    // `asked` is named by the key.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url, key, on]);
  return {
    data: loaded?.data ?? null,
    asked: loaded?.asked ?? asked,
    stale: loaded !== null && loaded.key !== key,
    error: failed?.key === key ? failed.message : null,
    // The API has no such card (an older server): nothing is drawn for it, rather than a failure.
    missing: failed?.key === key && failed.status === 404,
    retry: () => setAttempt((n) => n + 1),
  };
}
