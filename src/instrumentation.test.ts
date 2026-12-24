import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { register } from "./instrumentation.ts";

beforeEach(() => {
  vi.stubEnv("NEXT_RUNTIME", "nodejs");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("start-up check for CLIENT_IP_HEADER", () => {
  it("logs one error in production when it is unset, naming the variable", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("CLIENT_IP_HEADER", "");
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    register();
    expect(log).toHaveBeenCalledTimes(1);
    expect(String(log.mock.calls[0][0])).toContain("CLIENT_IP_HEADER");
  });

  it("stays quiet when the header is set in production", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("CLIENT_IP_HEADER", "x-real-ip");
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    register();
    expect(log).not.toHaveBeenCalled();
  });

  it("stays quiet outside production, where the socket address is fine", () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("CLIENT_IP_HEADER", "");
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    register();
    expect(log).not.toHaveBeenCalled();
  });

  it("does nothing on the edge runtime", () => {
    vi.stubEnv("NEXT_RUNTIME", "edge");
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("CLIENT_IP_HEADER", "");
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    register();
    expect(log).not.toHaveBeenCalled();
  });
});
