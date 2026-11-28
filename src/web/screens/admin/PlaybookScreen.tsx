import { useState } from 'react'
import type { Tables } from '../../../domain/db.types'
import { mayDecideLearnedRules } from '../../../domain/teams'
import { useLive } from '../../live'
import { Attn, Button, Display, Mono, Orb, Panel, Pill, SegmentedToggle, Tag, Text } from '../../ui'
import { useAdmin } from './data'
import { RULE_CATEGORY } from './logic/labels'
import { decideRule, type RuleDecisionError } from './playbookApi'

type Rule = Tables<'rules'>
type Category = Rule['category'] | 'all'

const DECISION_ERRORS: Record<RuleDecisionError, string> = {
  forbidden: 'Only Guest Communication approves learned rules.',
  not_waiting: 'Someone has already decided this rule.',
  not_found: 'This rule no longer exists.',
  signed_out: 'Your session has ended. Sign in again.',
  unavailable: 'The server could not be reached. Try again.',
}

const STATUS_LABEL: Record<Rule['status'], string> = { active: 'Active', draft: 'Draft', waiting_for_approval: 'Waiting for approval' }

/** Playbook (design/screens/Admin-Playbook): the rules the agent works by, and the learned ones waiting for approval. */
export function PlaybookScreen() {
  const { me } = useAdmin()
  const rules = useLive('rules', { order: { column: 'title' } })
  const [category, setCategory] = useState<Category>('all')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const canDecide = mayDecideLearnedRules(me.desk)

  const waiting = rules.rows.filter((r) => r.status === 'waiting_for_approval')
  const settled = rules.rows.filter((r) => r.status !== 'waiting_for_approval')
  const categories = [...new Set(settled.map((r) => r.category))].sort()
  const shown = settled.filter((r) => category === 'all' || r.category === category)
  const selected = shown.find((r) => r.id === selectedId) ?? shown[0]

  async function decide(rule: Rule, decision: 'approve' | 'reject') {
    setBusy(true)
    setError(null)
    const result = await decideRule(rule.id, decision)
    setBusy(false)
    if (!result.ok) setError(DECISION_ERRORS[result.error])
    rules.reload()
  }

  return (
    <>
      <header className="adm-head">
        <div className="adm-stack-8">
          <Mono size="sm" className="muted">
            How we work · {settled.filter((r) => r.status === 'active').length} active rules · {waiting.length} waiting for approval
          </Mono>
          <Display size={48} as="h1">
            Playbook
          </Display>
        </div>
      </header>

      {error && (
        <Text role="alert" className="ui-error">
          {error}
        </Text>
      )}

      {waiting.length > 0 && (
        <section aria-labelledby="learned" className="adm-stack-8">
          <Display size={24} id="learned">
            Learned rules waiting for approval
          </Display>
          {waiting.map((rule) => (
            <Attn as="article" key={rule.id} className="adm-learned" aria-label={rule.title}>
              <Orb state="think" size={40} />
              <div className="adm-stack-4" style={{ flex: 1, minWidth: 260 }}>
                <Mono size="sm" className="muted">
                  Learned · {RULE_CATEGORY[rule.category]} · when {rule.applies_when}
                </Mono>
                <Display size={20} as="h3">
                  {rule.title}
                </Display>
                <Text size="sm" tone="sec" className="adm-pre">
                  {rule.agent_does}
                </Text>
              </div>
              {canDecide ? (
                <div className="adm-row-8">
                  <Button variant="brand" disabled={busy} onClick={() => void decide(rule, 'approve')}>
                    Approve rule
                  </Button>
                  <Button disabled={busy} onClick={() => void decide(rule, 'reject')}>
                    Reject
                  </Button>
                </div>
              ) : (
                <Text size="sm" tone="muted">
                  Guest Communication approves learned rules.
                </Text>
              )}
            </Attn>
          ))}
        </section>
      )}

      <div className="adm-split">
        <section aria-label="Rules" className="adm-rules">
          <SegmentedToggle<Category>
            label="Category"
            size="sm"
            value={category}
            onChange={setCategory}
            options={[{ value: 'all', label: 'All' }, ...categories.map((c) => ({ value: c, label: RULE_CATEGORY[c] }))]}
          />
          <nav aria-label="Rules in this category" className="adm-stack-8">
            {shown.map((rule) => (
              <Button
                key={rule.id}
                variant={rule.id === selected?.id ? 'secondary' : 'ghost'}
                className="adm-rule-item"
                aria-current={rule.id === selected?.id ? 'true' : undefined}
                onClick={() => setSelectedId(rule.id)}
              >
                <span className="adm-stack-2" style={{ alignItems: 'flex-start', textAlign: 'left' }}>
                  <Tag>{RULE_CATEGORY[rule.category]}</Tag>
                  <span style={{ fontWeight: 500 }}>{rule.title}</span>
                  <Text size="xs" tone="muted">
                    {STATUS_LABEL[rule.status]} · used {rule.times_used} {rule.times_used === 1 ? 'time' : 'times'}
                  </Text>
                </span>
              </Button>
            ))}
            {shown.length === 0 && <Text tone="sec">{rules.loading ? 'Loading rules…' : 'No rules here.'}</Text>}
          </nav>
        </section>

        {selected && (
          <Panel as="section" aria-label={`Rule: ${selected.title}`} className="adm-rule">
            <div className="adm-between" style={{ alignItems: 'flex-start' }}>
              <div className="adm-stack-4">
                <Mono size="sm" className="muted">
                  Rule · {RULE_CATEGORY[selected.category]} · {selected.source === 'learned' ? 'learned' : 'written'}
                </Mono>
                <Display size={32} as="h2">
                  {selected.title}
                </Display>
              </div>
              <Pill tone={selected.status === 'active' ? 'agent' : 'wait'}>{STATUS_LABEL[selected.status]}</Pill>
            </div>
            <RuleBlock label="When" text={selected.applies_when} />
            <RuleBlock label="Agent does" text={selected.agent_does} />
            {selected.tell_guest && <RuleBlock label="Tell the guest" text={selected.tell_guest} />}
            {selected.hand_to_person && <RuleBlock label="Hand to a person" text={selected.hand_to_person} />}
          </Panel>
        )}
      </div>
    </>
  )
}

function RuleBlock({ label, text }: { label: string; text: string }) {
  return (
    <div className="adm-rule-block">
      <Mono size="sm" className="muted">
        {label}
      </Mono>
      <Text className="adm-pre">{text}</Text>
    </div>
  )
}
