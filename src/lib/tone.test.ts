import { describe, expect, it } from "vitest";
import { toneOf } from "./tone.ts";

const categories = ["a", "b", "c", "d", "e", "f"].map((id) => ({ id }));

describe("toneOf", () => {
  it("colours a category by its place, round again after five", () => {
    expect(toneOf("a", categories)).toBe("tone-0");
    expect(toneOf("e", categories)).toBe("tone-4");
    expect(toneOf("f", categories)).toBe("tone-0");
  });

  it("has no colour without a category or for an unknown one", () => {
    expect(toneOf(null, categories)).toBe("tone-none");
    expect(toneOf("z", categories)).toBe("tone-none");
  });
});
