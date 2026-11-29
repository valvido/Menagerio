import type { ComponentProps, ReactNode } from 'react'
import { Icon } from './Icon'
import { cx } from './internal/cx'
import {
  caseStatusLook,
  jobStatusLook,
  urgencyLook,
  type CaseStatus,
  type JobStatus,
  type JobWaitingFor,
  type PillTone,
  type Urgency,
} from './status'

export type PillProps = Omit<ComponentProps<'span'>, 'children'> & {
  tone: PillTone
  children: ReactNode
}

/** A status pill. Never color alone: `done` shows a check, `high`/`urgent` a bolt, every other tone a dot. */
export function Pill({ tone, children, className, ...rest }: PillProps) {
  return (
    <span className={cx('pill', `p-${tone}`, className)} {...rest}>
      {tone === 'done' ? (
        <span aria-hidden="true">✓</span>
      ) : tone === 'high' || tone === 'urgent' ? (
        <Icon name="bolt" size={12} />
      ) : (
        <i aria-hidden="true" />
      )}
      {children}
    </span>
  )
}

export function CaseStatusPill({ status }: { status: CaseStatus }) {
  const { tone, label } = caseStatusLook(status)
  return <Pill tone={tone}>{label}</Pill>
}

export function JobStatusPill({ status, overdue, waitingFor }: { status: JobStatus; overdue?: boolean; waitingFor?: JobWaitingFor | null }) {
  const { tone, label } = jobStatusLook(status, { overdue, waitingFor })
  return <Pill tone={tone}>{label}</Pill>
}

export function UrgencyPill({ urgency }: { urgency: Urgency }) {
  const { tone, label } = urgencyLook(urgency)
  return <Pill tone={tone}>{label}</Pill>
}
