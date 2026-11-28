import type { ReactNode } from 'react'
import { isClosed } from '../../../domain/jobs'
import { signOut } from '../../session'
import { Avatar, Button, DeskLayout, Mono, PhoneLayout, Text, type NavEntry } from '../../ui'
import { useManagement } from './data'
import { decisionsFor } from './logic/jobs'
import { DemoLauncher } from '../../demo'

/** The field app on the phone (PMApp-*): a header with the team and who is signed in, tabs below. */
export function FieldLayout({ header, children }: { header?: ReactNode; children: ReactNode }) {
  const data = useManagement()
  const mine = data.jobs.filter((j) => j.held_by_id === data.me.personId && !isClosed(j.status)).length
  const decisions = decisionsFor(data.jobs, data.me.teamId).length
  const tabs: NavEntry[] = [
    { to: '/management', label: 'My jobs', icon: 'jobs', end: true, count: mine || undefined },
    { to: '/management/team', label: 'Team', icon: 'team' },
    { to: '/management/decisions', label: 'Decisions', icon: 'flag', count: decisions || undefined, countTone: 'hl' },
  ]
  return (
    <PhoneLayout
      tabs={tabs}
      header={
        header ?? (
          <div className="mg-header">
            <span className="mg-stack-4">
              <span className="disp" style={{ fontSize: 20 }}>
                Arbio
              </span>
              <Mono size="sm" className="muted">
                {data.me.teamName}
              </Mono>
            </span>
            <span className="mg-row-8">
              <Button size="sm" variant="ghost" onClick={() => void signOut()}>
                Sign out
              </Button>
              <Avatar name={data.me.name || '?'} announce />
            </span>
          </div>
        )
      }
    >
      <LoadProblem />
      {children}
    </PhoneLayout>
  )
}

/** The management app on desktop (PM-Desk). */
export function ManagementDesk({ children }: { children: ReactNode }) {
  const data = useManagement()
  const decisions = decisionsFor(data.jobs, data.me.teamId).length
  const nav: NavEntry[] = [
    { to: '/management/decisions', label: 'Decisions', icon: 'flag', count: decisions || undefined, countTone: 'hl' },
    { to: '/management', label: 'My jobs', icon: 'jobs', end: true },
    { to: '/management/team', label: 'Team', icon: 'team' },
  ]
  return (
    <DeskLayout nav={nav} team={data.me.teamName} user={{ name: data.me.name, detail: 'Property Management' }} tools={<DemoLauncher />}>
      <LoadProblem />
      {children}
    </DeskLayout>
  )
}

/** Says so when loading failed, so an empty list is not mistaken for "nothing to do". */
function LoadProblem() {
  const { error, reload, jobs } = useManagement()
  if (!error) return null
  return (
    <div role="alert" className="mg-between" style={{ padding: '12px 16px' }}>
      <Text style={{ fontWeight: 600 }}>{jobs.length ? 'Couldn’t load the latest. What you see may be out of date.' : 'Couldn’t load your jobs.'}</Text>
      <Button size="sm" variant="ghost" onClick={reload}>
        Try again
      </Button>
    </div>
  )
}

/** Said while the first load is on its way, or when nothing is there. */
export function Quiet({ children }: { children: ReactNode }) {
  return (
    <Text tone="sec" role="status">
      {children}
    </Text>
  )
}
