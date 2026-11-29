import { describe, expect, it } from 'vitest'
import { conversationCounts, conversations, filterConversations, guessLanguage, hasConversation, isLive } from '../conversations'
import { aCase, aMessage, AYLIN, LENA, NOW } from './rows'

const ANNA = 'rsv-3eeb36b503f1'
const CAMILLE = 'rsv-02979f46a940'
const DANIEL = 'rsv-198d6c3f0eda'
const needsYou = { status: 'needs_you' as const, needs_you_reason: 'guest_asked' as const }

describe('one conversation per reservation', () => {
  it('shows the newest message the guest saw, its channel, the language and the case it opens on', () => {
    const messages = [
      aMessage({ id: 'm1', reservation_resource_id: ANNA, created_at: '2026-11-28T10:20:00+01:00', body: 'Any news? It is getting colder.', case_id: 'C-1' }),
      aMessage({ id: 'm2', reservation_resource_id: ANNA, created_at: '2026-11-28T10:21:00+01:00', author_kind: 'agent', body: 'We are booking a heating technician.', case_id: 'C-1' }),
      // An agent draft and an internal note are not what the guest saw.
      aMessage({ id: 'm3', reservation_resource_id: ANNA, created_at: '2026-11-28T10:22:00+01:00', author_kind: 'agent', body: 'Draft', draft_status: 'open', case_id: 'C-1' }),
      aMessage({ id: 'm4', reservation_resource_id: ANNA, created_at: '2026-11-28T10:23:00+01:00', author_kind: 'colleague', body: 'Note', visibility: 'internal', case_id: 'C-1' }),
    ]
    expect(conversations(messages, [aCase({ id: 'C-1', reservation_resource_id: ANNA })])).toEqual([
      {
        reservationId: ANNA,
        caseId: 'C-1',
        needsYou: false,
        owner: { kind: 'agent' },
        last: { body: 'We are booking a heating technician.', at: '2026-11-28T10:21:00+01:00', from: 'agent' },
        channel: 'chat',
        language: 'EN',
      },
    ])
  })

  it('a conversation the agent answered without a case opens on no case and is owned by the agent', () => {
    const [c] = conversations([aMessage({ id: 'm1', reservation_resource_id: DANIEL, created_at: '2026-11-28T17:00:00+01:00', case_id: null })], [])
    expect({ caseId: c?.caseId, owner: c?.owner, needsYou: c?.needsYou }).toEqual({ caseId: null, owner: { kind: 'agent' }, needsYou: false })
  })

  it('a reservation with only drafts or internal notes has no conversation yet', () => {
    const messages = [
      aMessage({ id: 'm1', created_at: '2026-11-28T17:00:00+01:00', author_kind: 'agent', draft_status: 'open' }),
      aMessage({ id: 'm2', created_at: '2026-11-28T17:01:00+01:00', author_kind: 'colleague', visibility: 'internal' }),
    ]
    expect(conversations(messages, [])).toEqual([])
  })

  it.each([
    ['a phone call', 'phone', 'call'],
    ['a voice call in the app', 'voice', 'call'],
    ['a text message', 'sms', 'sms'],
    ['an email', 'email', 'email'],
  ] as const)('the channel is the guest’s newest message: %s', (_, stored, shown) => {
    const messages = [
      aMessage({ id: 'm1', created_at: '2026-11-28T16:00:00+01:00', channel: 'chat' }),
      aMessage({ id: 'm2', created_at: '2026-11-28T17:00:00+01:00', channel: stored }),
      aMessage({ id: 'm3', created_at: '2026-11-28T17:01:00+01:00', channel: 'chat', author_kind: 'agent' }),
    ]
    expect(conversations(messages, [])[0]?.channel).toBe(shown)
  })
})

describe('which case a conversation opens on and who owns it', () => {
  const message = aMessage({ id: 'm1', reservation_resource_id: ANNA, created_at: '2026-11-28T17:00:00+01:00' })
  const pick = (cases: Parameters<typeof conversations>[1]) => {
    const [c] = conversations([message], cases)
    return { caseId: c?.caseId, needsYou: c?.needsYou, owner: c?.owner }
  }

  it('the case that needs a person wins over a newer open one', () => {
    expect(
      pick([
        aCase({ id: 'C-1', reservation_resource_id: ANNA, ...needsYou, updated_at: '2026-11-28T16:00:00+01:00' }),
        aCase({ id: 'C-2', reservation_resource_id: ANNA, updated_at: '2026-11-28T17:00:00+01:00' }),
      ]),
    ).toEqual({ caseId: 'C-1', needsYou: true, owner: { kind: 'agent' } })
  })

  it('else the newest open case, over a newer resolved one', () => {
    expect(
      pick([
        aCase({ id: 'C-1', reservation_resource_id: ANNA, updated_at: '2026-11-28T15:00:00+01:00' }),
        aCase({ id: 'C-2', reservation_resource_id: ANNA, status: 'resolved', updated_at: '2026-11-28T17:00:00+01:00' }),
      ]),
    ).toEqual({ caseId: 'C-1', needsYou: false, owner: { kind: 'agent' } })
  })

  it('a colleague who took over owns it', () => {
    expect(pick([aCase({ id: 'C-1', reservation_resource_id: ANNA, taken_over_by_id: LENA })])).toEqual({
      caseId: 'C-1',
      needsYou: false,
      owner: { kind: 'colleague', personId: LENA },
    })
  })

  it('only resolved cases: opens the newest, and the agent owns the conversation again', () => {
    expect(
      pick([
        aCase({ id: 'C-1', reservation_resource_id: ANNA, status: 'resolved', taken_over_by_id: LENA, updated_at: '2026-11-28T17:00:00+01:00' }),
        aCase({ id: 'C-2', reservation_resource_id: ANNA, status: 'resolved', updated_at: '2026-11-28T15:00:00+01:00' }),
      ]),
    ).toEqual({ caseId: 'C-1', needsYou: false, owner: { kind: 'agent' } })
  })

  it('another reservation’s case is never used', () => {
    expect(pick([aCase({ id: 'C-9', reservation_resource_id: CAMILLE, ...needsYou })])).toEqual({ caseId: null, needsYou: false, owner: { kind: 'agent' } })
  })
})

describe('the order of the list', () => {
  it('conversations that need a person come first, then the most recent message first', () => {
    const messages = [
      aMessage({ id: 'a', reservation_resource_id: ANNA, created_at: '2026-11-28T10:20:00+01:00' }),
      aMessage({ id: 'c', reservation_resource_id: CAMILLE, created_at: '2026-11-28T15:00:00+01:00' }),
      aMessage({ id: 'd', reservation_resource_id: DANIEL, created_at: '2026-11-28T16:00:00+01:00' }),
    ]
    expect(conversations(messages, []).map((c) => c.reservationId)).toEqual([DANIEL, CAMILLE, ANNA])
    const annaAskedForAPerson = [aCase({ id: 'C-1', reservation_resource_id: ANNA, ...needsYou })]
    expect(conversations(messages, annaAskedForAPerson).map((c) => c.reservationId)).toEqual([ANNA, DANIEL, CAMILLE])
  })
})

describe('filters and counts', () => {
  const list = conversations(
    [
      aMessage({ id: 'a', reservation_resource_id: ANNA, created_at: '2026-11-28T17:30:00+01:00' }),
      aMessage({ id: 'c', reservation_resource_id: CAMILLE, created_at: '2026-11-28T17:10:00+01:00' }),
      aMessage({ id: 'd', reservation_resource_id: DANIEL, created_at: '2026-11-28T16:59:00+01:00' }),
      aMessage({ id: 'x', reservation_resource_id: 'rsv-other', created_at: '2026-11-28T12:00:00+01:00' }),
    ],
    [
      aCase({ id: 'C-1', reservation_resource_id: ANNA, ...needsYou }),
      aCase({ id: 'C-2', reservation_resource_id: CAMILLE, taken_over_by_id: AYLIN }),
      aCase({ id: 'C-3', reservation_resource_id: DANIEL, taken_over_by_id: LENA }),
    ],
  )
  const ids = (filter: Parameters<typeof filterConversations>[1]) => filterConversations(list, filter, AYLIN).map((c) => c.reservationId)

  it.each([
    ['Needs you: only conversations waiting for a person', 'needs', [ANNA]],
    ['All: every conversation', 'all', [ANNA, CAMILLE, DANIEL, 'rsv-other']],
    ['Yours: the ones you took over', 'mine', [CAMILLE]],
    ['With the agent: the agent answers and no person is asked for', 'agent', ['rsv-other']],
  ] as const)('%s', (_, filter, expected) => {
    expect(ids(filter)).toEqual(expected)
  })

  it('counts each filter, and as live the conversations with a message in the last hour', () => {
    expect(conversationCounts(list, AYLIN, NOW)).toEqual({ needs: 1, all: 4, mine: 1, agent: 1, live: 2 })
  })

  it.each([
    ['59 minutes ago is live', '2026-11-28T17:01:00+01:00', true],
    ['exactly an hour ago is not', '2026-11-28T17:00:00+01:00', false],
  ])('%s', (_, at, live) => {
    expect(isLive({ last: { body: '', at, from: 'guest' } }, NOW)).toBe(live)
  })
})

describe('the guest’s language', () => {
  it.each([
    ['English', ['Hello, we have no heating either since this morning.'], 'EN'],
    ['German', ['Hallo, die Heizung geht nicht.'], 'DE'],
    ['French', ['Bonjour, le chauffage ne marche pas, merci.'], 'FR'],
    ['Italian', ['Ciao, il riscaldamento non funziona.'], 'IT'],
    ['Polish', ['Dzień dobry, ogrzewanie nie działa.'], 'PL'],
    ['several messages count together', ['Hallo', 'Danke'], 'DE'],
    ['too little to tell', ['ok'], null],
    ['nothing written', [], null],
  ] as const)('%s', (_, texts, language) => {
    expect(guessLanguage(texts)).toBe(language)
  })
})

// Urgent's double booking linked to the moving guest's conversation before they
// had written, and the link opened "There is no such conversation".
describe('whether a guest has a conversation to open', () => {
  const ROBERT = 'rsv-e4c67947410e'
  const AT = '2026-11-28T17:00:00+01:00'

  it('a guest who has not written yet has none', () => {
    expect(hasConversation([aMessage({ id: 'm1', created_at: AT, reservation_resource_id: ANNA })], ROBERT)).toBe(false)
  })

  it('a guest with only a draft or an internal note has none', () => {
    const messages = [
      aMessage({ id: 'm1', created_at: AT, reservation_resource_id: ROBERT, author_kind: 'agent', draft_status: 'open' }),
      aMessage({ id: 'm2', created_at: AT, reservation_resource_id: ROBERT, author_kind: 'colleague', visibility: 'internal' }),
    ]
    expect(hasConversation(messages, ROBERT)).toBe(false)
  })

  it('a guest who was told about the move has one', () => {
    expect(hasConversation([aMessage({ id: 'm1', created_at: AT, reservation_resource_id: ROBERT, author_kind: 'agent' })], ROBERT)).toBe(true)
  })
})
