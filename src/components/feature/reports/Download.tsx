"use client";

// The Excel file is made on the server. The button says so while it is, and why when it was not.
import { useRef, useState } from "react";
import { secondaryButton } from "@/components/feature/settings/Field.tsx";
import { refusal } from "@/lib/api.ts";
import { ERROR_MESSAGES } from "@/shared/errors.ts";

export function useDownload(query: string) {
  const [making, setMaking] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [seen, setSeen] = useState(query);
  const busy = useRef(false);
  // Something else chosen: what was said about the last file is past.
  if (seen !== query) {
    setSeen(query);
    setFailed(null);
  }
  const download = async (path: string, title: string) => {
    if (busy.current) return;
    busy.current = true;
    setMaking(title);
    setFailed(null);
    try {
      const res = await fetch(`/api${path}`);
      if (!res.ok) {
        setFailed(`${title}: ${refusal(res.status, await res.json().catch(() => null)).message}`);
        return;
      }
      const url = URL.createObjectURL(await res.blob());
      const link = document.createElement("a");
      link.href = url;
      link.download = /filename="([^"]+)"/.exec(res.headers.get("content-disposition") ?? "")?.[1] ?? "report.xlsx";
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      setFailed(`${title}: ${ERROR_MESSAGES.INTERNAL}`);
    } finally {
      busy.current = false;
      setMaking(null);
    }
  };
  return { making, failed, download };
}

export function DownloadButton({ making, onClick }: { making: string | null; onClick: () => void }) {
  return (
    <button type="button" aria-disabled={making !== null} onClick={(e) => (e.currentTarget.focus(), onClick())} className={`${secondaryButton} aria-disabled:opacity-60`}>
      Download Excel
    </button>
  );
}
