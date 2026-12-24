import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";
import { POST } from "./[...path]/route.ts";

// A real server and the real fetch: a POST with a body must reach the API (the 502 regression was a body that never got sent).
describe("proxy against a real HTTP server", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("delivers a POST body and the proxy secret to the API", async () => {
    let received = "";
    const server = createServer((req: IncomingMessage, res: ServerResponse) => {
      let data = "";
      req.setEncoding("utf8");
      req.on("data", (chunk: string) => (data += chunk));
      req.on("end", () => {
        received = `${req.method} ${req.url} ${req.headers["x-proxy-secret"]} ${data}`;
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ ok: true }));
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    try {
      const { port } = server.address() as AddressInfo;
      vi.stubEnv("API_URL", `http://127.0.0.1:${port}`);
      vi.stubEnv("PROXY_SECRET", "s".repeat(32));
      const res = await POST(
        new Request("http://ui.test/api/auth/login?x=1", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: '{"slug":"bakers"}',
        }),
      );
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ ok: true });
      expect(received).toBe(`POST /auth/login?x=1 ${"s".repeat(32)} {"slug":"bakers"}`);
    } finally {
      server.close();
    }
  });
});
