import { Hono } from 'hono'
import { describe, expect, it } from 'vitest'
import type { Actor } from '../../../domain/events'
import { phrasebookLanguage } from '../../language/index.ts'
import { languageRoutes } from '../language.ts'

// Who may use the case page's language help, and what reaches the language
// seam. How a text is rewritten or translated is tested with the language adapters.

const ACTORS: Record<string, Actor> = {
  aylin: { kind: 'colleague', personId: 'p-1', teamId: 't-1', role: 'admin' },
  jonas: { kind: 'colleague', personId: 'p-2', teamId: 't-2', role: 'management' },
  anna: { kind: 'guest', reservationId: 'rsv-1' },
}
const sessions = { actorFor: async (token: string) => ACTORS[token] ?? null }
const language = phrasebookLanguage([{ language: 'it', said: 'Il riscaldamento non funziona.', english: 'The heating does not work.' }])

async function post(token: string | null, path: string, body: unknown) {
  const app = new Hono().route('/', languageRoutes({ sessions, language }))
  const res = await app.request(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  })
  return { status: res.status, body: await res.json() }
}

describe('language routes', () => {
  it.each([
    ['no token', null, 401, 'invalid_session'],
    ['a guest', 'anna', 403, 'forbidden'],
    ['Property Management', 'jonas', 403, 'forbidden'],
  ])('%s may not use them', async (_, token, status, error) => {
    expect(await post(token, '/language/rewrite', { text: 'Hi.', how: 'shorter' })).toEqual({ status, body: { error } })
    expect(await post(token, '/language/translate', { texts: ['Hi.'], to: 'it' })).toEqual({ status, body: { error } })
  })

  it('an admin gets the draft shorter', async () => {
    expect(await post('aylin', '/language/rewrite', { text: 'He comes at 19:15. Heaters follow.', how: 'shorter' })).toEqual({ status: 200, body: { text: 'He comes at 19:15.' } })
  })

  it('an admin gets the guest\'s messages in English, each with the language it was in', async () => {
    expect(await post('aylin', '/language/translate', { texts: ['Il riscaldamento non funziona.', 'Grazie!'], to: 'en' })).toEqual({
      status: 200,
      body: { translations: [{ text: 'The heating does not work.', from: 'it' }, { text: 'Grazie!', from: 'en' }] },
    })
  })

  it.each([
    ['a rewrite that is neither shorter nor warmer', '/language/rewrite', { text: 'Hi.', how: 'louder' }],
    ['an empty draft', '/language/rewrite', { text: '  ', how: 'warmer' }],
    ['no texts', '/language/translate', { texts: [], to: 'en' }],
    ['more than 20 texts', '/language/translate', { texts: Array.from({ length: 21 }, () => 'Hi.'), to: 'en' }],
    ['a language that is not an ISO code', '/language/translate', { texts: ['Hi.'], to: 'Italian' }],
  ])('%s is invalid', async (_, path, body) => {
    expect(await post('aylin', path, body)).toMatchObject({ status: 400, body: { error: 'invalid' } })
  })
})
