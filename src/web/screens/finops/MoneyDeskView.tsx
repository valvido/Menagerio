import { useState } from 'react'
import { DONE_VERB, MONEY_TABS, eur, openCounts, sortForDesk, stateLine, whenLine, type MoneyKind } from '../../../domain/money'
import { Button, Display, Mono, Panel, Pill, Text } from '../../ui'

/** One money thing as the desk shows it: a money_items row with the guest and flat. */
export type DeskItem = {
  id: string
  kind: MoneyKind
  status: 'open' | 'done'
  amount_eur: number
  reason: string
  details: string | null
  photo_paths: string[]
  company: string | null
  case_id: string | null
  due_on: string | null
  created_at: string
  done_at: string | null
  guest: string
  flat: string
  channel: string
}

export type MoneyDeskProps = {
  kind: MoneyKind
  items: readonly DeskItem[]
  /** Berlin date, YYYY-MM-DD. */
  today: string
  /** Marks one done; answers false (with a reason shown) when it did not work. */
  onDone: (id: string) => Promise<{ ok: true } | { ok: false; reason: string }>
  loading?: boolean
  error?: string | null
}

const CHANNEL: Record<string, string> = { bookingcom: 'Booking.com', airbnbOfficial: 'Airbnb', direct: 'Direct' }

/**
 * Fin-Desk: one tab of money things (payments, refunds to pay, deposit claims
 * or company invoices). Each row names the guest, the flat, the state and when;
 * one click marks it done. A deposit claim opens its damage and photos.
 */
export function MoneyDeskView({ kind, items, today, onDone, loading, error }: MoneyDeskProps) {
  const tab = MONEY_TABS.find((t) => t.kind === kind)!
  const counts = openCounts(items)
  const total = Object.values(counts).reduce((a, b) => a + b, 0)
  const rows = sortForDesk(items.filter((i) => i.kind === kind))
  const [busy, setBusy] = useState<string | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [openId, setOpenId] = useState<string | null>(null)
  const opened = rows.find((r) => r.id === openId && r.kind === 'deposit_claim')

  async function done(id: string) {
    setBusy(id)
    setProblem(null)
    const result = await onDone(id)
    if (!result.ok) setProblem(result.reason)
    setBusy(null)
  }

  return (
    <section className="fo-page" aria-labelledby="fo-title">
      <header className="fo-head">
        <Mono size="sm" className="muted">
          {total === 1 ? '1 money thing to close' : `${total} money things to close`}
        </Mono>
        <Display size={32} as="h1" id="fo-title">
          {tab.heading}
        </Display>
      </header>

      {problem && (
        <Text role="alert" size="sm" style={{ fontWeight: 600 }}>
          {problem}
        </Text>
      )}
      {error && (
        <Text role="status" size="sm" tone="sec">
          {error}
        </Text>
      )}

      <div className="fo-desk">
        <Panel className="fo-table-wrap">
          <table className="fo-table">
            <caption className="fo-sr">{tab.heading}</caption>
            <thead>
              <tr>
                <th scope="col">Guest</th>
                <th scope="col">Flat</th>
                <th scope="col">State</th>
                <th scope="col">When</th>
                <th scope="col">
                  <span className="fo-sr">Open or done</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id} data-done={row.status === 'done' || undefined} aria-current={row.id === openId || undefined}>
                  <th scope="row" className="fo-guest">
                    {row.kind === 'deposit_claim' ? (
                      <Button variant="ghost" size="sm" onClick={() => setOpenId(row.id === openId ? null : row.id)} aria-expanded={row.id === openId}>
                        {row.guest}
                      </Button>
                    ) : (
                      row.guest
                    )}
                  </th>
                  <td>{row.flat}</td>
                  <td>{stateLine(row)}</td>
                  <td className="fo-when">{whenLine(row, today)}</td>
                  <td className="fo-action">
                    {row.status === 'done' ? (
                      <Pill tone="done">Done</Pill>
                    ) : (
                      <Button
                        size="sm"
                        variant="primary"
                        disabled={busy !== null}
                        aria-label={`${DONE_VERB[row.kind].button}: ${row.guest}, ${eur(row.amount_eur)}`}
                        onClick={() => void done(row.id)}
                      >
                        {busy === row.id ? 'Saving…' : DONE_VERB[row.kind].button}
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!rows.length && (
            <Text tone="sec" as="p" style={{ padding: 16 }}>
              {loading ? 'Loading…' : 'Nothing here. All closed.'}
            </Text>
          )}
        </Panel>

        {opened && (
          <Panel as="aside" className="fo-claim" aria-label={`Deposit claim, ${opened.flat}`}>
            <Mono size="sm" className="muted">
              Deposit claim · {opened.flat}
            </Mono>
            <Text style={{ fontWeight: 600 }}>
              {opened.guest} · {CHANNEL[opened.channel] ?? opened.channel}
            </Text>
            <Text>{opened.reason}</Text>
            {opened.details && (
              <Text tone="sec" style={{ whiteSpace: 'pre-line' }}>
                {opened.details}
              </Text>
            )}
            <Text size="sm">Quote: {eur(opened.amount_eur)}</Text>
            <Text size="sm" tone="sec">
              {opened.photo_paths.length ? `${opened.photo_paths.length} photos from the cleaning report` : 'No photos'}
              {opened.case_id ? ` · case ${opened.case_id}` : ''}
            </Text>
            <Text size="sm" tone="sec">
              Claim via {CHANNEL[opened.channel] ?? opened.channel}
            </Text>
          </Panel>
        )}
      </div>
    </section>
  )
}
