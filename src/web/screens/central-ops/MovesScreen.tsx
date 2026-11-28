import { useMemo } from 'react'
import { useServerNow } from '../../api'
import { useLive, useLiveQuery } from '../../live'
import { supabase, useSession } from '../../session'
import { MovesDesk, type MoveStayRow } from '../moves/MovesDesk'

async function loadStays(ids: string[]): Promise<[string, MoveStayRow][]> {
  if (ids.length === 0) return []
  const { data, error } = await supabase
    .from('reservations')
    .select('resource_id, guest_full_name, channel_reservation_id, channel_name, departure_date, unit_resource_id, units(name)')
    .in('resource_id', ids)
  if (error) throw new Error(error.message)
  return data.map((r) => [
    r.resource_id,
    {
      guestName: r.guest_full_name,
      bookingCode: r.channel_reservation_id,
      channel: r.channel_name,
      departure: r.departure_date,
      unitName: (r.units as { name: string } | null)?.name ?? r.unit_resource_id,
    },
  ])
}

/** Moves for Central Ops: the move jobs (row-level security gives Central Ops only those) and their offers, live. */
export function MovesScreen() {
  const { session } = useSession()
  const me = session?.role === 'central_ops' ? session : null
  const jobs = useLive('jobs', { order: { column: 'due_at' }, enabled: me !== null })
  const offers = useLive('offers', { order: { column: 'created_at' }, enabled: me !== null })
  const ids = useMemo(() => [...new Set(jobs.rows.map((j) => j.reservation_resource_id).filter((id): id is string => id !== null))].sort(), [jobs.rows])
  const stays = useLiveQuery(`move-stays:${ids.join(',')}`, () => loadStays(ids), [], me !== null)
  const now = useServerNow()
  if (!me) return null
  return (
    <MovesDesk
      me={{ personId: me.personId, teamId: me.teamId, role: 'central_ops' }}
      teamName="Central Ops"
      jobs={jobs.rows}
      offers={offers.rows}
      stays={new Map(stays.value ?? [])}
      now={now}
      loading={jobs.loading || offers.loading}
      basePath="/central-ops/moves"
    />
  )
}
