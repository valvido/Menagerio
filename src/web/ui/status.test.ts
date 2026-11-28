import { describe, expect, it } from 'vitest'
import { caseStatusLook, jobStatusLook, scopeLabel, urgencyLook } from './status'

describe('case status pill', () => {
  it.each([
    ['needs_you', { tone: 'needs', label: 'Needs you' }],
    ['in_progress', { tone: 'progress', label: 'In progress' }],
    ['waiting_on_guest', { tone: 'wait', label: 'Waiting on guest' }],
    ['resolved', { tone: 'done', label: 'Resolved' }],
  ] as const)('%s', (status, look) => {
    expect(caseStatusLook(status)).toEqual(look)
  })
})

describe('job status pill', () => {
  it.each([
    ['to_do', {}, { tone: 'wait', label: 'To do' }],
    ['in_progress', {}, { tone: 'progress', label: 'In progress' }],
    ['waiting', {}, { tone: 'wait', label: 'Waiting' }],
    ['done', {}, { tone: 'done', label: 'Done' }],
  ] as const)('%s', (status, options, look) => {
    expect(jobStatusLook(status, options)).toEqual(look)
  })

  it('a job past its due time shows overdue in red, whatever it was doing', () => {
    expect(jobStatusLook('in_progress', { overdue: true })).toEqual({ tone: 'urgent', label: 'Overdue' })
    expect(jobStatusLook('waiting', { overdue: true, waitingFor: 'parts' })).toEqual({ tone: 'urgent', label: 'Overdue' })
  })

  it('a done job is never overdue', () => {
    expect(jobStatusLook('done', { overdue: true })).toEqual({ tone: 'done', label: 'Done' })
  })

  it.each([
    ['decision', 'Waiting for decision'],
    ['owner_consent', 'Waiting for owner'],
    ['parts', 'Waiting for parts'],
    ['building_management', 'Waiting for building management'],
  ] as const)('a waiting job says it waits for %s', (waitingFor, label) => {
    expect(jobStatusLook('waiting', { waitingFor })).toEqual({ tone: 'wait', label })
  })

  it('what a job waits for only shows while it is waiting', () => {
    expect(jobStatusLook('in_progress', { waitingFor: 'parts' })).toEqual({ tone: 'progress', label: 'In progress' })
  })
})

describe('urgency pill', () => {
  it.each([
    ['urgent', 'urgent'],
    ['high', 'progress'],
    ['medium', 'wait'],
    ['low', 'done'],
  ] as const)('%s gets the %s look', (urgency, tone) => {
    expect(urgencyLook(urgency).tone).toBe(tone)
  })
})

describe('scope', () => {
  it.each([
    ['reservation', 'Reservation'],
    ['unit', 'Unit'],
    ['multi_unit', 'Multi-unit'],
  ] as const)('%s', (scope, label) => {
    expect(scopeLabel(scope)).toBe(label)
  })
})
