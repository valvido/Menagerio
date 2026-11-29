// The agent's brief for the operator, at the top of the case's right column:
// what happened in two or three sentences, what matters, what to do next.
// Asked again whenever the case gets a new line, a new holder or a ticket changes.
import { useEffect, useState } from 'react'
import { Button, Card, Mono, Text } from '../../ui'
import { languageApi, type CaseBrief as Brief } from './languageApi'
import { briefKey, type BriefInput } from './logic/brief'

type State = { status: 'loading' } | { status: 'ready'; brief: Brief } | { status: 'failed'; error: string }

export function CaseBrief({ input }: { input: BriefInput }) {
  const [state, setState] = useState<State>({ status: 'loading' })
  const [asked, setAsked] = useState(0)
  const key = briefKey(input)

  useEffect(() => {
    let live = true
    // The last brief stays up while a newer one is asked for. A short wait so a burst of new lines asks once.
    const timer = setTimeout(() => {
      void languageApi.brief(input).then((answer) => {
        if (!live) return
        setState(answer.ok ? { status: 'ready', brief: answer.value } : { status: 'failed', error: answer.error })
      })
    }, 400)
    return () => {
      live = false
      clearTimeout(timer)
    }
    // `key` stands for everything in `input` the brief depends on.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, asked])

  return (
    <Card className="adm-stack-8 adm-brief" style={{ padding: 16 }} aria-labelledby="case-brief" aria-busy={state.status === 'loading'}>
      <div className="adm-between">
        <Mono size="sm" className="muted" id="case-brief">
          Agent summary
        </Mono>
        <Button size="sm" variant="ghost" onClick={() => {
            setState({ status: 'loading' })
            setAsked((n) => n + 1)
          }} disabled={state.status === 'loading'}>
          Refresh
        </Button>
      </div>
      {state.status === 'loading' && <Text size="sm" tone="sec">The agent is reading the case…</Text>}
      {state.status === 'failed' && <Text size="sm" tone="sec">No summary: {state.error}</Text>}
      {state.status === 'ready' && (
        <>
          <Text size="sm">{state.brief.summary}</Text>
          {state.brief.facts.length > 0 && (
            <div className="adm-stack-4">
              <Mono size="sm" className="muted">
                Key facts
              </Mono>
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
          <div className="adm-stack-4">
            <Mono size="sm" className="muted">
              What to do
            </Mono>
            <ol className="adm-brief-list" aria-label="What to do">
              {state.brief.nextSteps.map((s) => (
                <li key={s}>
                  <Text size="sm" style={{ fontWeight: 500 }}>
                    {s}
                  </Text>
                </li>
              ))}
            </ol>
          </div>
        </>
      )}
    </Card>
  )
}
