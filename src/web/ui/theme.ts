// Day or night: the decision, without React. ThemeProvider.tsx wires it up.

export type Theme = 'light' | 'dark'
/** What the person chose. `system` follows prefers-color-scheme. */
export type ThemePreference = Theme | 'system'

export const THEME_STORAGE_KEY = 'menagerio.theme'

export function resolveTheme(preference: ThemePreference, systemPrefersDark: boolean): Theme {
  if (preference === 'system') return systemPrefersDark ? 'dark' : 'light'
  return preference
}

/** Reads a stored preference; anything unknown or missing means `system`. */
export function parsePreference(stored: string | null | undefined): ThemePreference {
  return stored === 'light' || stored === 'dark' || stored === 'system' ? stored : 'system'
}

/** The toggle always picks the theme opposite to what is shown now. */
export function toggledPreference(shown: Theme): ThemePreference {
  return shown === 'dark' ? 'light' : 'dark'
}
