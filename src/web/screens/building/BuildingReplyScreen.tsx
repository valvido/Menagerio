import { useEffect, useState, type FormEvent } from 'react'
import { useParams } from 'react-router'
import { Button, Chip, Input, Tag, Text, TextArea } from '../../ui'
import { loadReplyForm, sendReply, type LinkClosed, type ReplyForm } from './api'
import { asksForTime, errorsFromServer, replyToSend, STATUS_OPTIONS, type FieldErrors, type ReplyDraft } from './logic'
import './building.css'

const CLOSED: Record<LinkClosed, string> = {
  unknown: 'This link does not work. Please use the link from our email.',
  expired: 'This link has expired. Please call us, or answer the email.',
  answered: 'Thank you: your answer already reached us. To change it, please answer the email.',
  too_many_requests: 'Too many tries from here. Please wait a few minutes.',
  unavailable: 'We could not reach Arbio just now. Please try again in a moment.',
}

const EMPTY: ReplyDraft = { status: null, backOn: '', company: '', name: '', note: '' }

/**
 * The building management's reply form (BM-Reply), behind the one-time link in
 * the emergency email. No login: the link is the key, and the first answer
 * uses it up.
 */
export function BuildingReplyScreen() {
  const { token = '' } = useParams()
  const [form, setForm] = useState<ReplyForm | null>(null)
  const [closed, setClosed] = useState<LinkClosed | null>(null)
  const [draft, setDraft] = useState<ReplyDraft>(EMPTY)
  const [errors, setErrors] = useState<FieldErrors>({})
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)

  useEffect(() => {
    let live = true
    void loadReplyForm(token).then((result) => {
      if (!live) return
      if (result.ok) setForm(result.form)
      else setClosed(result.closed)
    })
    return () => {
      live = false
    }
  }, [token])

  const set = <K extends keyof ReplyDraft>(key: K, value: ReplyDraft[K]) => setDraft((d) => ({ ...d, [key]: value }))

  async function submit(e: FormEvent) {
    e.preventDefault()
    const checked = replyToSend(draft)
    if (!checked.ok) return setErrors(checked.errors)
    setErrors({})
    setBusy(true)
    const result = await sendReply(token, checked.reply)
    setBusy(false)
    if (result.ok) setDone(true)
    else if ('issues' in result) setErrors(errorsFromServer(result.issues))
    else setClosed(result.closed)
  }

  return (
    <main className="bm-page ar">
      <header className="bm-head">
        <span className="disp" style={{ fontSize: 22, letterSpacing: '-0.04em' }}>
          Arbio
        </span>
        <Tag style={{ alignSelf: 'flex-start' }}>Hausverwaltung · no login</Tag>
        {form && (
          <>
            <h1 className="disp d-32" style={{ margin: 0 }}>
              {form.problem} · {form.place}
            </h1>
            <Text size="sm" tone="sec">
              Your answer goes straight to the people handling it. Flats: {form.flats}. Since {form.since}.
            </Text>
          </>
        )}
      </header>

      {done ? (
        <section className="bm-body" role="status" aria-label="Answer sent">
          <h2 className="disp d-24" style={{ margin: 0 }}>
            Thank you. Your answer reached Arbio.
          </h2>
          <Text tone="sec">We tell our guests and keep them updated. You can close this page.</Text>
        </section>
      ) : closed ? (
        <section className="bm-body" role="alert">
          <Text>{CLOSED[closed]}</Text>
        </section>
      ) : !form ? (
        <section className="bm-body">
          <Text tone="muted">Opening the form…</Text>
        </section>
      ) : (
        <form className="bm-body" onSubmit={(e) => void submit(e)} noValidate>
          <div className="bm-status">
            <Text id="bm-status" size="sm">
              Status
            </Text>
            <div className="bm-choices" role="group" aria-labelledby="bm-status" aria-describedby={errors.status ? 'bm-status-error' : undefined}>
              {STATUS_OPTIONS.map((o) => (
                <Chip key={o.value} className="bm-choice" selected={draft.status === o.value} onClick={() => set('status', o.value)}>
                  {o.label}
                </Chip>
              ))}
            </div>
            {errors.status && (
              <Text id="bm-status-error" size="sm" role="alert">
                {errors.status}
              </Text>
            )}
          </div>
          {asksForTime(draft.status) && (
            <Input
              label="Back on (expected)"
              type="datetime-local"
              value={draft.backOn}
              onChange={(e) => set('backOn', e.target.value)}
              error={errors.backOn}
              hint="Berlin time"
              required={draft.status === 'planned'}
            />
          )}
          <Input label="Company doing the work" value={draft.company} onChange={(e) => set('company', e.target.value)} autoComplete="organization" />
          <Input label="Your name" placeholder="Name, Hausverwaltung" value={draft.name} onChange={(e) => set('name', e.target.value)} error={errors.name} required autoComplete="name" />
          <TextArea label="Note" rows={3} value={draft.note} onChange={(e) => set('note', e.target.value)} />
          <div className="bm-foot">
            <Button type="submit" variant="primary" size="lg" block disabled={busy}>
              {busy ? 'Sending…' : 'Send to Arbio'}
            </Button>
          </div>
        </form>
      )}
    </main>
  )
}
