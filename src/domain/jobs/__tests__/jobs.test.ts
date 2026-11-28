import { describe, expect, it } from 'vitest'
import type { Actor, JobChange } from '../../events/index.ts'
import { allowedChanges, applyChange, dueAt, isOverdue, offerDecision, openingStatus, type JobState } from '../index.ts'

const AT = '2026-11-28T11:20:00+01:00'
const PM_BERLIN = '9b16942684b928b98f33f5f4'
const PM_VIENNA = 'e309a2241b05cd22a6e76725'
const GUEST_COMM = '6213096e4461829f8814e3d4'
const JONAS = '8f743b3dd2a2a18bd68c8663'
const SOPHIE = 'ee1603d1d91df0af67ac0065'
const KATHARINA = '0f4b0b0bd3d1d4ea1f71edbf'
const AYLIN = '919ae209cf23eb045146fd17'
const KOWALCZYK = 'b70fe5232d0d2703da973a5d'

const jonas: Actor = { kind: 'colleague', personId: JONAS, teamId: PM_BERLIN, role: 'management' }
const sophie: Actor = { kind: 'colleague', personId: SOPHIE, teamId: PM_BERLIN, role: 'management' }
const katharina: Actor = { kind: 'colleague', personId: KATHARINA, teamId: PM_VIENNA, role: 'management' }
const aylin: Actor = { kind: 'colleague', personId: AYLIN, teamId: GUEST_COMM, role: 'admin' }

const job = (over: Partial<JobState> = {}): JobState => ({
  id: 'J-5120',
  kind: 'repair',
  status: 'to_do',
  waitingFor: null,
  stage: null,
  handedToId: PM_BERLIN,
  heldById: null,
  dispatchedToId: null,
  bookedFor: null,
  decisionOptions: null,
  decision: null,
  ownerConsent: null,
  reportedAt: null,
  checkedAt: null,
  ...over,
})

const OPTIONS = [
  { id: 'today', label: 'Today 16:00, weekend surcharge', costEur: 180, when: '2026-11-28T16:00:00+01:00', needsOwnerConsent: false },
  { id: 'replace', label: 'New boiler', costEur: 4200, needsOwnerConsent: true },
]
const decisionJob = (over: Partial<JobState> = {}) =>
  job({ status: 'waiting', waitingFor: 'decision', decisionOptions: OPTIONS, dispatchedToId: KOWALCZYK, ...over })
const heldBy = (personId: string, over: Partial<JobState> = {}) => job({ heldById: personId, stage: 'accepted', ...over })

const codeOf = (j: JobState, change: JobChange, actor: Actor) => {
  const result = applyChange(j, change, actor, AT)
  return result.ok ? 'ok' : result.refusal.code
}

describe('due time from urgency', () => {
  const from = new Date('2026-11-28T10:00:00+01:00')
  it.each([
    ['urgent is due at once', 'urgent', from, '2026-11-28T09:00:00.000Z'],
    ['high is due within 2 hours', 'high', from, '2026-11-28T11:00:00.000Z'],
    ['medium is due at the end of the working day', 'medium', from, '2026-11-28T17:00:00.000Z'],
    ['medium late in the day still gets 2 hours', 'medium', new Date('2026-11-28T17:00:00+01:00'), '2026-11-28T18:00:00.000Z'],
    ['low is due within 24 hours', 'low', from, '2026-11-29T09:00:00.000Z'],
  ] as const)('%s', (_, urgency, at, due) => {
    expect(dueAt(urgency, at).toISOString()).toBe(due)
  })

  it('a job that is not done after its due time is overdue, a done one never', () => {
    const now = new Date('2026-11-28T12:00:00+01:00')
    expect([
      isOverdue({ status: 'to_do', dueAt: '2026-11-28T11:00:00+01:00' }, now),
      isOverdue({ status: 'done', dueAt: '2026-11-28T11:00:00+01:00' }, now),
      isOverdue({ status: 'to_do', dueAt: '2026-11-28T13:00:00+01:00' }, now),
    ]).toEqual([true, false, false])
  })

  it('a new job with options waits for a decision', () => {
    expect([openingStatus(true), openingStatus(false)]).toEqual([
      { status: 'waiting', waitingFor: 'decision' },
      { status: 'to_do', waitingFor: null },
    ])
  })
})

describe('who may change a job', () => {
  it.each([
    ['anyone in the team takes a job nobody holds', job(), { kind: 'take' }, sophie, 'ok'],
    ['another team cannot take it', job(), { kind: 'take' }, katharina, 'not_allowed'],
    ['Guest Communication cannot take a Property Management job', job(), { kind: 'take' }, aylin, 'not_allowed'],
    ['a job a colleague holds cannot be taken', heldBy(JONAS), { kind: 'take' }, sophie, 'conflict'],
    ['only the holder reports', heldBy(JONAS), { kind: 'report', outcome: 'fixed_on_site' }, sophie, 'not_allowed'],
    ['only the holder hands over', heldBy(JONAS), { kind: 'handOver', toPersonId: SOPHIE }, sophie, 'not_allowed'],
    ['only the holder moves the stage', heldBy(JONAS), { kind: 'stage', stage: 'en_route' }, sophie, 'not_allowed'],
    ['Guest Communication may hand a job to another team', heldBy(JONAS), { kind: 'handTo', teamId: PM_VIENNA }, aylin, 'ok'],
    ['the team decides a decision job', decisionJob(), { kind: 'choose', optionId: 'today' }, jonas, 'ok'],
    ['another team cannot decide', decisionJob(), { kind: 'choose', optionId: 'today' }, katharina, 'not_allowed'],
    ['a decision on a job that is not waiting for one', job(), { kind: 'choose', optionId: 'today' }, jonas, 'conflict'],
    ['an option that was not prepared', decisionJob(), { kind: 'choose', optionId: 'tomorrow' }, jonas, 'not_found'],
    ['dispatching before the decision', decisionJob(), { kind: 'dispatch', toId: KOWALCZYK }, jonas, 'conflict'],
    ['Guest Communication cannot check the work', heldBy(JONAS), { kind: 'check' }, aylin, 'not_allowed'],
    ['nothing changes a done job', job({ status: 'done' }), { kind: 'take' }, jonas, 'conflict'],
    ['only the agent prepares a decision', heldBy(JONAS), { kind: 'wait', for: 'decision' }, jonas, 'conflict'],
    ['a partner changes no job', job(), { kind: 'take' }, { kind: 'partner', personId: KOWALCZYK }, 'not_allowed'],
  ] as [string, JobState, JobChange, Actor, string][])('%s', (_, j, change, actor, expected) => {
    expect(codeOf(j, change, actor)).toBe(expected)
  })

  it('the buttons follow the same rules: the holder and a teammate see different changes', () => {
    const j = heldBy(JONAS, { status: 'in_progress' })
    expect({ holder: allowedChanges(j, jonas), teammate: allowedChanges(j, sophie), guestComm: allowedChanges(j, aylin) }).toEqual({
      holder: ['handOver', 'handTo', 'askToJoin', 'dispatch', 'plan', 'stage', 'wait', 'report', 'check'],
      teammate: ['check'],
      guestComm: ['handTo'],
    })
  })
})

describe('what a change does', () => {
  it('taking a job holds it, accepted', () => {
    expect(applyChange(job(), { kind: 'take' }, sophie, AT)).toMatchObject({ ok: true, patch: { heldById: SOPHIE, stage: 'accepted' } })
  })

  it('choosing an option books the technician for its time, the chooser holds the job, and the guest is told when', () => {
    expect(applyChange(decisionJob(), { kind: 'choose', optionId: 'today' }, jonas, AT)).toEqual({
      ok: true,
      patch: {
        decision: 'today',
        decidedById: JONAS,
        decidedAt: AT,
        heldById: JONAS,
        stage: 'accepted',
        status: 'in_progress',
        waitingFor: null,
        bookedFor: '2026-11-28T16:00:00+01:00',
      },
      line: { kind: 'job_decided', summary: 'Chose: Today 16:00, weekend surcharge', guestLine: 'A technician comes today at 16:00.' },
    })
  })

  it("an option that needs the owner's consent waits for it", () => {
    const result = applyChange(decisionJob(), { kind: 'choose', optionId: 'replace' }, jonas, AT)
    expect(result).toMatchObject({ ok: true, patch: { status: 'waiting', waitingFor: 'owner_consent', ownerConsent: 'asked' } })
  })

  it('the owner refusing sends the job back to a decision', () => {
    const j = decisionJob({ waitingFor: 'owner_consent', ownerConsent: 'asked', decision: 'replace', heldById: JONAS })
    expect(applyChange(j, { kind: 'ownerConsent', consent: 'refused' }, jonas, AT)).toMatchObject({
      ok: true,
      patch: { ownerConsent: 'refused', waitingFor: 'decision', decision: null },
    })
  })

  it('a dispatched repair is not done when the technician finishes, only once it is checked', () => {
    const j = heldBy(JONAS, { status: 'in_progress', dispatchedToId: KOWALCZYK })
    const reported = applyChange(j, { kind: 'report', outcome: 'fixed_on_site', report: 'New electrode' }, jonas, AT)
    const stageDone = applyChange(j, { kind: 'stage', stage: 'done' }, jonas, AT)
    const checked = applyChange({ ...j, reportedAt: AT }, { kind: 'check' }, sophie, AT)
    expect({ reported, stageDone: stageDone.ok, checked }).toEqual({
      reported: { ok: true, patch: { outcome: 'fixed_on_site', report: 'New electrode', reportedAt: AT }, line: expect.objectContaining({ kind: 'job_reported' }) },
      stageDone: false,
      checked: {
        ok: true,
        patch: { checkedById: SOPHIE, checkedAt: AT, status: 'done', waitingFor: null, stage: 'done' },
        line: { kind: 'job_checked', summary: 'Checked by Property Management', guestLine: 'The repair is done.' },
      },
    })
  })

  it.each(['parts', 'building_management'] as const)(
    'a dispatched job waiting for %s goes on once the holder reports back, and Property Management can check it',
    (waitingFor) => {
      const waiting = heldBy(JONAS, { status: 'waiting', waitingFor, dispatchedToId: KOWALCZYK })
      const reported = applyChange(waiting, { kind: 'report', outcome: 'fixed_on_site' }, jonas, AT)
      if (!reported.ok) throw new Error(reported.refusal.reason)
      const afterReport = { ...waiting, status: reported.patch.status ?? waiting.status, waitingFor: reported.patch.waitingFor ?? null, reportedAt: AT }
      expect({ status: afterReport.status, waitingFor: afterReport.waitingFor, check: codeOf(afterReport, { kind: 'check' }, sophie) }).toEqual({
        status: 'in_progress',
        waitingFor: null,
        check: 'ok',
      })
    },
  )

  it('a job waiting for the owner is not resumed by a report', () => {
    const waiting = heldBy(JONAS, { status: 'waiting', waitingFor: 'owner_consent', dispatchedToId: KOWALCZYK })
    const reported = applyChange(waiting, { kind: 'report', outcome: 'needs_technician' }, jonas, AT)
    expect(reported.ok && { status: reported.patch.status, waitingFor: reported.patch.waitingFor }).toEqual({ status: undefined, waitingFor: undefined })
  })

  it('work the holder did themselves is done when they report it fixed', () => {
    const j = heldBy(SOPHIE, { kind: 'check', status: 'in_progress' })
    expect(applyChange(j, { kind: 'report', outcome: 'fixed_on_site' }, sophie, AT)).toMatchObject({
      ok: true,
      patch: { status: 'done', stage: 'done' },
      line: { guestLine: 'The check is done.' },
    })
  })

  it('handing to another team leaves the job for that team to take', () => {
    expect(applyChange(heldBy(JONAS), { kind: 'handTo', teamId: PM_VIENNA }, jonas, AT)).toMatchObject({
      ok: true,
      patch: { handedToId: PM_VIENNA, heldById: null, stage: null },
    })
  })
})

describe('an outside company offers times: the job waits for Property Management to decide', () => {
  const OFFERS = [
    { id: 'today', label: 'Today 16:00, weekend surcharge', costEur: 180, when: '2026-11-28T16:00:00+01:00', needsOwnerConsent: false },
    { id: 'monday', label: 'Monday 08:00, normal rate', when: '2026-11-30T08:00:00+01:00', needsOwnerConsent: false },
  ]

  it('a job nobody decided yet waits for a decision between the offers', () => {
    expect(offerDecision(job({ dispatchedToId: KOWALCZYK }), OFFERS)).toEqual({
      ok: true,
      patch: { status: 'waiting', waitingFor: 'decision', decisionOptions: OFFERS },
      line: { kind: 'decision_offered', summary: 'Waiting for a decision: Today 16:00, weekend surcharge, or Monday 08:00, normal rate' },
    })
  })

  it('a job already waiting for a decision gets the latest offers', () => {
    expect(offerDecision(decisionJob(), OFFERS)).toMatchObject({ ok: true, patch: { decisionOptions: OFFERS } })
  })

  it.each([
    ['decided', decisionJob({ status: 'in_progress', waitingFor: null, decision: 'today' })],
    ['booked', job({ status: 'in_progress', bookedFor: '2026-11-28T16:00:00+01:00' })],
    ["waiting for the owner's consent", decisionJob({ waitingFor: 'owner_consent', decision: 'replace', ownerConsent: 'asked' })],
    ['done', job({ status: 'done' })],
  ])('a job already %s is not reopened', (_, j) => {
    expect(offerDecision(j, OFFERS)).toMatchObject({ ok: false, refusal: { code: 'conflict' } })
  })
})
