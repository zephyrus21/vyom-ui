import { ApiError } from "./api.ts";

// Server-side failure log. Writes the method, the path without its query and the error text. Never headers, cookies or bodies.
// An ApiError is a normal answer from the API, not a failure, so it is not logged.
export function logFailure(method: string, path: string, error: unknown): void {
  if (error instanceof ApiError) return;
  const cause = error instanceof Error && error.cause instanceof Error ? ` (${error.cause.message})` : "";
  const text = error instanceof Error ? error.message : String(error);
  console.error(`${method} ${path} failed: ${text}${cause}`);
}
