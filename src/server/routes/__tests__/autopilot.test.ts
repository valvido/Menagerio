import { Hono } from 'hono'
import { describe, expect, it } from 'vitest'
import { createAutopilot } from '../../autopilot/index.ts'
import { autopilotRoutes } from '../autopilot.ts'

// The routes take no token (nobody is signed in on the login page): they
// answer only this machine, addressed as this machine, and start or stop a run
// only when the browser says the request comes from this machine's web app.

function setup(remote: string) {
  const launched: string[] = []
  const autopilot = createAutopilot({ launch: (_, origin) => (launched.push(origin), { onLine: () => {}, onExit: () => {}, stop: () => {} }) })
  const app = new Hono().route('/', autopilotRoutes({ autopilot, remoteAddress: () => remote }))
  const LOCAL = { host: 'localhost:5173', origin: 'http://localhost:5173', 'content-type': 'application/json' }
  const run = async (body: unknown, headers: Record<string, string | undefined> = {}) =>
    (await app.request('/autopilot/run', { method: 'POST', headers: present({ ...LOCAL, ...headers }), body: JSON.stringify(body) })).status
  const get = async (headers: Record<string, string> = {}) => (await app.request('/autopilot', { headers: { host: LOCAL.host, ...headers } })).status
  const stop = async (headers: Record<string, string | undefined> = {}) =>
    (await app.request('/autopilot/stop', { method: 'POST', headers: present({ host: LOCAL.host, origin: LOCAL.origin, ...headers }) })).status
  return { app, run, get, stop, launched }
}

const S01 = { scenario: 'S01', watch: ['marek'] }

/** Headers without the ones a test leaves out. */
function present(headers: Record<string, string | undefined>): Record<string, string> {
  return Object.fromEntries(Object.entries(headers).filter((e): e is [string, string] => e[1] !== undefined))
}

describe('who may play a demo', () => {
  it.each([
    ['this machine (IPv4)', '127.0.0.1', [200, 200]],
    ['this machine (IPv6)', '::1', [200, 200]],
    ['another machine on the network', '192.168.1.20', [403, 403]],
  ])('%s', async (_, remote, expected) => {
    const { get, run } = setup(remote)
    expect([await get(), await run(S01)]).toEqual(expected)
  })

  it.each([
    ['localhost', 'localhost:5173', 200],
    ['127.0.0.1', '127.0.0.1:8787', 200],
    ['[::1]', '[::1]:8787', 200],
    ['a site that resolves to this machine (DNS rebinding)', 'evil.example', 403],
    ['a look-alike host', 'localhost.evil.example', 403],
  ])('addressed to %s', async (_, host, status) => {
    const { get, run, launched } = setup('127.0.0.1')
    expect({ get: await get({ host }), run: await run(S01, { host }), launched: launched.length }).toEqual({ get: status, run: status, launched: status === 200 ? 1 : 0 })
  })
})

describe('what a run request must say', () => {
  it.each([
    ['the web app on this machine', 'http://localhost:5173', 200],
    ['127.0.0.1', 'http://127.0.0.1:5180', 200],
    ['another site', 'https://example.com', 403],
    ['a look-alike host', 'http://localhost.example.com', 403],
    ['no Origin header', undefined, 403],
  ])('Origin: %s', async (_, origin, status) => {
    const { run, launched } = setup('127.0.0.1')
    expect({ status: await run(S01, { origin }), launched }).toEqual({ status, launched: status === 200 ? [origin] : [] })
  })

  it('an origin written in the body is not believed', async () => {
    const { run, launched } = setup('127.0.0.1')
    expect({ status: await run({ ...S01, origin: 'http://localhost:5173' }, { origin: 'https://evil.example' }), launched }).toEqual({ status: 403, launched: [] })
  })

  it('a body not sent as JSON is refused (a cross-site form or no-cors fetch)', async () => {
    const { run, launched } = setup('127.0.0.1')
    expect({ status: await run(S01, { 'content-type': 'text/plain' }), launched: launched.length }).toEqual({ status: 400, launched: 0 })
  })

  it('stop needs the web app on this machine too', async () => {
    const { stop } = setup('127.0.0.1')
    expect([await stop(), await stop({ origin: 'https://evil.example' }), await stop({ origin: undefined })]).toEqual([200, 403, 403])
  })

  it('a second run while one plays is refused', async () => {
    const { run } = setup('127.0.0.1')
    expect([await run(S01), await run(S01)]).toEqual([200, 409])
  })
})
