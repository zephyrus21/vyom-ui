import { ERROR_MESSAGES } from "@/shared/errors.ts";
import type { AiEvent } from "@/shared/ai-schemas.ts";
import { ApiError, refusal } from "./api.ts";
import { useBranch } from "./branch-store.ts";

// Asks Vyom AI and hands over each line of the answer as it comes. Throws when the question was refused or the
// connection broke. A stop by `signal` ends it quietly.
export async function askAi(question: string, chatId: string | null, signal: AbortSignal, on: (event: AiEvent) => void): Promise<void> {
  const branchId = useBranch.getState().activeBranchId;
  try {
    const res = await fetch("/api/ai/ask", {
      method: "POST",
      headers: { "content-type": "application/json", ...(branchId ? { "x-branch-id": branchId } : {}) },
      body: JSON.stringify({ chatId, question }),
      signal,
    });
    if (!res.ok || !res.body) throw refusal(res.status, await res.json().catch(() => null));
    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
    let rest = "";
    let ended = false;
    for (let next = await reader.read(); !next.done; next = await reader.read()) {
      const lines = (rest + next.value).split("\n");
      rest = lines.pop()!;
      for (const line of lines) {
        const event = JSON.parse(line) as AiEvent;
        ended = event.type === "done" || event.type === "error";
        on(event);
      }
    }
    if (!ended) throw new Error("cut off");
  } catch (error) {
    if (signal.aborted) return;
    throw error instanceof ApiError ? error : new ApiError("INTERNAL", 0, ERROR_MESSAGES.INTERNAL);
  }
}
