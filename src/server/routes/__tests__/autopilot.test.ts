import { Hono } from 'hono'
import { describe, expect, it } from 'vitest'
import { createAutopilot } from '../../autopilot/index.ts'
import { autopilotRoutes } from '../autopilot.ts'

// The routes take no token (nobody is signed in on the login page): they
// answer only this machine, and open browsers only on this machine's web app.

function setup(remote: string) {
  const launched: string[] = []
  const autopilot = createAutopilot({ launch: (_, origin) => (launched.push(origin), { onLine: () => {}, onExit: () => {}, stop: () => {} }) })
  const app = new Hono().route('/', autopilotRoutes({ autopilot, remoteAddress: () => remote }))
  const run = async (body: unknown) => (await app.request('/autopilot/run', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).status
  return { app, run, launched }
}

const S01 = { scenario: 'S01', watch: ['marek'] }

describe('who may play a demo', () => {
  it.each([
    ['this machine (IPv4)', '127.0.0.1', [200, 200]],
    ['this machine (IPv6)', '::1', [200, 200]],
    ['another machine on the network', '192.168.1.20', [403, 403]],
  ])('%s', async (_, remote, expected) => {
    const { app, run } = setup(remote)
    expect([(await app.request('/autopilot')).status, await run({ ...S01, origin: 'http://localhost:5173' })]).toEqual(expected)
  })
})

describe('what a run request must say', () => {
  it.each([
    ['the web app on this machine', 'http://localhost:5173', 200],
    ['127.0.0.1', 'http://127.0.0.1:5180', 200],
    ['another site', 'https://example.com', 400],
    ['a look-alike host', 'http://localhost.example.com', 400],
    ['no origin', undefined, 400],
  ])('origin: %s', async (_, origin, status) => {
    const { run, launched } = setup('127.0.0.1')
    expect({ status: await run({ ...S01, origin }), launched: launched.length }).toEqual({ status, launched: status === 200 ? 1 : 0 })
  })

  it('a second run while one plays is refused', async () => {
    const { run } = setup('127.0.0.1')
    expect([await run({ ...S01, origin: 'http://localhost:5173' }), await run({ ...S01, origin: 'http://localhost:5173' })]).toEqual([200, 409])
  })
})
