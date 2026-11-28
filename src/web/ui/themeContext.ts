import { createContext, useContext } from 'react'
import type { Theme, ThemePreference } from './theme'

export interface ThemeState {
  /** What is shown now. */
  theme: Theme
  /** What the person chose; `system` follows the device. */
  preference: ThemePreference
  setPreference: (preference: ThemePreference) => void
  /** Switch to the other theme and remember it. */
  toggle: () => void
}

export const ThemeContext = createContext<ThemeState | null>(null)

export function useTheme(): ThemeState {
  const state = useContext(ThemeContext)
  if (!state) throw new Error('useTheme needs a <ThemeProvider> above it.')
  return state
}
