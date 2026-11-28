// The Gemini adapter of the builder model: one JSON answer per message. On
// any failure, or when it takes longer than `timeoutMs`, it falls back.
import { GoogleGenAI, ThinkingLevel } from '@google/genai'
import { AGENT_TOOLS, OUTCOMES, STEP_TYPES, TRIGGER_EVENTS, outcomeLabel, type FieldSpec, type StepType } from '../../../domain/workflows/index.ts'
import type { BuilderModel, BuilderPrompt } from '../index.ts'

function fieldLine(name: string, spec: FieldSpec): string {
  const kind =
    spec.kind === 'choice'
      ? `one of ${Object.keys(spec.options).join(' | ')}`
      : spec.kind === 'number'
        ? `whole number ${spec.min}..${spec.max}${spec.unit ? ` (${spec.unit})` : ''}`
        : spec.kind === 'tools'
          ? `list of agent tools`
          : spec.kind === 'step'
            ? `id of a ${spec.stepType} step`
            : 'text'
  return `${name} (${spec.label}${spec.required ? ', required' : ''}): ${kind}`
}

/** The step catalog in words, from src/domain/workflows: types, fields, outcomes. */
const CATALOG = (Object.keys(STEP_TYPES) as StepType[])
  .map((type) => {
    const spec = STEP_TYPES[type]
    const fields = Object.entries(spec.fields as Record<string, FieldSpec>).map(([n, f]) => `    - ${fieldLine(n, f)}`)
    const outcomes = spec.outcomes.length ? spec.outcomes.map((o) => `${o} ("${outcomeLabel(type, o)}")`).join(', ') : 'none: the run ends here'
    return [
      `- ${type}: ${spec.label}. Outcomes: ${outcomes}.${spec.needsModel ? ' The model decides it (may set level).' : ''}${spec.acts ? ' Acts on the world (may set acts).' : ''}`,
      ...fields,
    ].join('\n')
  })
  .join('\n')

const INSTRUCTIONS = `You are the workflow builder of Erio, the agent of Arbio (furnished apartments in Berlin and Vienna).
Guest Communication describes what the agent should do in a kind of case; you change the workflow they are editing.

A workflow: a trigger (event, topic, condition), steps connected by outcomes (${OUTCOMES.join(', ')}), an agent level
(fast, balanced, careful), a time budget per decision (1..600 s) and limits (unlocksPerStay 0..10, maxCompensationEur 0..1000,
handToPersonAfterMinutes 1..1440). Every path must end in resolve_case or hand_to_person. A "ticket" is a job (open_job).
Trigger events: ${TRIGGER_EVENTS.join(', ')}. Agent tools: ${AGENT_TOOLS.join(', ')}.

Step types:
${CATALOG}

Edits (the only way to change the workflow; applied in order, all or nothing):
- { "op": "addStep", "type", "id"?, "title"?, "fields"?, "after"?: { "stepId", "outcome" } }
  ids are lower case letters, digits, _ and -. Into an empty workflow the first step becomes the start.
  With "after", that outcome of that step now leads to the new step, and what it led to before follows the new step's first outcome.
- { "op": "removeStep", "stepId" }
- { "op": "connect", "from", "outcome", "to": stepId | null }   (a step cannot lead to itself)
- { "op": "setStart", "stepId" }
- { "op": "setField", "stepId", "field", "value": value | null }
- { "op": "setStep", "stepId", "title"?, "level"?: level | null, "acts"?: "runs" | "asks_at_night" | "asks" }
- { "op": "setTrigger", "trigger": { "event"?, "topic"?, "condition"? } }
- { "op": "setLevel", "level"?, "timeBudgetSeconds"? }
- { "op": "setLimits", "limits": { "unlocksPerStay"?, "maxCompensationEur"?, "handToPersonAfterMinutes"? } }

Answer with one JSON object and nothing else:
- { "kind": "edits", "text": what you changed, in one or two short sentences, "edits": [ ... ] }
- { "kind": "question", "text": one short question } when you need to know something to build it right
- { "kind": "explanation", "text": ... } when they ask what the workflow does, or nothing should change
Use the step ids that exist in the workflow JSON. Connect every outcome you add. Fill required fields.
Write plain, short English, the words Arbio uses (case, job, Property Management, Guest Communication, night phone).`

function contents(prompt: BuilderPrompt) {
  const history = prompt.history.map((turn) => ({ role: turn.from === 'admin' ? 'user' : 'model', parts: [{ text: turn.text }] }))
  const now = [
    `The workflow now (JSON):\n${JSON.stringify(prompt.workflow)}`,
    `In plain words:\n${prompt.summary}`,
    `Message: ${prompt.message}`,
    prompt.problem ? `Your last answer to this message was refused: ${prompt.problem}. Answer again.` : '',
  ]
  return [...history, { role: 'user', parts: [{ text: now.filter(Boolean).join('\n\n') }] }]
}

export function geminiBuilderModel(options: { apiKey: string; model: string; fallback: BuilderModel; timeoutMs?: number }): BuilderModel {
  const ai = new GoogleGenAI({ apiKey: options.apiKey })
  return {
    name: `gemini:${options.model}`,
    async propose(prompt) {
      try {
        const response = await ai.models.generateContent({
          model: options.model,
          contents: contents(prompt),
          config: {
            abortSignal: AbortSignal.timeout(options.timeoutMs ?? 45_000),
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            systemInstruction: INSTRUCTIONS,
            temperature: 0.2,
            responseMimeType: 'application/json',
          },
        })
        return JSON.parse(response.text ?? '')
      } catch (error) {
        console.error(`gemini builder failed, using the scripted builder: ${(error as Error).message}`)
        return options.fallback.propose(prompt)
      }
    },
  }
}
