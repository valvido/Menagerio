import { useState } from 'react'
import { useParams } from 'react-router'
import { ApiError, send } from '../../api'
import { Button, ButtonLink, Card, Checkbox, ChoiceCard, Display, Icon, Input, Mono, PhoneLayout, Text } from '../../ui'
import type { OwnerState } from './data'
import { answerFrom, earlierRepairs, guestsNow, optionNote, optionsOf, requestState, signature, stateLine, type ConsentForm } from './logic'

/**
 * Owner-Consent: one consent request (S01: the gas boiler in Loft 31). The
 * fault, the technician, earlier repairs and who stays now; the options, or
 * "Call me first"; the owner's name and "I agree in writing". Sent as an
 * owner.answered event; the answer lands in Property Management's Decisions.
 */
export function OwnerConsent({ owner }: { owner: OwnerState }) {
  const { jobId } = useParams()
  const request = owner.data?.requests.find((r) => r.job_id === jobId)
  const back = <ButtonLink to="/owner" variant="secondary" icon={<Icon name="back" size={18} />} label="Back" className="ow-round" />

  return (
    <PhoneLayout
      header={
        <div className="ow-between" style={{ width: '100%' }}>
          {back}
          <Mono size="sm" className="muted">
            Consent request{request?.case_id ? ` · ${request.case_id}` : ''}
          </Mono>
          <span style={{ width: 40 }} />
        </div>
      }
    >
      {request ? (
        <Request key={request.job_id} owner={owner} request={request} />
      ) : (
        <Text tone="sec" as="p" style={{ padding: 16 }}>
          {owner.data ? 'This request is not here (any more).' : owner.error ?? 'Loading…'}
        </Text>
      )}
    </PhoneLayout>
  )
}

type Request = NonNullable<OwnerState['data']>['requests'][number]

function Request({ owner, request }: { owner: OwnerState; request: Request }) {
  const options = optionsOf(request)
  const state = requestState(request)
  const earlier = earlierRepairs(request.earlier)
  const guests = guestsNow(request.guests_now)
  const [form, setForm] = useState<ConsentForm>(() => ({
    choice: null,
    name: signature(owner.data?.personName ?? null, owner.data?.profile?.company ?? null),
    agreed: false,
  }))
  const [sending, setSending] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const [sent, setSent] = useState<string | null>(null)
  const contact = owner.data?.profile?.contact_name ?? 'Property Management'

  const facts: [string, string | null][] = [
    ['Fault', request.details ?? request.title],
    ['Technician', request.technician],
    ['Earlier', earlier.length ? earlier.join('\n') : 'No repairs in the 60 days before'],
    ['Guests now', guests ?? 'Nobody'],
  ]

  async function submit() {
    const answer = answerFrom(form, options)
    if (!answer.ok) return setProblem(answer.reason)
    setProblem(null)
    setSending(true)
    try {
      const outcome = await send({ type: 'owner.answered', jobId: request.job_id, answer: answer.answer, signedAs: answer.signedAs })
      if (outcome.refused) {
        setProblem(outcome.refused.code === 'conflict' ? 'This request was already answered or changed. Look again.' : 'This request is no longer open.')
      } else {
        setSent(answer.answer.kind === 'call' ? `${contact} calls you.` : `Sent to Property Management. ${contact} takes it from here.`)
      }
      owner.reload()
    } catch (e) {
      setProblem(e instanceof ApiError && e.reason === 'signed_out' ? 'Please sign in again.' : 'Could not send. Check your connection and try again.')
    } finally {
      setSending(false)
    }
  }

  const answering = state.kind === 'open' && !sent

  return (
    <form
      className="ow-stack-14"
      style={{ padding: '0 16px 24px' }}
      onSubmit={(e) => {
        e.preventDefault()
        void submit()
      }}
    >
      <Display size={32} as="h1">
        {request.title}, {request.flat}
      </Display>
      <Card className="ow-facts" as="section" aria-label="What happened">
        <dl>
          {facts
            .filter((f): f is [string, string] => Boolean(f[1]))
            .map(([term, value]) => (
              <div key={term} className="ow-fact t-sm">
                <dt className="sec">{term}</dt>
                <dd>{value}</dd>
              </div>
            ))}
        </dl>
      </Card>

      {!answering ? (
        <Card className="ow-card" role="status">
          <Text style={{ fontWeight: 500 }}>{sent ?? stateLine(state)}</Text>
          <ButtonLink to="/owner" size="sm" style={{ alignSelf: 'flex-start' }}>
            Back to your flats
          </ButtonLink>
        </Card>
      ) : (
        <>
          <fieldset className="ow-choices">
            <legend className="mono-sm muted">Choose one</legend>
            {options.map((o) => (
              <ChoiceCard
                key={o.id}
                name="choice"
                value={o.id}
                label={o.label}
                note={optionNote(o)}
                checked={form.choice === o.id}
                onChange={() => setForm({ ...form, choice: o.id })}
              />
            ))}
            <ChoiceCard
              name="choice"
              value="call"
              label="Call me first"
              note={`${contact} calls you to talk it through`}
              checked={form.choice === 'call'}
              onChange={() => setForm({ ...form, choice: 'call', agreed: false })}
            />
          </fieldset>
          <Input label="Your name" value={form.name} maxLength={200} autoComplete="name" onChange={(e) => setForm({ ...form, name: e.target.value })} />
          <div className="ow-send">
            {form.choice !== 'call' && (
              <Checkbox label="I agree in writing" checked={form.agreed} onChange={(e) => setForm({ ...form, agreed: e.target.checked })} />
            )}
            {problem && (
              <Text role="alert" size="sm" style={{ fontWeight: 600 }}>
                {problem}
              </Text>
            )}
            <Button type="submit" variant="brand" size="lg" block disabled={sending}>
              {sending ? 'Sending…' : form.choice === 'call' ? 'Ask for a call' : 'Send to Property Management'}
            </Button>
          </div>
        </>
      )}
    </form>
  )
}
