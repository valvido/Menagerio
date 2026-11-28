import { describe, expect, it } from 'vitest'
import { MAX_SPOKEN_CHARS, spokenPart } from '../spoken.ts'

describe('how much of a reply is spoken', () => {
  it('a normal reply is spoken whole', () => {
    expect(spokenPart('The cleaner is on her way. She will be there by 18:40.')).toBe('The cleaner is on her way. She will be there by 18:40.')
  })

  it('a very long reply is cut after the last sentence that fits', () => {
    const part = spokenPart('Short one. '.repeat(200))
    expect({ fits: part.length <= MAX_SPOKEN_CHARS, cutAtSentence: part.endsWith('one.'), long: part.length > MAX_SPOKEN_CHARS - 12 }).toEqual({ fits: true, cutAtSentence: true, long: true })
  })

  it('one endless sentence is cut at the limit', () => {
    expect(spokenPart('a'.repeat(5000)).length).toBe(MAX_SPOKEN_CHARS)
  })
})
