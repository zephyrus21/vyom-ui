import { describe, expect, it } from "vitest";
import { suggestSlug } from "./slug.ts";
import { slug as slugRule } from "@/shared/schemas.ts";

describe("suggestSlug", () => {
  it("turns a name into a shop code", () => {
    expect(suggestSlug("Café Mocha & Co.")).toBe("cafe-mocha-co");
  });

  it("gives an empty string when the name has no usable characters", () => {
    expect(suggestSlug("!!! ???")).toBe("");
    expect(suggestSlug("日本語")).toBe("");
  });

  it("cuts long output to 40 characters without a trailing hyphen", () => {
    const out = suggestSlug("The quick brown fox jumps over the lazy dog and keeps running far away");
    expect(out.length).toBeLessThanOrEqual(40);
    expect(out.endsWith("-")).toBe(false);
    expect(slugRule.safeParse(out).success).toBe(true);
  });
});
