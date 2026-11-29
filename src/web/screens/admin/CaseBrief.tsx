// The agent's brief for the operator, at the top of the case's right column:
// what happened in two or three sentences, what matters, what to do next.
// Asked again whenever the case gets a new line, a new holder or a ticket changes.
import { useEffect, useState } from 'react'
import { Button, Checkbox, Text } from '../../ui'
import { languageApi, type CaseBrief as Brief } from './languageApi'
import { briefKey, type BriefInput } from './logic/brief'

type State = { status: 'loading' } | { status: 'ready'; brief: Brief } | { status: 'failed'; error: string }

export function CaseBrief({ input, onReady }: { input: BriefInput; onReady?: (brief: Brief) => void }) {
  const [state, setState] = useState<State>({ status: 'loading' })
  const [asked, setAsked] = useState(0)
  const [checked, setChecked] = useState<ReadonlySet<string>>(() => new Set())
  const key = briefKey(input)

  useEffect(() => {
    let live = true
    // The last brief stays up while a newer one is asked for. A short wait so a burst of new lines asks once.
    const timer = setTimeout(() => {
      void languageApi.brief(input).then((answer) => {
        if (!live) return
        if (answer.ok) {
          setState({ status: 'ready', brief: answer.value })
          onReady?.(answer.value)
        } else {
          setState({ status: 'failed', error: answer.error })
        }
      })
    }, 400)
    return () => {
      live = false
      clearTimeout(timer)
    }
    // `key` stands for everything in `input` the brief depends on.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, asked])

  const toggleStep = (step: string) => {
    setChecked((prev) => {
      const next = new Set(prev)
      if (next.has(step)) next.delete(step)
      else next.add(step)
      return next
    })
  }

  return (
    <section
      className="adm-attn-card adm-brief adm-stack-12"
      aria-labelledby="case-brief"
      aria-busy={state.status === 'loading'}
    >
      <div className="adm-between">
        <span className="adm-section-eyebrow adm-brand-label" id="case-brief">
          {input.needsPerson ? '✦ Needs your decision' : '✦ Agent summary'}
        </span>
        <Button
          size="sm"
          variant="ghost"
          onClick={() => {
            setState({ status: 'loading' })
            setAsked((n) => n + 1)
          }}
          disabled={state.status === 'loading'}
        >
          Refresh
        </Button>
      </div>

      {state.status === 'loading' && (
        <div className="adm-stack-8" role="status">
          <div className="adm-skeleton" style={{ width: '92%' }} aria-hidden="true" />
          <div className="adm-skeleton" style={{ width: '74%' }} aria-hidden="true" />
          <Text size="xs" tone="muted">
            The agent is reading the case…
          </Text>
        </div>
      )}

      {state.status === 'failed' && (
        <Text size="sm" tone="sec">
          No summary: {state.error}
        </Text>
      )}

      {state.status === 'ready' && (
        <>
          <Text size="sm" className="adm-measure">
            {state.brief.summary}
          </Text>
          {state.brief.facts.length > 0 && (
            <div className="adm-brief-group">
              <span className="adm-section-eyebrow">Key facts</span>
              <ul className="adm-brief-list" aria-label="Key facts">
                {state.brief.facts.map((f) => (
                  <li key={f}>
                    <Text size="sm" tone="sec">
                      {f}
                    </Text>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {state.brief.nextSteps.length > 0 && (
            <div className="adm-brief-group">
              <span className="adm-section-eyebrow">What to do</span>
              <ol className="adm-plain adm-stack-6" aria-label="What to do">
                {state.brief.nextSteps.map((s) => {
                  const done = checked.has(s)
                  return (
                    <li key={s}>
                      <Checkbox
                        checked={done}
                        onChange={() => toggleStep(s)}
                        className="adm-brief-step"
                        label={
                          <Text size="sm" className={done ? 'adm-step-done' : undefined} style={{ fontWeight: done ? 400 : 500 }}>
                            {s}
                          </Text>
                        }
                      />
                    </li>
                  )
                })}
              </ol>
            </div>
          )}
        </>
      )}
    </section>
  )
}
