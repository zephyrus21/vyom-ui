import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { DEFAULT_THEME, contrast, themeTokens, type TokenName } from "@/shared/theme.ts";
import { themeCss } from "./ThemeStyle.tsx";

const declarations = (css: string) => [...css.matchAll(/--color-([a-z-]+):\s*([^;]+);/g)].map((m) => ({ name: m[1], value: m[2].trim() }));

describe("themeCss", () => {
  it("prints the tokens themeTokens derives for the shop's colours", () => {
    const css = themeCss({ primary: "#1f5f99", background: "#fdf6ee" });
    const tokens = themeTokens({ primary: "#1f5f99", background: "#fdf6ee" });
    for (const [name, value] of Object.entries(tokens)) expect(css).toContain(`--color-${name}: ${value};`);
  });

  it("prints only hex values and fixed token names, whatever is stored", () => {
    const hostile = { primary: "red;}body{display:none}", background: "url(x)" };
    const css = themeCss(hostile);
    expect(css).toBe(themeCss(DEFAULT_THEME));
    for (const { value } of declarations(css)) expect(value).toMatch(/^#[0-9a-f]{6}$/);
    expect(css).not.toContain("display");
  });

  it("falls back to the default theme for colours that are not hex", () => {
    expect(themeCss({ primary: "#12345", background: "#fdf6ee" })).toBe(themeCss(DEFAULT_THEME));
  });
});

describe("globals.css @theme", () => {
  it("holds the default theme's tokens under the same names", () => {
    const css = readFileSync(fileURLToPath(new URL("../../app/globals.css", import.meta.url)), "utf8");
    const block = css.slice(css.indexOf("@theme {"), css.indexOf("}", css.indexOf("@theme {")));
    const defaults = themeTokens(DEFAULT_THEME);
    for (const name of Object.keys(defaults) as TokenName[]) {
      expect(block, name).toContain(`--color-${name}: ${defaults[name]};`);
    }
  });
});

describe("globals.css warning colours", () => {
  it("reads on its own ground", () => {
    const css = readFileSync(fileURLToPath(new URL("../../app/globals.css", import.meta.url)), "utf8");
    const value = (name: string) => css.match(new RegExp(`--color-${name}: (#[0-9a-f]{6});`))![1];
    expect([value("warn"), value("warn-bg")]).toEqual(["#4d3300", "#ffdf94"]);
    expect(contrast(value("warn"), value("warn-bg"))).toBeGreaterThanOrEqual(4.5);
  });
});

const globals = () => readFileSync(fileURLToPath(new URL("../../app/globals.css", import.meta.url)), "utf8");

describe("filled fields", () => {
  it("are a translucent fill, on which text and placeholder read on white and on grey", () => {
    expect(globals()).toContain("background: color-mix(in srgb, var(--color-ink) 5%, transparent);");
    expect(globals()).toMatch(/::placeholder[^{]*\{\s*color: var\(--color-ink-muted\);/);
    const t = themeTokens(DEFAULT_THEME);
    const over = (ground: string) =>
      "#" + [1, 3, 5].map((i) => Math.round(parseInt(ground.slice(i, i + 2), 16) * 0.95 + parseInt(t.ink.slice(i, i + 2), 16) * 0.05).toString(16).padStart(2, "0")).join("");
    for (const ground of [t.panel, t.surface]) {
      for (const text of [t.ink, t["ink-muted"]]) expect(contrast(text, over(ground))).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe("printed papers", () => {
  it("keep Figtree, on screen (the roll is measured there) and in the page's margin", () => {
    expect(globals()).toMatch(/#print-root \{[^}]*font-family: var\(--font-figtree\)/);
    expect(globals()).toMatch(/html\[data-printing\] \{\s*font-family: var\(--font-figtree\)/);
  });
});
