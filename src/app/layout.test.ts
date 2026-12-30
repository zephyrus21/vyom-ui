import { expect, it, vi } from "vitest";

vi.mock("next/font/google", () => new Proxy({}, { has: () => true, get: (_, key) => (key === "then" ? undefined : () => ({ variable: "" })) }));
vi.mock("next/font/local", () => ({ default: () => ({ variable: "" }) }));

it("keeps the page from zooming in when a text box is tapped", async () => {
  const { viewport } = await import("./layout.tsx");
  expect(viewport).toMatchObject({ width: "device-width", initialScale: 1, maximumScale: 1 });
});
