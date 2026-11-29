// Workflows: what Arbio's team writes so the agent knows what to do in a case.
// A workflow is a trigger, steps connected by outcomes, an agent level and
// limits; it is edited only through `applyEdit`, checked with `validate`, and
// a run moves through it with `next`. Pure, shared by the web (canvas, builder
// diff) and the server (runs, the builder chat). Words follow GLOSSARY.md;
// see "Workflows" in jury-technical-documentation/ai-agent.md.

export {
  ACTS,
  ACTS_LABEL,
  AGENT_LEVELS,
  AGENT_TOOLS,
  EMAIL_TO,
  LEVELS,
  OUTCOMES,
  STEP_TYPES,
  STEP_TYPE_NAMES,
  TRADES,
  TRIGGER_EVENTS,
  TRIGGER_LABEL,
  outcomeLabel,
  type Acts,
  type AgentLevel,
  type AgentTool,
  type EmailTo,
  type FieldSpec,
  type FieldValue,
  type Outcome,
  type StepFields,
  type StepType,
  type Trade,
  type TriggerEvent,
} from './internal/catalog.ts'
export {
  DEFAULT_LIMITS,
  emptyWorkflow,
  fromVersionColumns,
  toVersionColumns,
  type Limits,
  type Parsed,
  type RunStep,
  type Step,
  type Trigger,
  type VersionColumns,
  type Workflow,
  type WorkflowRunStatus,
  type WorkflowSource,
  type WorkflowStatus,
} from './internal/model.ts'
export { firstStep, levelFor, modelStepGivenUpAt, next, outcomesOf, requiredOutcomes, toolsFor, type Next } from './internal/graph.ts'
export { validate, type Issue, type IssueCode } from './internal/validate.ts'
export { applyEdit, parseEdits, type Edit, type EditResult } from './internal/edit.ts'
export { describeStep, describeTrigger, diff, summary, type Change } from './internal/describe.ts'
