import { useState } from 'react'
import type { Tables } from '../../../domain/db.types'
import { AGENT_VOICE_MAX, mayEditAgentVoice } from '../../../domain/teams'
import { useLive } from '../../live'
import { Button, Chip, Display, Mono, Orb, Panel, Pill, Text, TextArea } from '../../ui'
import { useAdmin } from './data'
import { saveVoice, type VoiceSaveError } from './playbookApi'

type Voice = Tables<'agent_voices'>

const SAVE_ERRORS: Record<VoiceSaveError, string> = {
  forbidden: 'Only Guest Communication writes the agent’s voice.',
  invalid: `Write something, at most ${AGENT_VOICE_MAX} characters.`,
  stale: 'A colleague saved a newer version while you were writing. Copy your text, then reload their version.',
  signed_out: 'Your session has ended. Sign in again.',
  unavailable: 'The server could not be reached. Try again.',
}

/** One-click lines people often want; each adds itself to the end of the voice. */
const STARTERS = [
  'Never apologise. Go straight to what happens next.',
  'Do not use em dashes. Use a full stop or a comma instead.',
  'Be direct: one or two short sentences.',
  'Use the guest’s first name once, in the first message.',
  'No emojis.',
  'Talk only about the problem and the next step, nothing else.',
]

const when = (iso: string) =>
  new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Berlin' }).format(new Date(iso))

/**
 * The agent's voice (/admin/playbook?view=voice): how Erio sounds to guests,
 * in Guest Communication's own words, like a style guide. Every save is a new
 * version; the agent follows the newest from its next message.
 */
export function VoiceView() {
  const { me, people } = useAdmin()
  const voices = useLive('agent_voices', { order: { column: 'created_at', ascending: false } })
  const newest: Voice | undefined = voices.rows[0]
  const canEdit = mayEditAgentVoice(me.desk)

  // null: not edited, the editor shows the newest version as it changes.
  const [draft, setDraft] = useState<{ body: string; basedOn: string | null } | null>(null)
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState<{ tone: 'error' | 'ok'; text: string } | null>(null)

  const body = draft?.body ?? newest?.body ?? ''
  const dirty = draft !== null && draft.body.trim() !== (newest?.body ?? '')
  const overtaken = draft !== null && newest !== undefined && draft.basedOn !== newest.id
  const authorOf = (v: Voice) => (v.written_by_id ? (people.get(v.written_by_id)?.name ?? 'A colleague') : 'Arbio')
  const versionNumber = (v: Voice) => voices.rows.length - voices.rows.indexOf(v)

  function edit(next: string) {
    setStatus(null)
    setDraft((d) => ({ body: next, basedOn: d?.basedOn ?? newest?.id ?? null }))
  }

  function addLine(line: string) {
    edit(body.trim() ? `${body.trimEnd()}\n- ${line}` : `- ${line}`)
  }

  async function save() {
    if (!draft) return
    setBusy(true)
    const result = await saveVoice(draft.body, draft.basedOn)
    setBusy(false)
    if (result.ok) {
      setDraft(null)
      setStatus({ tone: 'ok', text: 'Saved. The agent writes this way from its next message.' })
    } else {
      setStatus({ tone: 'error', text: SAVE_ERRORS[result.error] })
    }
    voices.reload()
  }

  return (
    <div className="adm-split">
      <Panel as="section" aria-labelledby="voice-title" className="adm-rule">
        <div className="adm-between" style={{ alignItems: 'flex-start' }}>
          <div className="adm-stack-4">
            <Mono size="sm" className="muted">
              {newest ? `Agent voice · version ${versionNumber(newest)} · ${authorOf(newest)}, ${when(newest.created_at)}` : 'Agent voice'}
            </Mono>
            <Display size={32} as="h2" id="voice-title">
              How Erio sounds
            </Display>
          </div>
          <Pill tone={dirty ? 'wait' : 'agent'}>{dirty ? 'Not saved' : 'Live'}</Pill>
        </div>

        <Text tone="sec">
          Write how the agent talks to guests and drafts for you: tone, length, what to leave out, words and punctuation to avoid. The agent reads it before every
          message, in chat, on calls and in drafts. It changes how the agent writes, never what it does: safety advice, privacy and door codes stay as the
          rules say.
        </Text>

        {canEdit && (
          <div className="adm-stack-8">
            <Mono size="sm" className="muted">
              Add a line
            </Mono>
            <div className="adm-row-8 adm-wrap" role="group" aria-label="Add a line to the voice">
              {STARTERS.map((line) => (
                <Chip key={line} shape="pill" size="sm" disabled={busy || body.includes(line)} onClick={() => addLine(line)}>
                  {line}
                </Chip>
              ))}
            </div>
          </div>
        )}

        <TextArea
          label="The agent's voice"
          hint={`${body.length} / ${AGENT_VOICE_MAX} characters · plain words, one guideline per line works best`}
          rows={14}
          value={body}
          maxLength={AGENT_VOICE_MAX}
          readOnly={!canEdit}
          onChange={(e) => edit(e.target.value)}
        />

        {overtaken && (
          <Text role="status" size="sm" tone="sec">
            {newest ? `${authorOf(newest)} saved a newer version while you were writing.` : ''}
          </Text>
        )}
        {status && (
          <Text role={status.tone === 'error' ? 'alert' : 'status'} className={status.tone === 'error' ? 'ui-error' : undefined} size="sm">
            {status.text}
          </Text>
        )}

        {canEdit ? (
          <div className="adm-row-8">
            <Button variant="brand" disabled={busy || !dirty || !body.trim()} onClick={() => void save()}>
              {busy ? 'Saving…' : 'Save new version'}
            </Button>
            <Button
              disabled={busy || draft === null}
              onClick={() => {
                setDraft(null)
                setStatus(null)
              }}
            >
              {overtaken ? 'Load their version' : 'Discard changes'}
            </Button>
          </div>
        ) : (
          <Text size="sm" tone="muted">
            Guest Communication writes the agent’s voice.
          </Text>
        )}
      </Panel>

      <section aria-labelledby="voice-history" className="adm-rules">
        <div className="adm-row-8">
          <Orb state="idle" size={24} />
          <Display size={20} as="h3" id="voice-history">
            Versions
          </Display>
        </div>
        <ol className="adm-stack-8" style={{ listStyle: 'none', margin: 0, padding: 0 }}>
          {voices.rows.map((v) => (
            <li key={v.id}>
              <Panel className="adm-rule-item adm-stack-4" aria-current={v.id === newest?.id ? 'true' : undefined}>
                <div className="adm-between">
                  <Text size="sm" style={{ fontWeight: 500 }}>
                    Version {versionNumber(v)} · {authorOf(v)}
                  </Text>
                  <Text size="xs" tone="muted">
                    {v.id === newest?.id ? 'Live' : when(v.created_at)}
                  </Text>
                </div>
                <Text size="xs" tone="sec" className="adm-voice-excerpt">
                  {v.body}
                </Text>
                {canEdit && v.id !== newest?.id && (
                  <div>
                    <Button size="sm" variant="ghost" disabled={busy} onClick={() => edit(v.body)}>
                      Bring this version back
                    </Button>
                  </div>
                )}
              </Panel>
            </li>
          ))}
          {voices.rows.length === 0 && <Text tone="sec">{voices.loading ? 'Loading the voice…' : 'No voice written yet.'}</Text>}
        </ol>
      </section>
    </div>
  )
}
