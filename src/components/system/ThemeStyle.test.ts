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

// The dark parts are worked out by the browser, from the shop's colour: here as it does it.
describe("the dark parts", () => {
  type Lab = [number, number, number];
  const lin = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  const gam = (v: number) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
  const lab = (hex: string): Lab => {
    const [r, g, b] = [1, 3, 5].map((i) => lin(parseInt(hex.slice(i, i + 2), 16) / 255));
    const [l, m, s] = [0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b, 0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b, 0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b].map(Math.cbrt);
    return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
  };
  const hexOf = ([L, a, b]: Lab) => {
    const [l, m, s] = [L + 0.3963377774 * a + 0.2158037573 * b, L - 0.1055613458 * a - 0.0638541728 * b, L - 0.0894841775 * a - 1.291485548 * b].map((v) => v ** 3);
    return "#" + [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s].map((v) => Math.round(Math.min(1, Math.max(0, gam(v))) * 255).toString(16).padStart(2, "0")).join("");
  };
  const mix = (a: string, share: number, b: string) => hexOf(lab(a).map((v, i) => v * share + lab(b)[i] * (1 - share)) as Lab);
  const over = (ground: string, alpha: number) => "#" + [1, 3, 5].map((i) => Math.round(parseInt(ground.slice(i, i + 2), 16) * (1 - alpha) + 255 * alpha).toString(16).padStart(2, "0")).join("");
  const part = (name: string) => globals().match(new RegExp(`--color-${name}: color-mix\\(in oklab, var\\(--color-(?:primary|deep-2)\\) (\\d+)%, (#[0-9a-f]{6})\\)`))!;

  it.each(["#7c4a1e", "#ffee00", "#ffffff", "#2e2e2e", "#00ffff", "#a3182b"])("carry white and muted text in a shop of %s", (shop) => {
    const dark = (name: string) => mix(shop, Number(part(name)[1]) / 100, part(name)[2]);
    const [, share, to] = globals().slice(globals().indexOf(".dark-panel {")).match(/--color-panel: color-mix\(in oklab, var\(--color-deep-2\) (\d+)%, (#[0-9a-f]{6})\)/)!;
    const muted = Number(globals().match(/--color-ink-muted: rgb\(255 255 255 \/ ([\d.]+)\)/)![1]);
    for (const ground of [dark("deep"), dark("deep-2"), over(dark("deep-2"), 0.08)]) expect(contrast(over(ground, muted), ground)).toBeGreaterThanOrEqual(4.5);
    // The buttons that lie on it.
    expect(contrast("#ffffff", mix(dark("deep-2"), Number(share) / 100, to))).toBeGreaterThanOrEqual(4.5);
    // The card itself, in the light and in the dark.
    for (const night of [false, true]) {
      const [L, x, y] = lab(themeTokens({ primary: shop, background: "#ffffff" }, night).primary);
      const card = (name: string) => {
        const [, l, cap, c] = globals().match(new RegExp(`--color-${name}: oklch\\(from var\\(--color-primary\\) min\\(l \\* ([\\d.]+), ([\\d.]+)\\) calc\\(c \\* ([\\d.]+)\\) h\\)`))!.map(Number);
        return hexOf([Math.min(L * l, cap), x * c, y * c]);
      };
      for (const ground of [card("deep"), card("deep-2"), over(card("deep-2"), 0.08)]) expect(contrast(over(ground, muted), ground)).toBeGreaterThanOrEqual(4.5);
      expect(contrast("#ffffff", mix(card("deep-2"), Number(share) / 100, to))).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe("the dark look", () => {
  const theme = { primary: "#1f5f99", background: "#fdf6ee" };
  const block = () => globals().slice(globals().indexOf(':root[data-theme="dark"] {'));
  const dark = (name: string) => block().match(new RegExp(`--color-${name}: (#[0-9a-f]{6});`))![1];

  it("is printed after the light one, for screens only: paper stays light", () => {
    const [light, night] = themeCss(theme).split("@media screen");
    expect(light).toContain(`--color-panel: ${themeTokens(theme).panel};`);
    expect(night).toContain(':root[data-theme="dark"]');
    for (const [name, value] of Object.entries(themeTokens(theme, true))) expect(night).toContain(`--color-${name}: ${value};`);
  });

  it("holds the default theme's dark tokens in globals.css", () => {
    for (const [name, value] of Object.entries(themeTokens(DEFAULT_THEME, true))) expect(dark(name), name).toBe(value);
  });

  it("has status words that read on their own ground, on the page and on a card, and chart parts that stand out", () => {
    const t = themeTokens(DEFAULT_THEME, true);
    for (const name of ["success", "danger", "warn"]) {
      for (const ground of [dark(`${name}-bg`), t.panel, t.surface]) expect(contrast(dark(name), ground), `${name} on ${ground}`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(t.ink, dark(`${name}-bg`)), name).toBeGreaterThanOrEqual(4.5);
    }
    for (const name of ["udhaar", "chart-card", "chart-rest"]) expect(contrast(dark(name), t.panel), name).toBeGreaterThanOrEqual(3);
    for (const n of [1, 2, 3, 4, 5]) expect(contrast(globals().match(new RegExp(`--color-chart-${n}: (#[0-9a-f]{6});`))![1], t.panel)).toBeGreaterThanOrEqual(3);
  });
});
