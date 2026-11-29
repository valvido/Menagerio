import { describe, expect, it } from 'vitest'
import { BRIEF_LINES, briefInput } from '../brief'
import type { TimelineItem } from '../timeline'

// What the case page sends for the operator's brief: only what really happened.

const CASE = { title: 'Wifi down', guestName: 'Henrik Lund', unit: 'Kanalblick', holder: 'the agent', needsPerson: true, tickets: [] }

const message = (key: string, from: 'guest' | 'agent', body: string, draft: 'open' | 'sent' | 'dismissed' | null = null): TimelineItem => ({
  type: 'message', key, at: '2026-11-28T09:00:00Z', from, author: from, body, photos: [], internal: false, draft, fromDraft: false,
})
const event = (key: string, summary: string): TimelineItem => ({ type: 'event', key, at: '2026-11-28T09:00:00Z', summary, internal: true, actor: 'agent' })

describe('the brief input', () => {
  it('keeps messages and steps in order, and leaves out every agent draft and empty line', () => {
    const timeline = [
      message('m1', 'guest', 'The wifi is down.'),
      event('e1', 'Opened: Wifi down'),
      message('m2', 'agent', 'Unplug the router.', 'open'),
      message('m3', 'agent', 'Old idea.', 'dismissed'),
      message('m4', 'agent', 'Sent through a draft.', 'sent'),
      message('m5', 'agent', 'Sent through a draft.'),
      message('m6', 'guest', '   '),
    ]
    expect(briefInput(CASE, timeline)).toEqual({
      ...CASE,
      lines: [
        { who: 'guest', text: 'The wifi is down.', internal: false },
        { who: 'event', text: 'Opened: Wifi down', internal: true },
        { who: 'agent', text: 'Sent through a draft.', internal: false },
      ],
    })
  })

  it('sends only the newest lines the server takes', () => {
    const timeline = Array.from({ length: BRIEF_LINES + 5 }, (_, i) => message(`m${i}`, 'guest', `line ${i}`))
    const lines = briefInput(CASE, timeline).lines
    expect([lines.length, lines[0]?.text]).toEqual([BRIEF_LINES, 'line 5'])
  })

  it('names an unknown guest instead of sending a blank name', () => {
    expect(briefInput({ ...CASE, guestName: ' ' }, []).guestName).toBe('Unverified contact')
  })
})
