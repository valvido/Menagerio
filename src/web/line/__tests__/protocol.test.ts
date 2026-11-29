import { describe, expect, it } from 'vitest'
import { initialProtocol, protocolStep, type LineRole, type ProtocolInput, type ProtocolState, type Signal } from '../protocol.ts'

// How the guest's and the colleague's browsers find each other on a direct call.

const ids = () => {
  let n = 0
  return () => `s${++n}`
}
const heard = (signal: Signal): ProtocolInput => ({ type: 'heard', signal })
const at = (role: LineRole, session: string | null = null): ProtocolState => ({ role, session })

describe('connecting', () => {
  it.each([
    ['the colleague joins and says ready', at('colleague'), { type: 'joined' }, at('colleague'), [{ do: 'send', signal: { from: 'colleague', type: 'ready' } }]],
    ['the guest joins and says ready', at('guest'), { type: 'joined' }, at('guest'), [{ do: 'send', signal: { from: 'guest', type: 'ready' } }]],
    ['the colleague hears the guest is ready and offers a new session', at('colleague'), heard({ from: 'guest', type: 'ready' }), at('colleague', 's1'), [{ do: 'offer', session: 's1' }]],
    ['the guest hears the colleague is ready and says ready back, so the colleague offers', at('guest'), heard({ from: 'colleague', type: 'ready' }), at('guest'), [{ do: 'send', signal: { from: 'guest', type: 'ready' } }]],
    ['the guest answers an offer and takes its session', at('guest'), heard({ from: 'colleague', type: 'offer', session: 's7', sdp: 'o' }), at('guest', 's7'), [{ do: 'accept', session: 's7', sdp: 'o' }]],
    ['the colleague takes the answer to the current offer', at('colleague', 's1'), heard({ from: 'guest', type: 'answer', session: 's1', sdp: 'a' }), at('colleague', 's1'), [{ do: 'answered', sdp: 'a' }]],
  ] as const)('%s', (_, state, input, next, actions) => {
    expect(protocolStep(state, input, ids())).toEqual({ state: next, actions })
  })

  it('the colleague never answers an offer, so the two never both offer', () => {
    expect(protocolStep(at('colleague', 's1'), heard({ from: 'guest', type: 'offer', session: 's9', sdp: 'o' }), ids())).toEqual({ state: at('colleague', 's1'), actions: [] })
  })
})

describe('stale and stray signals', () => {
  it.each([
    ['an answer to an older offer', at('colleague', 's2'), heard({ from: 'guest', type: 'answer', session: 's1', sdp: 'a' })],
    ['ice from an older session', at('guest', 's2'), heard({ from: 'colleague', type: 'ice', session: 's1', candidate: {} })],
    ['ice before any session', at('colleague'), heard({ from: 'guest', type: 'ice', session: 's1', candidate: {} })],
    ['its own ready, from another tab of the same person', at('colleague'), heard({ from: 'colleague', type: 'ready' })],
    ['a mode switch heard by the colleague', at('colleague', 's1'), heard({ from: 'guest', type: 'mode', mode: 'relayed' })],
  ] as const)('%s is ignored', (_, state, input) => {
    expect(protocolStep(state, input, ids())).toEqual({ state, actions: [] })
  })

  it('ice for the current session is added', () => {
    expect(protocolStep(at('guest', 's1'), heard({ from: 'colleague', type: 'ice', session: 's1', candidate: { c: 1 } }), ids())).toEqual({ state: at('guest', 's1'), actions: [{ do: 'ice', candidate: { c: 1 } }] })
  })
})

describe('drops and goodbyes', () => {
  it.each([
    ['the colleague offers again on a new session', at('colleague', 's1'), at('colleague', 's1b'), [{ do: 'offer', session: 's1b' }]],
    ['the guest asks for a new offer', at('guest', 's1'), at('guest'), [{ do: 'send', signal: { from: 'guest', type: 'ready' } }]],
  ] as const)('after a failed connection %s', (_, state, next, actions) => {
    expect(protocolStep(state, { type: 'failed' }, () => 's1b')).toEqual({ state: next, actions })
  })

  it('the other side saying bye hangs up and waits', () => {
    expect(protocolStep(at('guest', 's1'), heard({ from: 'colleague', type: 'bye' }), ids())).toEqual({ state: at('guest'), actions: [{ do: 'hangUp' }] })
  })

  it('the guest follows the colleague switching the call', () => {
    expect(protocolStep(at('guest', 's1'), heard({ from: 'colleague', type: 'mode', mode: 'relayed' }), ids())).toEqual({ state: at('guest', 's1'), actions: [{ do: 'mode', mode: 'relayed' }] })
  })

  it('a fresh protocol has no session', () => {
    expect(initialProtocol('guest')).toEqual(at('guest'))
  })
})
