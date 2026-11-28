import { describe, expect, it } from 'vitest'
import { parsePreference, resolveTheme, toggledPreference } from './theme'

describe('which theme is shown', () => {
  it.each([
    ['system', false, 'light'],
    ['system', true, 'dark'],
    ['light', true, 'light'],
    ['dark', false, 'dark'],
  ] as const)('preference %s with a dark device %s shows %s', (preference, systemDark, theme) => {
    expect(resolveTheme(preference, systemDark)).toBe(theme)
  })
})

describe('a stored preference', () => {
  it.each([
    ['light', 'light'],
    ['dark', 'dark'],
    ['system', 'system'],
    [null, 'system'],
    [undefined, 'system'],
    ['', 'system'],
    ['DARK', 'system'],
    ['{"theme":"dark"}', 'system'],
  ] as const)('%j is read as %s', (stored, preference) => {
    expect(parsePreference(stored)).toBe(preference)
  })
})

describe('the toggle', () => {
  it('switches to the theme not shown, even when following the device', () => {
    expect(toggledPreference(resolveTheme('system', true))).toBe('light')
    expect(toggledPreference(resolveTheme('system', false))).toBe('dark')
  })
})
