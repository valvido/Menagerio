import { teamLabel } from '../../../domain/teams'
import { useLive } from '../../live'
import { MovesDesk } from '../moves/MovesDesk'
import { useAdmin } from './data'

/** Moves in the admin dashboard: Guest Experience sends the refunds guests said yes to. */
export function MovesScreen() {
  const data = useAdmin()
  const offers = useLive('offers', { order: { column: 'created_at' } })
  const team = data.people.get(data.me.teamId)
  return (
    <MovesDesk
      me={{ personId: data.me.personId, teamId: data.me.teamId, role: 'admin' }}
      teamName={team ? teamLabel(team.name) : ''}
      jobs={data.jobs}
      offers={offers.rows}
      stays={data.stays}
      nameOf={(id) => data.people.get(id)?.name}
      now={data.now}
      loading={data.loading || offers.loading}
      basePath="/admin/moves"
    />
  )
}
