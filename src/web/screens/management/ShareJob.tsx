import { useState } from 'react'
import { Button, SegmentedToggle, Select, Text } from '../../ui'
import type { JobChange } from '../../../domain/events'
import type { ChangeKind, JobRow } from './logic/jobs'

type Mode = 'handOver' | 'askToJoin'

export type ShareJobProps = {
  job: JobRow
  allowed: ReadonlySet<ChangeKind>
  /** Colleagues who can be named, without the one signed in. */
  colleagues: readonly { id: string; name: string }[]
  /** Already asked to join. */
  memberIds: readonly string[]
  busy: boolean
  onChange: (change: JobChange) => void
}

/**
 * Hand a job to a colleague, or ask one to join. Only the colleague who holds
 * the job sees it (the job rules decide); the team sees every hand-off.
 */
export function ShareJob({ job, allowed, colleagues, memberIds, busy, onChange }: ShareJobProps) {
  const modes = (['handOver', 'askToJoin'] as const).filter((m) => allowed.has(m))
  const [mode, setMode] = useState<Mode>(modes[0] ?? 'handOver')
  const candidates = colleagues.filter((c) => mode === 'handOver' || !memberIds.includes(c.id))
  const [personId, setPersonId] = useState('')
  const chosen = candidates.some((c) => c.id === personId) ? personId : ''
  if (modes.length === 0 || colleagues.length === 0) return null

  return (
    <section className="mg-stack-12" aria-label={`Share ${job.id}`}>
      {modes.length > 1 && (
        <SegmentedToggle<Mode>
          label="Share how"
          size="sm"
          value={mode}
          onChange={setMode}
          options={[
            { value: 'handOver', label: 'Hand over' },
            { value: 'askToJoin', label: 'Ask to join' },
          ]}
        />
      )}
      {candidates.length === 0 ? (
        <Text size="sm" tone="sec">
          Everyone in your team is already on this job.
        </Text>
      ) : (
        <div className="mg-row-8 mg-wrap" style={{ alignItems: 'flex-end' }}>
          <Select
            label="Colleague"
            size="sm"
            value={chosen}
            onChange={(e) => setPersonId(e.target.value)}
            options={[{ value: '', label: 'Choose a colleague' }, ...candidates.map((c) => ({ value: c.id, label: c.name }))]}
          />
          <Button
            size="sm"
            variant="primary"
            disabled={busy || !chosen}
            onClick={() => onChange(mode === 'handOver' ? { kind: 'handOver', toPersonId: chosen } : { kind: 'askToJoin', personId: chosen })}
          >
            {mode === 'handOver' ? 'Hand over' : 'Ask to join'}
          </Button>
        </div>
      )}
    </section>
  )
}
