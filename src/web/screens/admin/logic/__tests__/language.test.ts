import { describe, expect, it } from 'vitest'
import { guestLanguage, messagesToTranslate, translatedById, TRANSLATE_AT_MOST } from '../language'
import { aMessage } from './rows'

// The guest's language on the case page, and which of her messages are shown in English.

const at = (minute: number) => `2026-11-28T17:${String(minute).padStart(2, '0')}:00+01:00`
const guest = (id: string, minute: number, body: string) => aMessage({ id, created_at: at(minute), body })
const ITALIAN = guest('g1', 1, 'Ciao, il riscaldamento non funziona.')

describe('the guest\'s language', () => {
  it.each([
    ['from what she wrote, as an ISO code', [ITALIAN], 'it'],
    ['only her own words count, not the agent\'s', [ITALIAN, aMessage({ id: 'a1', created_at: at(2), author_kind: 'agent', body: 'Hi, the technician is coming and we will call you.' })], 'it'],
    ['unknown when she wrote too little to tell', [guest('g1', 1, 'ok')], null],
  ])('%s', (_, messages, expected) => {
    expect(guestLanguage(messages)).toBe(expected)
  })
})

describe('which messages are shown in English', () => {
  it.each([
    ['none when she writes English', 'en'],
    ['none when her language is unknown', null],
  ])('%s', (_, language) => {
    expect(messagesToTranslate([ITALIAN], language)).toEqual([])
  })

  it('only hers, oldest first, at most the latest ones', () => {
    const many = Array.from({ length: TRANSLATE_AT_MOST + 2 }, (_, i) => guest(`g${i}`, i, `Messaggio ${i}`)).reverse()
    const agent = aMessage({ id: 'a1', created_at: at(30), author_kind: 'agent', body: 'Arrivo.' })
    expect(messagesToTranslate([...many, agent], 'it').map((m) => m.id)).toEqual(Array.from({ length: TRANSLATE_AT_MOST }, (_, i) => `g${i + 2}`))
  })
})

describe('the English of each message', () => {
  it('keeps real translations and drops a message the model gave back unchanged or took for English', () => {
    const messages = [ITALIAN, guest('g2', 2, 'Grazie'), guest('g3', 3, 'Thanks')]
    const english = [
      { text: 'Hi, the heating does not work.', from: 'it' },
      { text: 'Grazie', from: 'it' },
      { text: 'Thanks', from: 'en' },
    ]
    expect(translatedById(messages, english)).toEqual(new Map([['g1', 'Hi, the heating does not work.']]))
  })
})
