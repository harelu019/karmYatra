/** Sentence capitalization preserves the rest of the title, including acronyms. */
export function normalizeTaskTitle(title: string, capitalize: boolean): string {
  const trimmed = title.trim();
  if (!capitalize) return trimmed;
  return trimmed.replace(/\p{L}/u, (letter) => letter.toLocaleUpperCase());
}
