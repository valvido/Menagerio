import { useCallback } from 'react'
import { useParams } from 'react-router'
import type { CompensationReason } from '../../../domain/compensation'
import { berlinDate } from '../../../domain/time'
import { ApiError, send } from '../../api'
import { useLiveQuery } from '../../live'
import { supabase } from '../../session'
import { useAdmin } from '../admin/data'
import { GxDeskView, type DeskRefund, type DeskRequest, type GxTab } from './GxDeskView'
import './gx.css'

async function loadRequests(): Promise<DeskRequest[]> {
  const { data, error } = await supabase
    .from('compensation_requests')
    .select(
      'id, case_id, status, reason, asks, asked_percent, asked_eur, problem, core_function, nights_affected, fixed_at, our_miss, created_at, decided_at, kind, amount_eur, cases(resolved_at), reservations(guest_full_name, channel_name, arrival_date, departure_date, doc, units(name))',
    )
  if (error) throw new Error(error.message)
  return data.map((r) => {
    const stay = r.reservations
    const doc = (stay?.doc ?? {}) as { totalPaid?: number | string; pricing?: { nightlyRate?: number | string } }
    return {
      id: r.id,
      caseId: r.case_id,
      status: r.status,
      reason: r.reason as CompensationReason,
      asks: r.asks,
      askedPercent: r.asked_percent === null ? null : Number(r.asked_percent),
      askedEur: r.asked_eur === null ? null : Number(r.asked_eur),
      problem: r.problem,
      coreFunction: r.core_function,
      nightsAffected: r.nights_affected,
      fixedAt: r.fixed_at ?? r.cases?.resolved_at ?? null,
      ourMiss: r.our_miss,
      createdAt: r.created_at,
      decidedAt: r.decided_at,
      decidedKind: r.kind,
      decidedAmount: r.amount_eur === null ? null : Number(r.amount_eur),
      guest: stay?.guest_full_name ?? 'Unknown guest',
      flat: stay?.units?.name ?? '',
      channel: stay?.channel_name ?? '',
      arrival: stay?.arrival_date ?? '',
      departure: stay?.departure_date ?? '',
      paid: Number(doc.totalPaid ?? 0),
      nightlyRate: Number(doc.pricing?.nightlyRate ?? 0),
    }
  })
}

async function loadRefunds(): Promise<DeskRefund[]> {
  const { data, error } = await supabase
    .from('money_items')
    .select('id, status, amount_eur, reason, created_at, reservations(guest_full_name, units(name))')
    .eq('kind', 'refund')
  if (error) throw new Error(error.message)
  return data.map((r) => ({
    id: r.id,
    guest: r.reservations?.guest_full_name ?? 'Unknown guest',
    flat: r.reservations?.units?.name ?? '',
    amount: Number(r.amount_eur),
    reason: r.reason,
    status: r.status,
    createdAt: r.created_at,
  }))
}

const REFUSED: Record<string, string> = {
  conflict: 'This one changed meanwhile: decided already, or not fixed yet. The desk is up to date now.',
  not_allowed: 'That is above your limits. Ask a senior colleague.',
  not_found: 'This request is not here any more.',
}

/** The Guest Experience desk in the admin dashboard (/admin/compensation, /refunds, /reviews). */
export function GxDeskScreen({ tab }: { tab: GxTab }) {
  const data = useAdmin()
  const { requestId } = useParams()
  const requests = useLiveQuery('gx-requests', loadRequests, [{ table: 'compensation_requests' }, { table: 'cases' }])
  const refunds = useLiveQuery('gx-refunds', loadRefunds, [{ table: 'money_items' }], tab === 'refunds')
  const reload = requests.reload

  const onDecide = useCallback(
    async (id: string, optionId: 'nights' | 'asked' | 'voucher', message: string): Promise<{ ok: true } | { ok: false; reason: string }> => {
      try {
        const outcome = await send({ type: 'compensation.decided', requestId: id, optionId, message })
        reload()
        return outcome.refused ? { ok: false, reason: REFUSED[outcome.refused.code] ?? outcome.refused.reason } : { ok: true }
      } catch (e) {
        return { ok: false, reason: e instanceof ApiError && e.reason === 'signed_out' ? 'Please sign in again.' : 'Could not send. Check your connection and try again.' }
      }
    },
    [reload],
  )

  return (
    <GxDeskView
      tab={tab}
      desk={data.me.desk}
      requests={requests.value ?? []}
      refunds={refunds.value ?? []}
      selectedId={requestId}
      now={data.now}
      today={berlinDate(data.now)}
      basePath="/admin/compensation"
      loading={requests.loading || (tab === 'refunds' && refunds.loading)}
      onDecide={onDecide}
    />
  )
}
