import { DEFAULT_THEME, themeProblem, themeTokens, type Theme } from "@/shared/theme.ts";

// Prints only fixed token names and hex values from themeTokens. Anything else stored for the shop falls back to the default.
export function themeCss(theme: Theme): string {
  const usable = themeProblem(theme) ? DEFAULT_THEME : theme;
  const lines = (dark: boolean) => Object.entries(themeTokens(usable, dark)).map(([name, value]) => `  --color-${name}: ${value};`).join("\n");
  // Paper is light, whatever the screen is.
  return `:root {\n${lines(false)}\n}\n@media screen {\n:root[data-theme="dark"] {\n${lines(true)}\n}\n}`;
}

// Rendered on the server, so the shop's colours are in the first paint.
export function ThemeStyle({ theme }: { theme: Theme }) {
  return <style>{themeCss(theme)}</style>;
}
