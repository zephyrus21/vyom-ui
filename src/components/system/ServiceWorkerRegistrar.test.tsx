// @vitest-environment jsdom
import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mount } from "@/test/dom.tsx";
import { ServiceWorkerRegistrar } from "./ServiceWorkerRegistrar.tsx";

afterEach(() => {
  vi.unstubAllEnvs();
  delete (navigator as { serviceWorker?: unknown }).serviceWorker;
});

const withWorker = (register: () => Promise<unknown>) => {
  const mock = vi.fn(register);
  Object.defineProperty(navigator, "serviceWorker", { value: { register: mock }, configurable: true });
  return mock;
};

describe("ServiceWorkerRegistrar", () => {
  it("registers /sw.js with the build's version in production", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("VYOM_SW_VERSION", "b7f3a2c1");
    const register = withWorker(async () => ({}));
    const view = mount(<ServiceWorkerRegistrar />);
    await act(async () => {});
    expect(register).toHaveBeenCalledWith("/sw.js?v=b7f3a2c1");
    view.unmount();
  });

  it("registers plain /sw.js when the build has no version", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("VYOM_SW_VERSION", "");
    const register = withWorker(async () => ({}));
    const view = mount(<ServiceWorkerRegistrar />);
    await act(async () => {});
    expect(register).toHaveBeenCalledWith("/sw.js");
    view.unmount();
  });

  it("does not register outside production", async () => {
    vi.stubEnv("NODE_ENV", "development");
    const register = withWorker(async () => ({}));
    const view = mount(<ServiceWorkerRegistrar />);
    await act(async () => {});
    expect(register).not.toHaveBeenCalled();
    view.unmount();
  });

  it("is silent when registration fails", async () => {
    vi.stubEnv("NODE_ENV", "production");
    withWorker(async () => Promise.reject(new Error("denied")));
    const view = mount(<ServiceWorkerRegistrar />);
    await act(async () => {});
    expect(view.container.innerHTML).toBe("");
    view.unmount();
  });

  it("does nothing where service workers are not available", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const view = mount(<ServiceWorkerRegistrar />);
    await act(async () => {});
    expect(view.container.innerHTML).toBe("");
    view.unmount();
  });
});
