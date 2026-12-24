import { describe, expect, it } from "vitest";
import { pickBranch } from "./branch-store.ts";

const branches = [{ id: "a" }, { id: "b" }];

describe("pickBranch", () => {
  it("returns the remembered branch while the user is still assigned to it", () => {
    expect(pickBranch(branches, "b")).toBe("b");
  });

  it("falls back to the first branch when the remembered one is no longer allowed", () => {
    expect(pickBranch(branches, "gone")).toBe("a");
  });

  it("falls back to the first branch when nothing is remembered", () => {
    expect(pickBranch(branches, null)).toBe("a");
  });

  it("returns null when the user has no branches", () => {
    expect(pickBranch([], "a")).toBeNull();
    expect(pickBranch([], null)).toBeNull();
  });
});
