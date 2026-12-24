// Runs once when the Node server starts. In production the API limits logins per client address. Without
// CLIENT_IP_HEADER, every visitor arrives from this server's address, so they share one limit. Say so at start-up.
export function register(): void {
  if (process.env.NEXT_RUNTIME !== "nodejs" || process.env.NODE_ENV !== "production") return;
  if (!process.env.CLIENT_IP_HEADER) {
    console.error(
      "CLIENT_IP_HEADER is not set. Every visitor now shares one login limit at the API, so one wrong guesser can lock out the rest. Set it to the header your hosting edge sets to the client IP (see README).",
    );
  }
}
