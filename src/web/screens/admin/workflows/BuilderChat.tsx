import { useEffect, useRef, useState, type FormEvent } from 'react'
import type { Change, Workflow } from '../../../../domain/workflows'
import { Bubble, Button, Card, Input, Mono, Orb, Text } from '../../../ui'
import { problemOf, workflowsApi, type BuilderAnswer, type BuilderTurn } from './workflowsApi'

export type Proposal = Extract<BuilderAnswer, { kind: 'edits' }>

type Said = BuilderTurn & { proposal?: Proposal }

/**
 * The builder chat beside the canvas (design/screens/Flow-Build). The admin
 * describes a change; the builder answers with edits, shown on the canvas as a
 * highlighted proposal to accept or undo, or with a question or an
 * explanation. `ask` is sent once when the chat opens (from "Build it").
 */
export function BuilderChat({
  workflowId,
  proposal,
  onProposal,
  onAccept,
  readOnly,
  ask,
}: {
  workflowId: string
  proposal: Proposal | null
  onProposal: (proposal: Proposal | null) => void
  onAccept: (proposal: Proposal) => Promise<boolean>
  readOnly: boolean
  ask?: string
}) {
  const [turns, setTurns] = useState<Said[]>([])
  const [text, setText] = useState('')
  const [thinking, setThinking] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [decided, setDecided] = useState<Record<number, 'accepted' | 'undone'>>({})
  const asked = useRef(false)
  const end = useRef<HTMLLIElement>(null)

  async function send(message: string) {
    // The server takes at most 40 earlier turns of at most 4000 characters each.
    const history = turns.slice(-40).map(({ from, text }) => ({ from, text: text.slice(0, 4000) }))
    setTurns((t) => [...t, { from: 'admin', text: message }])
    setThinking(true)
    setError(null)
    const result = await workflowsApi.ask(workflowId, message, history)
    setThinking(false)
    if (!result.ok) return setError(problemOf(result))
    const answer = result.answer
    setTurns((t) => [...t, { from: 'builder', text: answer.text, proposal: answer.kind === 'edits' ? answer : undefined }])
    onProposal(answer.kind === 'edits' ? answer : null)
  }

  useEffect(() => {
    if (ask && !asked.current && !readOnly) {
      asked.current = true
      void send(ask)
    }
    // Sent once, when the chat opens with a description from the workflow list.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ask])

  useEffect(() => {
    end.current?.scrollIntoView?.({ block: 'nearest' })
  }, [turns.length, thinking])

  function submit(event: FormEvent) {
    event.preventDefault()
    if (!text.trim() || thinking) return
    void send(text.trim())
    setText('')
  }

  return (
    <aside aria-label="Builder chat" className="wf-side wf-chat">
      <div className="wf-chat-head">
        <Orb state={thinking ? 'think' : 'listen'} size={30} />
        <span className="adm-stack-2">
          <span style={{ fontWeight: 500 }}>Builder</span>
          <Text size="xs" tone="muted">
            Changes the canvas with the same edits you make
          </Text>
        </span>
      </div>
      <ol className="adm-plain wf-chat-thread" aria-live="polite">
        {turns.length === 0 && (
          <li>
            <Bubble from="guest">Tell me what should happen in this kind of case, or ask me what this workflow does.</Bubble>
          </li>
        )}
        {turns.map((turn, i) => (
          <li key={i} className="adm-stack-8">
            <Bubble from={turn.from === 'admin' ? 'human' : 'guest'}>{turn.text}</Bubble>
            {turn.proposal && (
              <ProposalCard
                proposal={turn.proposal}
                open={turn.proposal === proposal}
                decided={decided[i]}
                onAccept={async () => {
                  if (!(await onAccept(turn.proposal!))) return
                  setDecided((d) => ({ ...d, [i]: 'accepted' }))
                  onProposal(null)
                }}
                onUndo={() => {
                  setDecided((d) => ({ ...d, [i]: 'undone' }))
                  onProposal(null)
                }}
              />
            )}
          </li>
        ))}
        {thinking && (
          <li>
            <Text size="sm" tone="muted" role="status">
              Thinking…
            </Text>
          </li>
        )}
        <li ref={end} aria-hidden="true" />
      </ol>
      {error && (
        <Text role="alert" className="ui-error wf-chat-error">
          {error}
        </Text>
      )}
      {readOnly ? (
        <Text size="sm" tone="muted" className="wf-chat-form">
          Guest Communication changes workflows.
        </Text>
      ) : (
        <form className="wf-chat-form" onSubmit={submit}>
          <Input label="Message the builder" hideLabel size="sm" className="wf-grow" placeholder="Describe a change…" maxLength={2000} value={text} onChange={(e) => setText(e.target.value)} />
          <Button type="submit" variant="primary" disabled={thinking || !text.trim()}>
            Send
          </Button>
        </form>
      )}
    </aside>
  )
}

const stepTitle = (workflow: Workflow, change: Change) => (change.stepId ? (workflow.steps.find((s) => s.id === change.stepId)?.title ?? change.before ?? change.stepId) : 'Workflow')

function ProposalCard({ proposal, open, decided, onAccept, onUndo }: { proposal: Proposal; open: boolean; decided?: 'accepted' | 'undone'; onAccept: () => Promise<void>; onUndo: () => void }) {
  const [busy, setBusy] = useState(false)
  return (
    <Card as="section" className="wf-proposal" aria-label="Proposed changes">
      <Mono size="sm" className="muted">
        {proposal.changes.length} {proposal.changes.length === 1 ? 'change' : 'changes'}
        {!open && ` · ${decided ?? 'replaced'}`}
      </Mono>
      <ul className="adm-plain adm-stack-8">
        {proposal.changes.slice(0, 12).map((c, i) => (
          <li key={i} className="t-sm adm-stack-2">
            <span style={{ fontWeight: 500 }}>
              {stepTitle(proposal.workflow, c)}
              {c.change !== 'changed' && ` · ${c.change}`}
            </span>
            {c.change === 'changed' && (
              <span className="sec">
                {c.what}: {c.before && <s>{c.before}</s>} → {c.after ?? 'none'}
              </span>
            )}
            {c.change === 'added' && <span className="sec">{c.after}</span>}
          </li>
        ))}
        {proposal.changes.length > 12 && <li className="t-sm muted">and {proposal.changes.length - 12} more</li>}
      </ul>
      {open && (
        <div className="adm-row-8">
          <Button
            size="sm"
            variant="brand"
            disabled={busy}
            onClick={async () => {
              setBusy(true)
              await onAccept()
              setBusy(false)
            }}
          >
            Accept
          </Button>
          <Button size="sm" disabled={busy} onClick={onUndo}>
            Undo
          </Button>
        </div>
      )}
    </Card>
  )
}
