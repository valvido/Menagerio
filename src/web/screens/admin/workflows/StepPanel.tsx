import {
  ACTS,
  ACTS_LABEL,
  AGENT_LEVELS,
  AGENT_TOOLS,
  describeStep,
  LEVELS,
  outcomeLabel,
  outcomesOf,
  STEP_TYPE_NAMES,
  STEP_TYPES,
  TRIGGER_EVENTS,
  TRIGGER_LABEL,
  type Edit,
  type FieldSpec,
  type FieldValue,
  type Issue,
  type Step,
  type Workflow,
} from '../../../../domain/workflows'
import { Button, Card, Checkbox, Display, FieldGroup, Input, Mono, SegmentedToggle, Select, Text, TextArea } from '../../../ui'

type Apply = (edits: Edit[]) => void

const NEW = 'new:'

/** The settings of one step (design/screens/Flow-Step). Every change is one edit. */
export function StepPanel({ workflow, step, issues, apply, readOnly, onClose }: { workflow: Workflow; step: Step; issues: Issue[]; apply: Apply; readOnly: boolean; onClose: () => void }) {
  const spec = STEP_TYPES[step.type]
  const order = workflow.steps.findIndex((s) => s.id === step.id) + 1
  const fields = spec.fields as Record<string, FieldSpec>
  const own = issues.filter((i) => i.stepId === step.id)
  const others = workflow.steps.filter((s) => s.id !== step.id)
  const set = (field: string, value: FieldValue | null) => apply([{ op: 'setField', stepId: step.id, field, value }])

  return (
    <aside aria-label="Step settings" className="wf-side">
      <div className="adm-between">
        <Mono size="sm" className="muted">
          {spec.group} · step {order} of {workflow.steps.length}
        </Mono>
        <Button size="sm" variant="ghost" onClick={onClose}>
          Back to builder
        </Button>
      </div>
      <div className="adm-stack-4">
        <Display size={24} as="h2">
          {step.title}
        </Display>
        <Text size="sm" tone="sec">
          {describeStep(step)}
        </Text>
      </div>
      {own.length > 0 && (
        <Card className="wf-issues" role="status">
          {own.map((i) => (
            <Text size="sm" key={`${i.code}:${i.field ?? i.outcome ?? ''}`}>
              {i.message}
            </Text>
          ))}
        </Card>
      )}
      <fieldset disabled={readOnly} className="wf-fieldset">
        <Input
          key={`${step.id}:title:${step.title}`}
          label="Name on the canvas"
          defaultValue={step.title}
          onBlur={(e) => e.target.value.trim() && e.target.value.trim() !== step.title && apply([{ op: 'setStep', stepId: step.id, title: e.target.value }])}
        />
        {spec.acts && (
          <FieldGroup label="Who acts">
            <SegmentedToggle
              label="Who acts"
              size="sm"
              value={step.acts ?? 'runs'}
              options={ACTS.map((a) => ({ value: a, label: ACTS_LABEL[a] }))}
              onChange={(acts) => apply([{ op: 'setStep', stepId: step.id, acts }])}
            />
          </FieldGroup>
        )}
        {step.type === 'unlock_door' && (
          <FieldGroup label="Limits · enforced by code">
            <Card className="wf-kv">
              <Text size="sm" tone="sec">
                Remote unlocks per stay
              </Text>
              <span className="mono">{workflow.limits.unlocksPerStay}</span>
            </Card>
          </FieldGroup>
        )}
        {Object.entries(fields).map(([name, field]) => (
          <FieldEditor key={name} workflow={workflow} step={step} name={name} spec={field} onSet={(v) => set(name, v)} />
        ))}
        {outcomesOf(step).length > 0 && (
          <FieldGroup label="Outcomes">
            <Card className="wf-outcome-list">
              {outcomesOf(step).map((outcome) => {
                const followsFailed = outcome === 'timed_out' && outcomesOf(step).includes('failed')
                return (
                  <Select
                    key={outcome}
                    size="sm"
                    label={`${outcomeLabel(step.type, outcome)} →`}
                    value={step.next[outcome] ?? ''}
                    options={[
                      { value: '', label: followsFailed ? 'as failed' : 'not decided yet' },
                      ...others.map((s) => ({ value: s.id, label: s.title })),
                      ...STEP_TYPE_NAMES.map((t) => ({ value: `${NEW}${t}`, label: `+ new step: ${STEP_TYPES[t].label}` })),
                    ]}
                    onChange={(e) => {
                      const v = e.target.value
                      if (v.startsWith(NEW)) apply([{ op: 'addStep', type: v.slice(NEW.length) as Step['type'], after: { stepId: step.id, outcome } }])
                      else apply([{ op: 'connect', from: step.id, outcome, to: v || null }])
                    }}
                  />
                )
              })}
            </Card>
          </FieldGroup>
        )}
        {spec.needsModel && (
          <FieldGroup label="Agent level for this step">
            <SegmentedToggle
              label="Agent level for this step"
              size="sm"
              value={step.level ?? 'workflow'}
              options={[
                { value: 'workflow', label: `Workflow’s (${LEVELS[workflow.level].label})` },
                ...AGENT_LEVELS.map((l) => ({ value: l, label: LEVELS[l].label })),
              ]}
              onChange={(level) => apply([{ op: 'setStep', stepId: step.id, level: level === 'workflow' ? null : level }])}
            />
          </FieldGroup>
        )}
        <div className="adm-row-8 adm-wrap">
          {workflow.start !== step.id && (
            <Button size="sm" onClick={() => apply([{ op: 'setStart', stepId: step.id }])}>
              Make it the first step
            </Button>
          )}
          <Button size="sm" variant="danger" onClick={() => apply([{ op: 'removeStep', stepId: step.id }])}>
            Remove step
          </Button>
        </div>
      </fieldset>
    </aside>
  )
}

/** One field of a step, as its kind in the catalog says. Text saves when it loses focus. */
function FieldEditor({ workflow, step, name, spec, onSet }: { workflow: Workflow; step: Step; name: string; spec: FieldSpec; onSet: (value: FieldValue | null) => void }) {
  const value = (step.fields as Record<string, FieldValue | undefined>)[name]
  const label = `${spec.label}${spec.required ? '' : ' (optional)'}`
  const key = `${step.id}:${name}:${JSON.stringify(value ?? null)}`
  switch (spec.kind) {
    case 'text':
      return (
        <TextArea
          key={key}
          label={label}
          rows={2}
          defaultValue={typeof value === 'string' ? value : ''}
          onBlur={(e) => e.target.value !== (value ?? '') && onSet(e.target.value.trim() ? e.target.value : null)}
        />
      )
    case 'number':
      return (
        <Input
          key={key}
          label={`${label}${spec.unit ? `, ${spec.unit}` : ''}`}
          type="number"
          min={spec.min}
          max={spec.max}
          defaultValue={typeof value === 'number' ? value : ''}
          onBlur={(e) => {
            const raw = e.target.value.trim()
            const next = raw === '' ? null : Number(raw)
            if (next !== (value ?? null)) onSet(next)
          }}
        />
      )
    case 'choice':
      return (
        <Select
          label={label}
          value={typeof value === 'string' ? value : ''}
          options={[{ value: '', label: '–' }, ...Object.entries(spec.options).map(([v, l]) => ({ value: v, label: l }))]}
          onChange={(e) => onSet(e.target.value || null)}
        />
      )
    case 'step':
      return (
        <Select
          label={label}
          value={typeof value === 'string' ? value : ''}
          options={[{ value: '', label: '–' }, ...workflow.steps.filter((s) => s.type === spec.stepType && s.id !== step.id).map((s) => ({ value: s.id, label: s.title }))]}
          onChange={(e) => onSet(e.target.value || null)}
        />
      )
    case 'tools': {
      const chosen = Array.isArray(value) ? value : []
      return (
        <FieldGroup label={label} className="wf-tools">
          {AGENT_TOOLS.map((tool) => (
            <Checkbox
              key={tool}
              label={tool}
              checked={chosen.includes(tool)}
              onChange={(e) => {
                const next = e.target.checked ? [...chosen, tool] : chosen.filter((t) => t !== tool)
                onSet(next.length ? next : null)
              }}
            />
          ))}
        </FieldGroup>
      )
    }
  }
}

/** When the workflow applies, its agent level and limits, and what keeps it from being published. */
export function SettingsPanel({
  workflow,
  name,
  issues,
  apply,
  rename,
  readOnly,
  onSelect,
}: {
  workflow: Workflow
  name: string
  issues: Issue[]
  apply: Apply
  rename: (name: string) => void
  readOnly: boolean
  onSelect: (stepId: string) => void
}) {
  const { trigger, limits } = workflow
  const number = (label: string, value: number, min: number, max: number, edit: (n: number) => Edit) => (
    <Input
      key={`${label}:${value}`}
      label={label}
      type="number"
      size="sm"
      min={min}
      max={max}
      defaultValue={value}
      onBlur={(e) => {
        const n = Number(e.target.value)
        if (e.target.value.trim() !== '' && n !== value) apply([edit(n)])
      }}
    />
  )
  return (
    <aside aria-label="Workflow settings" className="wf-side">
      <Mono size="sm" className="muted">
        Workflow settings
      </Mono>
      {issues.length > 0 && (
        <Card className="wf-issues" aria-labelledby="wf-to-fix">
          <Text size="sm" id="wf-to-fix" style={{ fontWeight: 500 }}>
            To fix before publishing
          </Text>
          <ul className="adm-plain adm-stack-4">
            {issues.map((i, n) => (
              <li key={n}>
                {i.stepId ? (
                  <Button size="sm" variant="ghost" className="wf-issue-link" onClick={() => onSelect(i.stepId!)}>
                    {i.message}
                  </Button>
                ) : (
                  <Text size="sm">{i.message}</Text>
                )}
              </li>
            ))}
          </ul>
        </Card>
      )}
      <fieldset disabled={readOnly} className="wf-fieldset">
        <Input key={`name:${name}`} label="Name" defaultValue={name} onBlur={(e) => e.target.value.trim() && e.target.value.trim() !== name && rename(e.target.value.trim())} />
        <Select
          label="When it applies"
          value={trigger.event}
          options={TRIGGER_EVENTS.map((e) => ({ value: e, label: TRIGGER_LABEL[e] }))}
          onChange={(e) => apply([{ op: 'setTrigger', trigger: { event: e.target.value as typeof trigger.event } }])}
        />
        <Input
          key={`topic:${trigger.topic}`}
          label="Topic (optional)"
          defaultValue={trigger.topic}
          maxLength={80}
          onBlur={(e) => e.target.value !== trigger.topic && apply([{ op: 'setTrigger', trigger: { topic: e.target.value } }])}
        />
        <TextArea
          key={`condition:${trigger.condition}`}
          label="Condition the agent checks"
          rows={3}
          defaultValue={trigger.condition}
          maxLength={1000}
          onBlur={(e) => e.target.value !== trigger.condition && apply([{ op: 'setTrigger', trigger: { condition: e.target.value } }])}
        />
        {number('Time per decision, s', workflow.timeBudgetSeconds, 1, 600, (n) => ({ op: 'setLevel', timeBudgetSeconds: n }))}
        <FieldGroup label="Limits · enforced by code">
          <div className="wf-limits">
            {number('Remote unlocks per stay', limits.unlocksPerStay, 0, 10, (n) => ({ op: 'setLimits', limits: { unlocksPerStay: n } }))}
            {number('Most compensation, EUR', limits.maxCompensationEur, 0, 1000, (n) => ({ op: 'setLimits', limits: { maxCompensationEur: n } }))}
            {number('Hand to a person after, min', limits.handToPersonAfterMinutes, 1, 1440, (n) => ({ op: 'setLimits', limits: { handToPersonAfterMinutes: n } }))}
          </div>
        </FieldGroup>
      </fieldset>
    </aside>
  )
}

/** For a workflow without steps: pick the first one. */
export function FirstStep({ apply }: { apply: Apply }) {
  return (
    <Select
      label="Add the first step"
      value=""
      options={[{ value: '', label: 'Choose a kind of step…' }, ...STEP_TYPE_NAMES.map((t) => ({ value: t, label: STEP_TYPES[t].label }))]}
      onChange={(e) => e.target.value && apply([{ op: 'addStep', type: e.target.value as Step['type'] }])}
    />
  )
}
