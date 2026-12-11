/** Theme ids are persisted; keep existing ids stable when adding palettes. */
export const THEME_REGISTRY = [
  { id: 'light', label: 'Light Mode', family: 'light' },
  { id: 'dark', label: 'Dark Mode (Deep violet)', family: 'dark' },
] as const;

export type ThemeId = (typeof THEME_REGISTRY)[number]['id'];
export type ThemePreference = ThemeId | 'system';
export type ThemeFamily = 'light' | 'dark';
export const THEME_IDS = THEME_REGISTRY.map(theme => theme.id);
export const THEME_CLASS_NAMES = Object.fromEntries(THEME_REGISTRY.map(theme => [theme.id, theme.family]));
export const THEME_OPTIONS = [
  { value: 'system', label: 'System Default' },
  ...THEME_REGISTRY.map(theme => ({ value: theme.id, label: theme.label })),
];

export function themeFamily(theme: string | undefined, systemTheme: string | undefined = 'light'): ThemeFamily {
  const id = !theme || theme === 'system' ? systemTheme : theme;
  return THEME_REGISTRY.find(entry => entry.id === id)?.family ?? 'light';
}

/** Quick toggle intentionally switches to the baseline palette of the opposite family. */
export function oppositeTheme(theme: string | undefined, systemTheme?: string): ThemeId {
  return themeFamily(theme, systemTheme) === 'dark' ? 'light' : 'dark';
}
