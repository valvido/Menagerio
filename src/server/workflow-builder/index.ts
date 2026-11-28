// The builder chat beside the workflow canvas. An admin says what they want
// ("when a guest is locked out, try a remote unlock, then the key box, then
// call maintenance"); the builder answers with edits to the draft, a question
// back, or an explanation. Edits are the same ones the canvas makes
// (src/domain/workflows): checked with parseEdits and applyEdit here, so the
// canvas only ever shows a proposal it can apply. Nothing is saved: the admin
// accepts the proposal, and the canvas saves it like any other edit.
import { z } from 'zod'
import { applyEdit, diff, parseEdits, summary, type Change, type Edit, type Workflow } from '../../domain/workflows/index.ts'
import { geminiBuilderModel } from './internal/gemini.ts'
import { scriptedBuilderModel } from './internal/scripted.ts'

export { scriptedBuilderModel } from './internal/scripted.ts'

/** One message of the builder chat. */
export type BuilderTurn = { from: 'admin' | 'builder'; text: string }

export type BuilderAnswer =
  /** Edits that apply to the workflow, with the result and what changed, for the canvas to highlight. */
  | { kind: 'edits'; text: string; edits: Edit[]; workflow: Workflow; changes: Change[] }
  | { kind: 'question'; text: string }
  /** An explanation, or why the builder could not make the change. */
  | { kind: 'explanation'; text: string }

/** What the model sees for one answer. */
export type BuilderPrompt = {
  workflow: Workflow
  /** The workflow in plain words (summary). */
  summary: string
  message: string
  /** Earlier messages, oldest first. */
  history: BuilderTurn[]
  /** Why the model's last answer to this message was refused, for a second try. */
  problem?: string
}

/**
 * The model seam: Gemini, or the scripted builder in tests and without a key.
 * Answers `{ kind, text, edits? }` as plain JSON; the builder checks it.
 */
export type BuilderModel = { name: string; propose(prompt: BuilderPrompt): Promise<unknown> }

export type WorkflowBuilder = {
  name: string
  /**
   * One answer to the admin's message about `workflow` (the draft as the
   * canvas shows it). A model answer that does not parse or whose edits
   * applyEdit refuses is sent back once with the reason; after that the
   * builder says it could not make the change. Never throws.
   */
  answer(input: { workflow: Workflow; message: string; history: BuilderTurn[] }): Promise<BuilderAnswer>
}

const answerSchema = z.object({
  kind: z.enum(['edits', 'question', 'explanation']),
  text: z.string().trim().min(1).max(2000),
  edits: z.unknown().optional(),
})

/** Model answers tried per message: the first, and one more with the reason it was refused. */
const TRIES = 2

export function createWorkflowBuilder(deps: { model: BuilderModel }): WorkflowBuilder {
  const { model } = deps
  return {
    name: model.name,
    async answer({ workflow, message, history }) {
      let problem: string | undefined
      for (let attempt = 0; attempt < TRIES; attempt++) {
        let raw: unknown
        try {
          raw = await model.propose({ workflow, summary: summary(workflow), message, history, problem })
        } catch (error) {
          console.error(`workflow builder: ${(error as Error).message}`)
          return { kind: 'explanation', text: 'The builder cannot be reached right now. Change the canvas directly, or try again in a moment.' }
        }
        const parsed = answerSchema.safeParse(raw)
        if (!parsed.success) {
          problem = `your answer must be JSON { kind, text, edits? }: ${parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}`
          continue
        }
        const { kind, text } = parsed.data
        if (kind !== 'edits') return { kind, text }
        const edits = parseEdits(parsed.data.edits)
        if (!edits.ok) {
          problem = `the edits do not parse: ${edits.issues.slice(0, 5).join('; ')}`
          continue
        }
        const result = applyEdit(workflow, edits.edits)
        if (!result.ok) {
          problem = `applying the edits was refused: ${result.reason}`
          continue
        }
        const changes = diff(workflow, result.workflow)
        if (changes.length === 0) return { kind: 'explanation', text }
        return { kind: 'edits', text, edits: edits.edits, workflow: result.workflow, changes }
      }
      return { kind: 'explanation', text: `I could not make that change (${problem}). Could you say it another way, or change the canvas directly?` }
    },
  }
}

/** Gemini when GEMINI_API_KEY is set (GEMINI_MODEL picks the model), the scripted builder otherwise. */
export function builderModelFromEnv(env: NodeJS.ProcessEnv = process.env): BuilderModel {
  return env.GEMINI_API_KEY
    ? geminiBuilderModel({ apiKey: env.GEMINI_API_KEY, model: env.GEMINI_MODEL || 'gemini-3.8-flash', fallback: scriptedBuilderModel })
    : scriptedBuilderModel
}
