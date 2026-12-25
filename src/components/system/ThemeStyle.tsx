import { DEFAULT_THEME, themeProblem, themeTokens, type Theme } from "@/shared/theme.ts";

// Prints only fixed token names and hex values from themeTokens. Anything else stored for the shop falls back to the default.
export function themeCss(theme: Theme): string {
  const usable = themeProblem(theme) ? DEFAULT_THEME : theme;
  const lines = Object.entries(themeTokens(usable)).map(([name, value]) => `  --color-${name}: ${value};`);
  return `:root {\n${lines.join("\n")}\n}`;
}

// Rendered on the server, so the shop's colours are in the first paint.
export function ThemeStyle({ theme }: { theme: Theme }) {
  return <style>{themeCss(theme)}</style>;
}
