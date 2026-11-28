import { describe, expect, it } from 'vitest'
import { brainNodeUrl, citationsFromEventData, citationsFromKnowledge } from '../index.ts'

describe('Playbook Brain citations', () => {
  it('orders announcements first, then flagged/checkFirst facts, then other facts, deduped and capped', () => {
    const citations = citationsFromKnowledge(
      {
        checkFirst: [{ what: 'Old wifi note', why: 'Router replaced later', nodeIds: ['knowledge:old-wifi'] }],
        announcements: [{ id: 'email:heating-1', title: 'WG: Wartungsarbeiten Heizung Vorderhaus' }],
        facts: [
          { id: 'repair:boiler-1', kind: 'Repair', title: 'Gas boiler check', needsChecking: false },
          { id: 'knowledge:old-wifi', kind: 'Knowledge entry', title: 'Kanalblick 1.2 internet', needsChecking: false },
          { id: 'knowledge:washer', kind: 'Knowledge entry', title: 'Washing machine out of order', needsChecking: true },
          { id: 'email:heating-1', kind: 'Notice', title: 'Duplicate notice id', needsChecking: false },
          { id: 'unit:loft', kind: 'Unit', title: 'Lindenhof Loft 31', needsChecking: false },
        ],
      },
      4,
    )

    expect(citations).toEqual([
      { id: 'email:heating-1', title: 'WG: Wartungsarbeiten Heizung Vorderhaus', kind: 'Notice' },
      { id: 'knowledge:old-wifi', title: 'Kanalblick 1.2 internet', kind: 'Knowledge entry', needsChecking: true },
      { id: 'knowledge:washer', title: 'Washing machine out of order', kind: 'Knowledge entry', needsChecking: true },
      { id: 'repair:boiler-1', title: 'Gas boiler check', kind: 'Repair' },
    ])
  })

  it('parses valid citations from internal event JSONB data and drops malformed items', () => {
    expect(
      citationsFromEventData({
        topic: 'Internet',
        sources: [
          { id: 'knowledge:k1', title: 'Router note', kind: 'Knowledge entry', needsChecking: true },
          { id: 'repair:r1', title: 'Replace router' },
          { id: '', title: 'Missing id' },
          'not-an-object',
        ],
      }),
    ).toEqual([
      { id: 'knowledge:k1', title: 'Router note', kind: 'Knowledge entry', needsChecking: true },
      { id: 'repair:r1', title: 'Replace router', kind: 'Fact' },
    ])
    expect(citationsFromEventData(null)).toEqual([])
  })

  it('builds a Playbook Brain deep-link URL for a node id', () => {
    expect(brainNodeUrl('knowledge:kb-01/wifi')).toBe('/admin/playbook?view=brain&node=knowledge%3Akb-01%2Fwifi')
  })
})
