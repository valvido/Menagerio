import { describe, expect, it } from 'vitest'
import { emailFromEventData, emailList, matchesEmail, type NotificationRow } from '../emails'
import { caseTimeline } from '../timeline'
import { anEvent } from './rows'

const aNotification = (fields: Partial<NotificationRow> & Pick<NotificationRow, 'id' | 'created_at'>): NotificationRow => ({
  channel: 'email',
  to_address: 'dispatch@cleancrew.example',
  to_person_id: 'P-cleancrew',
  case_id: 'C-2040',
  job_id: 'J-5123',
  subject: 'Job J-5123: extra cleaning at Kanalblick 1.2',
  body: 'Hello CleanCrew,\nplease clean the flat today.',
  status: 'sent',
  sent_at: null,
  attempts: 1,
  dedupe_key: null,
  last_error: null,
  updated_at: fields.created_at,
  ...fields,
})

const names = new Map([['P-cleancrew', 'CleanCrew Berlin']])
const nameOf = (id: string) => names.get(id)

describe('emails sent', () => {
  it('lists emails newest first, by when they were sent, and leaves SMS out', () => {
    const early = aNotification({ id: 'n1', created_at: '2026-11-28T09:00:00Z', sent_at: '2026-11-28T09:00:05Z' })
    const queuedLate = aNotification({ id: 'n2', created_at: '2026-11-28T08:00:00Z', sent_at: '2026-11-28T10:00:00Z' })
    const pending = aNotification({ id: 'n3', created_at: '2026-11-28T09:30:00Z', status: 'pending' })
    const sms = aNotification({ id: 'n4', created_at: '2026-11-28T11:00:00Z', channel: 'sms', to_address: '+4915100000' })

    expect(emailList([early, queuedLate, pending, sms], nameOf).map((e) => [e.id, e.at])).toEqual([
      ['n2', '2026-11-28T10:00:00Z'],
      ['n3', '2026-11-28T09:30:00Z'],
      ['n1', '2026-11-28T09:00:05Z'],
    ])
  })

  it('names the recipient from the directory, else shows the address; a missing subject says so', () => {
    const known = aNotification({ id: 'n1', created_at: '2026-11-28T09:00:00Z' })
    const unknown = aNotification({ id: 'n2', created_at: '2026-11-28T08:00:00Z', to_person_id: 'P-gone', to_address: 'tech@fixit.example', subject: null })
    const noPerson = aNotification({ id: 'n3', created_at: '2026-11-28T07:00:00Z', to_person_id: null, to_address: 'finops@arbio.example' })

    expect(emailList([known, unknown, noPerson], nameOf).map((e) => [e.to, e.address, e.subject])).toEqual([
      ['CleanCrew Berlin', 'dispatch@cleancrew.example', known.subject],
      ['tech@fixit.example', 'tech@fixit.example', '(no subject)'],
      ['finops@arbio.example', 'finops@arbio.example', known.subject],
    ])
  })

  it('search matches every word, in any field, ignoring case: recipient, address, subject, body, case and job', () => {
    const [email] = emailList([aNotification({ id: 'n1', created_at: '2026-11-28T09:00:00Z' })], nameOf)
    const matches = (search: string) => matchesEmail(email!, search)

    expect(['', '  ', 'cleancrew', 'c-2040', 'j-5123', 'kanalblick crew', 'today', 'dispatch@']).toEqual(
      ['', '  ', 'cleancrew', 'c-2040', 'j-5123', 'kanalblick crew', 'today', 'dispatch@'].filter(matches),
    )
    expect(['plumber', 'C-2041', 'cleancrew plumber'].filter(matches)).toEqual([])
  })
})

describe('an email on the case timeline', () => {
  it('carries who it went to, the subject and the body, so the admin can read it', () => {
    const sent = anEvent({
      id: 12,
      occurred_at: '2026-11-28T17:02:00+01:00',
      kind: 'email_sent',
      summary: 'Email to CleanCrew Berlin: Job J-5123',
      data: { notificationId: 'n1', to: 'CleanCrew Berlin', toPersonId: 'P-cleancrew', address: 'dispatch@cleancrew.example', subject: 'Job J-5123', body: 'Please clean.' },
    })
    expect(caseTimeline([], [sent])[0]).toMatchObject({
      type: 'event',
      summary: 'Email to CleanCrew Berlin: Job J-5123',
      email: { to: 'CleanCrew Berlin', address: 'dispatch@cleancrew.example', subject: 'Job J-5123', body: 'Please clean.' },
    })
  })

  it('other events, and an email event without a subject or body, show only their line', () => {
    const opened = anEvent({ id: 1, occurred_at: '2026-11-28T17:00:00+01:00' })
    const empty = anEvent({ id: 2, occurred_at: '2026-11-28T17:01:00+01:00', kind: 'email_sent', data: { to: 'Someone' } })
    expect(caseTimeline([], [opened, empty]).map((item) => 'email' in item)).toEqual([false, false])
    expect([null, 'text', [], {}].map(emailFromEventData)).toEqual([null, null, null, null])
  })

  it('falls back to the address when the event has no name', () => {
    expect(emailFromEventData({ address: 'a@b.example', subject: 'Hi', body: 'x' })).toEqual({ to: 'a@b.example', address: 'a@b.example', subject: 'Hi', body: 'x' })
  })
})
