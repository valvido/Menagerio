import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { Button } from './Button'
import { Icon } from './Icon'
import { cx } from './internal/cx'
import { parsePreference, resolveTheme, THEME_STORAGE_KEY, toggledPreference, type ThemePreference } from './theme'
import { ThemeContext, useTheme, type ThemeState } from './themeContext'

/** Where the preference is kept. `null` keeps it in memory only. */
export type ThemeStorage = Pick<Storage, 'getItem' | 'setItem'> | null

function browserStorage(): ThemeStorage {
  try {
    return window.localStorage
  } catch {
    return null
  }
}

function read(storage: ThemeStorage): ThemePreference {
  try {
    return parsePreference(storage?.getItem(THEME_STORAGE_KEY))
  } catch {
    return 'system'
  }
}

const DARK_QUERY = '(prefers-color-scheme: dark)'

function systemDark(): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia(DARK_QUERY).matches
}

export interface ThemeProviderProps {
  children: ReactNode
  /** Defaults to localStorage. */
  storage?: ThemeStorage
  className?: string
}

/**
 * The design-system root (`.ar`, plus `.dark` at night). Follows the device
 * until the person picks a theme, then remembers their choice.
 */
export function ThemeProvider({ children, storage = browserStorage(), className }: ThemeProviderProps) {
  const [preference, setPreferenceState] = useState<ThemePreference>(() => read(storage))
  const [prefersDark, setPrefersDark] = useState(systemDark)

  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return
    const query = window.matchMedia(DARK_QUERY)
    const onChange = () => setPrefersDark(query.matches)
    query.addEventListener('change', onChange)
    return () => query.removeEventListener('change', onChange)
  }, [])

  const theme = resolveTheme(preference, prefersDark)

  // The page behind the app (overscroll, margins) follows the theme too.
  useEffect(() => {
    document.documentElement.dataset.theme = theme
  }, [theme])

  const setPreference = useCallback(
    (next: ThemePreference) => {
      setPreferenceState(next)
      try {
        storage?.setItem(THEME_STORAGE_KEY, next)
      } catch {
        // Private mode or blocked storage: the choice lasts for this visit.
      }
    },
    [storage],
  )

  const value = useMemo<ThemeState>(
    () => ({ theme, preference, setPreference, toggle: () => setPreference(toggledPreference(theme)) }),
    [theme, preference, setPreference],
  )

  return (
    <ThemeContext.Provider value={value}>
      <div className={cx('ar', theme === 'dark' && 'dark', 'ui-root', className)}>{children}</div>
    </ThemeContext.Provider>
  )
}

/** Switches between day and night. Icon only, or with a word (`withText`) as on login. */
export function ThemeToggle({ withText = false, size = 'sm' }: { withText?: boolean; size?: 'sm' | 'md' }) {
  const { theme, toggle } = useTheme()
  const next = theme === 'dark' ? 'light' : 'dark'
  const label = `Switch to ${next} theme`
  if (withText) {
    return (
      <Button size={size} onClick={toggle}>
        {next === 'dark' ? 'Night theme' : 'Day theme'}
      </Button>
    )
  }
  return <Button size={size} onClick={toggle} label={label} icon={<Icon name={next === 'dark' ? 'moon' : 'sun'} size={16} />} />
}
