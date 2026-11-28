import { useCallback } from 'react'
import { Route, Routes } from 'react-router'
import { MONEY_TABS, openCounts, type MoneyKind } from '../../../domain/money'
import { berlinDate } from '../../../domain/time'
import { ApiError, send, useServerNow } from '../../api'
import { useLiveQuery } from '../../live'
import { signOut, supabase } from '../../session'
import { Button, DeskLayout, type NavEntry } from '../../ui'
import { DemoLauncher } from '../../demo'
import { MoneyDeskView, type DeskItem } from './MoneyDeskView'
import './finops.css'

async function loadItems(): Promise<DeskItem[]> {
  const { data, error } = await supabase
    .from('money_items')
    .select(
      'id, kind, status, amount_eur, reason, details, photo_paths, company, case_id, due_on, created_at, done_at, reservations(guest_full_name, channel_name, units(name))',
    )
  if (error) throw new Error(error.message)
  return data.map(({ reservations: stay, ...row }) => ({
    ...row,
    amount_eur: Number(row.amount_eur),
    guest: stay?.guest_full_name ?? 'Unknown guest',
    flat: stay?.units?.name ?? '',
    channel: stay?.channel_name ?? '',
  }))
}

const refusalText = (code: string) =>
  code === 'conflict' ? 'This one was already closed. The list is up to date now.' : 'This one is not here any more.'

/**
 * The FinOps desk under /finops (Fin-Desk), for Nadia: payments not charged
 * yet, refunds to pay, deposit claims and company invoices, each closed with
 * one click (a money.done event). New refunds and claims appear live.
 */
export function FinOpsScreen() {
  const items = useLiveQuery('finops-money', loadItems, [{ table: 'money_items' }])
  const today = berlinDate(useServerNow())
  const all = items.value ?? []
  const counts = openCounts(all)
  const reload = items.reload

  const onDone = useCallback(
    async (id: string): Promise<{ ok: true } | { ok: false; reason: string }> => {
      try {
        const outcome = await send({ type: 'money.done', itemId: id })
        reload()
        return outcome.refused ? { ok: false, reason: refusalText(outcome.refused.code) } : { ok: true }
      } catch (e) {
        return { ok: false, reason: e instanceof ApiError && e.reason === 'signed_out' ? 'Please sign in again.' : 'Could not save. Check your connection and try again.' }
      }
    },
    [reload],
  )

  const nav: NavEntry[] = MONEY_TABS.map((t) => ({
    to: t.path ? `/finops/${t.path}` : '/finops',
    label: t.label,
    end: !t.path,
    count: counts[t.kind] || undefined,
  }))
  const desk = (kind: MoneyKind) => (
    <MoneyDeskView kind={kind} items={all} today={today} onDone={onDone} loading={items.loading} error={items.error ? 'Could not load the latest. Trying again.' : null} />
  )

  return (
    <DeskLayout nav={nav} team="FinOps" tools={<DemoLauncher />}>
      <Routes>
        {MONEY_TABS.map((t) => (t.path ? <Route key={t.kind} path={t.path} element={desk(t.kind)} /> : <Route key={t.kind} index element={desk(t.kind)} />))}
      </Routes>
      <div style={{ padding: '0 28px 28px' }}>
        <Button variant="ghost" size="sm" onClick={() => void signOut()}>
          Sign out
        </Button>
      </div>
    </DeskLayout>
  )
}
