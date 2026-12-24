import { logFailure } from "@/lib/log.ts";
import { getBranding, getLogoType } from "@/lib/server-api.ts";
import { slug as slugSchema, type Branding } from "@/shared/schemas.ts";
import { DEFAULT_THEME } from "@/shared/theme.ts";

const VYOM_ICONS = [
  { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
  { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
  { src: "/icons/icon-512-maskable.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
];

const DEFAULT_MANIFEST = {
  name: "Vyom",
  short_name: "Vyom",
  id: "/",
  start_url: "/",
  scope: "/",
  display: "standalone",
  background_color: DEFAULT_THEME.background,
  theme_color: DEFAULT_THEME.primary,
  icons: VYOM_ICONS,
};

// The label under the icon is short. Whole words are kept while they fit; a first word that is too long is cut by
// characters as people see them (graphemes), so an emoji or accented letter is never split.
const SHORT_NAME_MAX = 12;
const segmenter = new Intl.Segmenter("en", { granularity: "grapheme" });
const length = (text: string) => [...segmenter.segment(text)].length;

function shortName(name: string): string {
  const words = name.trim().split(/\s+/);
  let label = "";
  for (const word of words) {
    const next = label ? `${label} ${word}` : word;
    if (length(next) > SHORT_NAME_MAX) break;
    label = next;
  }
  if (label) return label;
  return [...segmenter.segment(words[0])].slice(0, SHORT_NAME_MAX).map((part) => part.segment).join("");
}

async function logoIcon(slug: string, logoUrl: string | null, incoming: Headers) {
  if (!logoUrl) return [];
  try {
    const type = await getLogoType(slug, incoming);
    // The size is left out: the API does not store it, and a wrong size is worse than none.
    return type ? [{ src: logoUrl, type }] : [];
  } catch (error) {
    logFailure("HEAD", "/public/shops/:slug/logo", error);
    return [];
  }
}

async function shopManifest(slug: string, incoming: Headers) {
  if (!slugSchema.safeParse(slug).success) return null;
  let shop: Branding | null;
  try {
    shop = await getBranding(slug, incoming);
  } catch (error) {
    logFailure("GET", "/public/shops/:slug", error);
    return null;
  }
  if (!shop) return null;
  const name = shop.name.trim();
  return {
    ...DEFAULT_MANIFEST,
    name,
    short_name: shortName(name),
    background_color: shop.theme.background,
    theme_color: shop.theme.primary,
    icons: [...VYOM_ICONS, ...(await logoIcon(slug, shop.logoUrl, incoming))],
  };
}

// Always 200: a malformed or unknown code, or an API that is down, gets the Vyom defaults.
// Briefly cached, so a new name or colour arrives within a minute.
export async function GET(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const manifest = (await shopManifest(slug, req.headers)) ?? DEFAULT_MANIFEST;
  return new Response(JSON.stringify(manifest), {
    headers: { "content-type": "application/manifest+json", "cache-control": "public, max-age=60" },
  });
}
