import { describe, expect, it } from 'vitest'
import { scrubQuery } from '../index.ts'

describe('scrubQuery keeps guests personal data off the web', () => {
  it.each([
    ['a plain local question stays as it is', 'pharmacy open now near Lindenstraße Berlin', [], 'pharmacy open now near Lindenstraße Berlin'],
    ['the guest name is removed, first and last, in any case', 'Pharmacy for anna zielińska in Berlin', ['Anna Zielińska'], 'Pharmacy for in Berlin'],
    ['a name inside another word is kept', 'Annapolis pharmacy', ['Anna'], 'Annapolis pharmacy'],
    ['an email address is removed', 'contact anna@example.com about the heater manual', [], 'contact about the heater manual'],
    ['a phone number is removed', 'call +49 171 39200 55 locksmith Berlin', [], 'call locksmith Berlin'],
    ['an Airbnb booking code is removed', 'booking HMABC12345 late check-in Berlin', [], 'booking late check-in Berlin'],
    ['a Booking.com code is removed', 'reservation 4012345678 parking Vienna', [], 'reservation parking Vienna'],
    ['a direct booking code is removed', 'DIR-2026-0042 garage opening hours', [], 'garage opening hours'],
    ['our record ids are removed', 'rsv-3eeb36b503f1 C-2040 boiler reset Vaillant', [], 'boiler reset Vaillant'],
  ])('%s', (_, query, names, expected) => {
    expect(scrubQuery(query, names)).toBe(expected)
  })

  it.each([
    ['a code named as such', 'key box code 2580 is wrong', [], 'key box is wrong'],
    ['a pin', 'keypad pin: 4821 blinks red', [], 'keypad blinks red'],
    ["one of the stay's door codes on its own", 'nuki 948688 battery', ['948688'], 'nuki battery'],
  ])('door codes never leave: %s', (_, query, secrets, expected) => {
    expect(scrubQuery(query, [], secrets)).toBe(expected)
  })

  it('answers null when nothing worth searching is left', () => {
    expect(scrubQuery('Anna Zielińska +49 171 39200 55', ['Anna Zielińska'])).toBeNull()
  })
})
