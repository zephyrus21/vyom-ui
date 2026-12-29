import { ERROR_MESSAGES, ERROR_STATUS, type ErrorCode } from "@/shared/errors.ts";
import { useBranch } from "./branch-store.ts";
import { clearReloadMark } from "./reload-mark.ts";

// Dispatched when the API refuses the active branch, so the session can refresh and pick again.
export const BRANCH_REFUSED = "vyom:branch-refused";
// Dispatched when the session cannot be used any more (ended, shop suspended, user archived, password change due).
// The signed-in page reloads so the server layout can show the right screen; the detail is the API's message.
export const SESSION_ENDED = "vyom:session-ended";
const SESSION_ENDING_CODES: ReadonlySet<ErrorCode> = new Set(["UNAUTHENTICATED", "SHOP_SUSPENDED", "USER_ARCHIVED", "PASSWORD_CHANGE_REQUIRED"]);
// Set before SESSION_ENDED is sent, so a page that is about to reload knows it need not ask before it leaves.
// Only a page load clears it.
let sessionEnded = false;
export const sessionHasEnded = () => sessionEnded;

export class ApiError extends Error {
  readonly code: ErrorCode;
  readonly status: number;
  // What a refusal is about, for a form that points at it. Its shape depends on the code.
  readonly details?: Record<string, unknown>;

  constructor(code: ErrorCode, status: number, message: string, details?: Record<string, unknown>) {
    super(message);
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

// The text to show for a failed call. Only the API's own messages pass through; anything else becomes the generic one.
export function messageOf(error: unknown): string {
  return error instanceof ApiError ? error.message : ERROR_MESSAGES.INTERNAL;
}

const isErrorCode = (value: unknown): value is ErrorCode => typeof value === "string" && value in ERROR_STATUS;

// The error of a refused call. It also tells the page when the branch or the session is no longer good.
export function refusal(status: number, data: unknown): ApiError {
  const error = (data as { error?: { code?: unknown; message?: unknown; details?: Record<string, unknown> } } | null)?.error;
  const code = isErrorCode(error?.code) ? error.code : "INTERNAL";
  const message = typeof error?.message === "string" ? error.message : ERROR_MESSAGES[code];
  if (code === "BRANCH_NOT_ALLOWED") window.dispatchEvent(new Event(BRANCH_REFUSED));
  if (SESSION_ENDING_CODES.has(code)) {
    sessionEnded = true;
    window.dispatchEvent(new CustomEvent(SESSION_ENDED, { detail: message }));
  }
  return new ApiError(code, status, message, error?.details);
}

// Every call goes to /api on this origin; the Next.js proxy forwards it to the API.
// A Blob is sent as its own bytes, with its own type (the logo upload); anything else is sent as JSON.
// `branch`: for what is done in a branch other than the chosen one (an asset's own).
export async function api<T>(method: string, path: string, body?: unknown, branch?: string): Promise<T> {
  const headers: Record<string, string> = {};
  if (body instanceof Blob) headers["content-type"] = body.type;
  else if (body !== undefined) headers["content-type"] = "application/json";
  const branchId = branch ?? useBranch.getState().activeBranchId;
  if (branchId) headers["x-branch-id"] = branchId;

  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : body instanceof Blob ? body : JSON.stringify(body),
    });
  } catch {
    throw new ApiError("INTERNAL", 0, ERROR_MESSAGES.INTERNAL);
  }

  const data: unknown = await res.json().catch(() => null);
  if (!res.ok) throw refusal(res.status, data);
  clearReloadMark();
  return data as T;
}
