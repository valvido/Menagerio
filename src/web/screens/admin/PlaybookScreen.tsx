import { useState } from 'react'
import { useSearchParams } from 'react-router'
import type { Tables } from '../../../domain/db.types'
import { TOPIC_IDS, type TopicId } from '../../../domain/playbook'
import { mayDecideLearnedRules } from '../../../domain/teams'
import { useLive } from '../../live'
import { Attn, Button, ButtonLink, Chip, Display, Mono, Orb, Panel, Pill, SegmentedToggle, Tag, Text } from '../../ui'
import { BrainView } from './BrainView'
import { useAdmin } from './data'
import { RULE_CATEGORY } from './logic/labels'
import { OntologyView } from './OntologyView'
import { decideRule, type RuleDecisionError } from './playbookApi'
import { useBrain } from './useBrain'
import { VoiceView } from './VoiceView'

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

const VIEWS = [
  { value: 'rules', label: 'Rules' },
  { value: 'voice', label: 'Voice' },
  { value: 'brain', label: 'Brain' },
  { value: 'ontology', label: 'Ontology' },
] as const
type View = (typeof VIEWS)[number]['value']

/**
 * Playbook (design/screens/Admin-Playbook): the rules the agent works by and
 * the learned ones waiting for approval; the agent's voice, how it sounds to
 * guests (/admin/playbook?view=voice); the brain, everything Arbio knows
 * about its places as a graph (/admin/playbook?view=brain); and the ontology
 * the brain is built on (/admin/playbook?view=ontology).
 */
export function PlaybookScreen() {
  const { me, now } = useAdmin()
  const rules = useLive('rules', { order: { column: 'title' } })
  const workflows = useLive('workflows')
  const [category, setCategory] = useState<Category>('all')
  const [params, setParams] = useSearchParams()
  const selectedId = params.get('rule')
  const initialSelect = params.get('node') ?? params.get('place')
  const rawTopic = params.get('topic')
  const initialTopic = TOPIC_IDS.includes(rawTopic as TopicId) ? (rawTopic as TopicId) : null
  const view: View = VIEWS.find((v) => v.value === params.get('view'))?.value ?? 'rules'
  const { brain, loading: brainLoading, error: brainError } = useBrain(rules.rows, now)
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

  const viewToggle = (
    <SegmentedToggle
      label="Playbook view"
      size={view === 'brain' && brain ? 'sm' : 'md'}
      options={VIEWS}
      value={view}
      onChange={(next) => setParams(next === 'rules' ? {} : { view: next })}
    />
  )

  // Full-bleed Obsidian Macro 3D stage for the AI Brain (matching Agents overview),
  // with the Playbook view switch integrated seamlessly into its floating glass top bar.
  if (view === 'brain' && brain) {
    return (
      <BrainView
        key={`${initialSelect ?? 'all'}|${initialTopic ?? ''}`}
        brain={brain}
        initialSelect={initialSelect}
        initialTopic={initialTopic}
        viewSwitch={viewToggle}
      />
    )
  }

  return (
    // Rules and Voice fit the window: the list and the open rule each scroll on their own.
    <div className={view === 'rules' || view === 'voice' ? 'adm-page adm-fill adm-playbook' : 'adm-page'}>
      <header className="adm-head">
        <div className="adm-stack-8">
          <Mono size="sm" className="muted">
            How we work · {settled.filter((r) => r.status === 'active').length} active rules · {waiting.length} waiting for approval
            {brain ? ` · ${brain.findings.length} to check in the brain` : ''}
          </Mono>
          <Display size={48} as="h1">
            Playbook
          </Display>
        </div>
        {viewToggle}
      </header>

      {view === 'voice' ? (
        <VoiceView />
      ) : view !== 'rules' ? (
        brain ? (
          <OntologyView
            brain={brain}
            onOpenBrain={() => setParams({ view: 'brain' })}
            onExploreTopic={(t) => setParams({ view: 'brain', topic: t })}
          />
        ) : (
          <Text tone={brainError ? 'default' : 'sec'} role={brainError ? 'alert' : 'status'} className={brainError ? 'ui-error' : undefined}>
            {brainError ? `The brain could not be built: ${brainError}` : brainLoading ? 'Building the brain…' : ''}
          </Text>
        )
      ) : (
        <RulesView {...{ loading: rules.loading, waiting, categories, shown, selected, category, setCategory, busy, error, canDecide, decide, workflows: workflows.rows }} />
      )}
    </div>
  )
}

type RulesViewProps = {
  loading: boolean
  waiting: Rule[]
  categories: Rule['category'][]
  shown: Rule[]
  selected: Rule | undefined
  category: Category
  setCategory: (category: Category) => void
  busy: boolean
  error: string | null
  canDecide: boolean
  decide: (rule: Rule, decision: 'approve' | 'reject') => Promise<void>
  /** Workflows, to link a rule to the one it runs as. */
  workflows: Tables<'workflows'>[]
}

function RulesView({ loading, waiting, categories, shown, selected, category, setCategory, busy, error, canDecide, decide, workflows }: RulesViewProps) {
  return (
    <>

      {error && (
        <Text role="alert" className="ui-error">
          {error}
        </Text>
      )}

      {waiting.length > 0 && (
        <section aria-labelledby="learned" className="adm-stack-8 adm-learned-list">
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
          <div className="adm-row-8 adm-wrap" role="group" aria-label="Category">
            {(['all', ...categories] as Category[]).map((c) => (
              <Chip key={c} shape="pill" size="sm" selected={category === c} onClick={() => setCategory(c)}>
                {c === 'all' ? 'All' : RULE_CATEGORY[c]}
              </Chip>
            ))}
          </div>
          <nav aria-label="Rules in this category" className="adm-stack-8">
            {shown.map((rule) => (
              <Panel
                key={rule.id}
                to={`/admin/playbook?rule=${rule.id}`}
                className="adm-rule-item"
                aria-current={rule.id === selected?.id ? 'true' : undefined}
              >
                <span className="adm-stack-4">
                  <span>
                    <Tag>{RULE_CATEGORY[rule.category]}</Tag>
                  </span>
                  <span style={{ fontWeight: 500 }}>{rule.title}</span>
                  <Text size="xs" tone="muted">
                    {STATUS_LABEL[rule.status]} · used {rule.times_used} {rule.times_used === 1 ? 'time' : 'times'}
                  </Text>
                </span>
              </Panel>
            ))}
            {shown.length === 0 && <Text tone="sec">{loading ? 'Loading rules…' : 'No rules here.'}</Text>}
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
            {workflows
              .filter((w) => w.rule_id === selected.id)
              .map((w) => (
                <div key={w.id} className="adm-rule-block">
                  <Mono size="sm" className="muted">
                    Runs as
                  </Mono>
                  <span>
                    <ButtonLink to={`/admin/workflows/${w.id}`} size="sm">
                      Workflow · {w.name} →
                    </ButtonLink>
                  </span>
                </div>
              ))}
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
