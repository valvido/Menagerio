import { describe, expect, it } from 'vitest'
import type { CaseOutcome } from '../../../domain/events'
import { ApiError, createApi, createStayReader, type ApiDeps } from '../client.ts'

const OUTCOME: CaseOutcome = {
  eventId: 'evt-1',
  repeated: false,
  replies: [{ reservationId: 'rsv-198d6c3f0eda', caseId: 'C-2040', text: 'I am on it.' }],
  drafts: [],
  changed: { cases: ['C-2040'], jobs: [] },
  handedToPerson: [],
}

const SAID = { type: 'guest.said', reservationId: 'rsv-198d6c3f0eda', text: 'The door won’t open', channel: 'chat' } as const

type Answer = Response | 'network-error' | 'stall'
type Call = { url: string; method?: string; authorization?: string; body: Record<string, unknown> }

/** A server that answers each request with the next answer in line, and records what it got. */
function setup(answers: Answer[], overrides: Partial<ApiDeps> = {}) {
  const calls: Call[] = []
  const waits: number[] = []
  let ids = 0
  const send = createApi({
    fetch: async (url, init) => {
      calls.push({
        url,
        method: init.method,
        authorization: (init.headers as Record<string, string>).authorization,
        body: JSON.parse(String(init.body)),
      })
      const answer = answers.shift()
      if (answer === 'stall') {
        // A server that never answers: only the request's signal ends the wait.
        return new Promise<Response>((_, reject) => init.signal?.addEventListener('abort', () => reject(init.signal?.reason)))
      }
      if (!answer || answer === 'network-error') throw new TypeError('Failed to fetch')
      return answer
    },
    accessToken: async () => 'token-1',
    newId: () => `evt-${++ids}`,
    wait: async (ms) => void waits.push(ms),
    retryDelaysMs: [10, 20],
    ...overrides,
  })
  return { send, calls, waits }
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

const failure = (promise: Promise<unknown>) =>
  promise.then(
    () => null,
    (error: ApiError) => ({ reason: error.reason, status: error.status, issues: error.issues }),
  )

describe('sending an event', () => {
  it('posts the event with a new id and the session token, and answers with the outcome', async () => {
    const { send, calls } = setup([json(200, OUTCOME)])
    const outcome = await send(SAID)
    expect({ outcome, calls }).toEqual({
      outcome: OUTCOME,
      calls: [{ url: '/api/events', method: 'POST', authorization: 'Bearer token-1', body: { ...SAID, id: 'evt-1' } }],
    })
  })

  it('uses the id it is given, so the same event can be sent again', async () => {
    const { send, calls } = setup([json(200, OUTCOME)])
    await send(SAID, { id: 'evt-chosen' })
    expect(calls[0].body.id).toBe('evt-chosen')
  })

  it('retries network and server errors with the same event id', async () => {
    const { send, calls, waits } = setup(['network-error', json(503, {}), json(200, OUTCOME)])
    await expect(send(SAID)).resolves.toEqual(OUTCOME)
    expect({ ids: calls.map((c) => c.body.id), waits }).toEqual({ ids: ['evt-1', 'evt-1', 'evt-1'], waits: [10, 20] })
  })

  it('gives up an attempt that stalls past the timeout and retries it with the same event id', async () => {
    const { send, calls } = setup(['stall', json(200, OUTCOME)], { timeoutMs: 5 })
    await expect(send(SAID)).resolves.toEqual(OUTCOME)
    expect(calls.map((c) => c.body.id)).toEqual(['evt-1', 'evt-1'])
  })

  it('gives up as unavailable after the last retry', async () => {
    const { send, calls } = setup([json(500, {}), json(502, {}), json(503, {})])
    expect(await failure(send(SAID))).toEqual({ reason: 'unavailable', status: 503, issues: [] })
    expect(calls).toHaveLength(3)
  })

  it.each([
    ['a malformed event is invalid', 400, { error: 'invalid', issues: ['text: Too small'] }, 'invalid', ['text: Too small']],
    ['a session the server refuses is signed out', 401, { error: 'invalid_session' }, 'signed_out', ['invalid_session']],
    ['an event this sender may not raise is forbidden', 403, { error: 'forbidden', issues: ['guest may not send staff.said'] }, 'forbidden', ['guest may not send staff.said']],
  ])('%s, and is not retried', async (_, status, body, reason, issues) => {
    const { send, calls } = setup([json(status, body), json(200, OUTCOME)])
    expect(await failure(send(SAID))).toEqual({ reason, status, issues })
    expect(calls).toHaveLength(1)
  })

  it('without a session nothing is sent', async () => {
    const { send, calls } = setup([json(200, OUTCOME)], { accessToken: async () => null })
    expect(await failure(send(SAID))).toEqual({ reason: 'signed_out', status: null, issues: [] })
    expect(calls).toHaveLength(0)
  })

  it('takes a fresh token for each retry, so a refreshed session is used', async () => {
    const tokens = ['token-old', 'token-new']
    const { send, calls } = setup(['network-error', json(200, OUTCOME)], { accessToken: async () => tokens.shift() ?? null })
    await send(SAID)
    expect(calls.map((c) => c.authorization)).toEqual(['Bearer token-old', 'Bearer token-new'])
  })
})

describe('reading the stay', () => {
  const reader = (answer: Response | 'network-error', token: string | null = 'token-1') =>
    createStayReader({
      fetch: async () => {
        if (answer === 'network-error') throw new TypeError('Failed to fetch')
        return answer
      },
      accessToken: async () => token,
    })

  it.each([
    ['a session the server refuses is signed out', reader(json(401, { error: 'invalid_session' })), 'signed_out'],
    ['no session is signed out', reader(json(200, {}), null), 'signed_out'],
    ['a server error is unavailable', reader(json(500, {})), 'unavailable'],
    ['no network is unavailable', reader('network-error'), 'unavailable'],
  ])('%s', async (_, getStay, reason) => {
    expect((await failure(getStay()))?.reason).toBe(reason)
  })
})
