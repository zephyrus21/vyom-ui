// The longest shop code the shared rule allows (see slug in src/shared/schemas.ts).
const MAX_LENGTH = 40;

// Accents fold to their base letter, other characters become hyphens, and the result is cut without a trailing hyphen.
export function suggestSlug(name: string): string {
  return name
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, MAX_LENGTH)
    .replace(/-+$/, "");
}
