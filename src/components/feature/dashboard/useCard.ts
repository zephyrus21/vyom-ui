// One card's request. What it showed stays, marked stale, while another period or branch is asked for; an answer that
// comes late for an older question is dropped.
import { useEffect, useState } from "react";
import type { Period } from "@/components/ui/PeriodPicker.tsx";
import { api, messageOf } from "@/lib/api.ts";
import type { Card, DashboardResponse } from "@/shared/dashboard-schemas.ts";

/** `branch` "" is all of one's own. */
export type Asked = { period: Period; branch: string };

function path(card: Card, { period, branch }: Asked): string {
  const query = new URLSearchParams({ from: period.from, to: period.to, ...(period.kind === "month" && { compare: "month" }), ...(branch && { branch }) });
  return `/dashboard/${card}?${query}`;
}

export function useCard<C extends Card>(card: C, asked: Asked) {
  const [attempt, setAttempt] = useState(0);
  // `asked` is kept with its answer, so that the words over the figures are those of the figures.
  const [loaded, setLoaded] = useState<{ key: string; asked: Asked; data: DashboardResponse<C> } | null>(null);
  const [failed, setFailed] = useState<{ key: string; message: string } | null>(null);
  const url = path(card, asked);
  const key = `${url} ${asked.period.kind} ${attempt}`;
  useEffect(() => {
    let newest = true;
    api<DashboardResponse<C>>("GET", url).then(
      (data) => newest && (setLoaded({ key, asked, data }), setFailed(null)),
      (failure: unknown) => newest && setFailed({ key, message: messageOf(failure) }),
    );
    return () => {
      newest = false;
    };
    // `asked` is named by the key.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url, key]);
  return {
    data: loaded?.data ?? null,
    asked: loaded?.asked ?? asked,
    stale: loaded !== null && loaded.key !== key,
    error: failed?.key === key ? failed.message : null,
    retry: () => setAttempt((n) => n + 1),
  };
}
