import { DEFAULT_THEME, type Theme } from "@/shared/theme.ts";

// Pages without a shop pass null and get the Vyom defaults. The manifest is requested without cookies, so it is addressed by shop code.
export function AppManifest({ slug, theme }: { slug: string | null; theme: Theme }) {
  return (
    <>
      <link rel="manifest" href={`/manifest/${slug ?? "_"}`} />
      <meta name="theme-color" content={theme.primary} />
    </>
  );
}
