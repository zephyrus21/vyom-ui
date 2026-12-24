import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { HEADER, syncShared } from "./sync-shared.mjs";

function fixture(sourceFiles, destFiles = {}) {
  const root = mkdtempSync(join(tmpdir(), "sync-shared-"));
  const from = join(root, "api-shared");
  const to = join(root, "ui-shared");
  mkdirSync(from);
  mkdirSync(to);
  for (const [name, text] of Object.entries(sourceFiles)) writeFileSync(join(from, name), text);
  for (const [name, text] of Object.entries(destFiles)) writeFileSync(join(to, name), text);
  return { from, to };
}

describe("syncShared", () => {
  it("copies every non-test .ts file with the generated header and nothing else", () => {
    const { from, to } = fixture({ "errors.ts": "export const a = 1;\n", "errors.test.ts": "test\n", "notes.md": "x" });
    const result = syncShared({ from, to, check: false });
    expect(result.differences).toEqual([]);
    expect(readFileSync(join(to, "errors.ts"), "utf8")).toBe(HEADER + "export const a = 1;\n");
    expect(existsSync(join(to, "errors.test.ts"))).toBe(false);
    expect(existsSync(join(to, "notes.md"))).toBe(false);
  });

  it("check passes straight after a sync", () => {
    const { from, to } = fixture({ "theme.ts": "export const t = 2;\n" });
    syncShared({ from, to, check: false });
    expect(syncShared({ from, to, check: true }).differences).toEqual([]);
  });

  it("check fails and names the file when its content differs", () => {
    const { from, to } = fixture({ "theme.ts": "export const t = 2;\n" });
    syncShared({ from, to, check: false });
    writeFileSync(join(to, "theme.ts"), HEADER + "export const t = 3;\n");
    expect(syncShared({ from, to, check: true }).differences).toEqual(["differs: theme.ts"]);
  });

  it("check reports a missing file and a stale extra file", () => {
    const { from, to } = fixture({ "schemas.ts": "export {};\n" }, { "old.ts": HEADER + "export {};\n" });
    expect(syncShared({ from, to, check: true }).differences).toEqual(["missing: schemas.ts", "extra: old.ts"]);
  });

  it("writes nothing in check mode", () => {
    const { from, to } = fixture({ "schemas.ts": "export {};\n" });
    syncShared({ from, to, check: true });
    expect(existsSync(join(to, "schemas.ts"))).toBe(false);
  });
});
