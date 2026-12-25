// The colour class (globals.css) of a category: its place in the shop's list, round again after five.
export function toneOf(categoryId: string | null, categories: { id: string }[]): string {
  const at = categories.findIndex((c) => c.id === categoryId);
  return at < 0 ? "tone-none" : `tone-${at % 5}`;
}
