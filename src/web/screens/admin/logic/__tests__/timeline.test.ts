import { describe, expect, it } from 'vitest'
import { caseTimeline, openDraft } from '../timeline'
import { aMessage, anEvent, AYLIN } from './rows'

describe('a case timeline', () => {
  it('puts messages and events in time order, marks internal ones, and a message before an event at the same moment', () => {
    const guest = aMessage({ id: 'm1', created_at: '2026-11-28T17:00:00+01:00' })
    const draft = aMessage({ id: 'm2', created_at: '2026-11-28T17:05:00+01:00', author_kind: 'agent', visibility: 'internal', draft_status: 'sent', body: 'Hi Anna' })
    const sent = aMessage({
      id: 'm3',
      created_at: '2026-11-28T17:06:00+01:00',
      author_kind: 'colleague',
      author_person_id: AYLIN,
      author_name: 'Aylin',
      body: 'Hi Anna, Aylin here',
      draft_id: 'm2',
    })
    const opened = anEvent({ id: 7, occurred_at: '2026-11-28T17:00:00+01:00' })

    expect(caseTimeline([sent, draft, guest], [opened])).toEqual([
      { type: 'message', key: 'm-m1', at: guest.created_at, from: 'guest', author: 'Guest', body: guest.body, internal: false, draft: null, fromDraft: false },
      { type: 'event', key: 'e-7', at: opened.occurred_at, summary: opened.summary, internal: true, actor: 'agent' },
      { type: 'message', key: 'm-m2', at: draft.created_at, from: 'agent', author: 'Agent draft', body: 'Hi Anna', internal: true, draft: 'sent', fromDraft: false },
      { type: 'message', key: 'm-m3', at: sent.created_at, from: 'colleague', author: 'Aylin', body: sent.body, internal: false, draft: null, fromDraft: true },
    ])
  })

  it('the open draft is the newest open one; sent and dismissed drafts are not offered again', () => {
    const drafts = [
      aMessage({ id: 'd1', created_at: '2026-11-28T17:00:00+01:00', author_kind: 'agent', visibility: 'internal', draft_status: 'open' }),
      aMessage({ id: 'd2', created_at: '2026-11-28T17:10:00+01:00', author_kind: 'agent', visibility: 'internal', draft_status: 'open' }),
      aMessage({ id: 'd3', created_at: '2026-11-28T17:20:00+01:00', author_kind: 'agent', visibility: 'internal', draft_status: 'dismissed' }),
    ]
    expect([openDraft(drafts)?.id, openDraft(drafts.slice(2))]).toEqual(['d2', null])
  })

  it('attaches Playbook Brain citations parsed from knowledge_used events', () => {
    const used = anEvent({
      id: 9,
      occurred_at: '2026-11-28T17:01:00+01:00',
      kind: 'knowledge_used',
      summary: 'Checked Playbook Brain (Internet): Kanalblick 1.2 internet',
      data: {
        topic: 'Internet',
        sources: [{ id: 'knowledge:kb-wifi', title: 'Kanalblick 1.2 internet', kind: 'Knowledge entry', needsChecking: true }],
      },
    })
    const [entry] = caseTimeline([], [used])
    expect(entry).toMatchObject({
      type: 'event',
      summary: 'Checked Playbook Brain (Internet): Kanalblick 1.2 internet',
      citations: [{ id: 'knowledge:kb-wifi', title: 'Kanalblick 1.2 internet', kind: 'Knowledge entry', needsChecking: true }],
    })
  })
})
