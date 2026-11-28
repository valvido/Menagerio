import { expect, it } from 'vitest'
import { initialsOf } from './initials'

it.each([
  ['Lena Hartmann', 'LH'],
  ['Olena', 'O'],
  ['olena shevchenko', 'OS'],
  ['Jonas A.', 'JA'],
  ['Anna-Lena Zimmerman', 'AZ'],
  ['Sophie  Wendt ', 'SW'],
  ['Haustechnik Kowalczyk (Berlin)', 'HK'],
  ['Émile Zola', 'ÉZ'],
  ['', ''],
  ['  ', ''],
])('%j gives %j', (name, initials) => {
  expect(initialsOf(name)).toBe(initials)
})
