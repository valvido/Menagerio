import { describe, expect, it } from 'vitest'
import { answerLine, berlinLocalToIso, errorsFromServer, replyToSend, type ReplyDraft } from '../logic'

const draft = (over: Partial<ReplyDraft>): ReplyDraft => ({ status: null, backOn: '', company: '', name: 'Frau Kaiser', note: '', ...over })

describe('what the reply form sends', () => {
  it('reads the expected time as Berlin time', () => {
    expect(berlinLocalToIso('2026-11-30T12:00')).toBe('2026-11-30T11:00:00.000Z')
  })

  it.each([
    ['planned with a time', draft({ status: 'planned', backOn: '2026-11-30T12:00', company: ' Heizung Nord GmbH ' }), { status: 'planned', backOn: '2026-11-30T11:00:00.000Z', company: 'Heizung Nord GmbH', name: 'Frau Kaiser' }],
    ['on it today without a time', draft({ status: 'on_it_today' }), { status: 'on_it_today', name: 'Frau Kaiser' }],
    ['back on, leaving out a time typed before the status changed', draft({ status: 'back_on', backOn: '2026-11-30T12:00', note: 'Läuft wieder.' }), { status: 'back_on', name: 'Frau Kaiser', note: 'Läuft wieder.' }],
  ] as const)('sends %s', (_, input, reply) => {
    expect(replyToSend(input)).toEqual({ ok: true, reply })
  })

  it.each([
    ['no status', draft({}), { status: 'Choose what is going on.' }],
    ['planned without a time', draft({ status: 'planned' }), { backOn: 'When will it work again?' }],
    ['a time that is no date and time', draft({ status: 'on_it_today', backOn: 'Monday' }), { backOn: 'Give a date and a time.' }],
    ['no name', draft({ status: 'back_on', name: ' ' }), { name: 'Your name, so we know who answered.' }],
  ] as const)('asks to fix %s first', (_, input, errors) => {
    expect(replyToSend(input)).toEqual({ ok: false, errors })
  })

  it("puts the server's issues on their fields", () => {
    expect(errorsFromServer(['backOn: the expected time has passed', 'name: Too small'])).toEqual({
      backOn: 'The expected time has passed.',
      name: 'Your name, so we know who answered.',
    })
  })
})

describe('the answer as Property Management reads it', () => {
  const now = new Date('2026-11-28T16:40:00+01:00')
  it.each([
    [{ reply_status: 'planned', reply_back_on: '2026-11-30T11:00:00.000Z' }, 'Planned · back on Monday 30 November at 12:00'],
    [{ reply_status: 'back_on', reply_back_on: null }, 'Back on'],
    [{ reply_status: null, reply_back_on: null }, null],
  ] as const)('%o reads %s', (row, line) => {
    expect(answerLine(row, now)).toBe(line)
  })
})
