// The scripted builder: no model, a few phrases it understands. It keeps the
// builder chat working in a demo without GEMINI_API_KEY and in tests. It
// answers the same JSON a model does, so the builder checks it the same way.
import { AGENT_LEVELS, STEP_TYPES, type Edit } from '../../../domain/workflows/index.ts'
import type { BuilderModel, BuilderPrompt } from '../index.ts'

type Answer = { kind: 'edits' | 'question' | 'explanation'; text: string; edits?: Edit[] }

/** S02's lockout path: remote unlock, then the key box, then an urgent job, the night phone and a person. */
function lockoutEdits(): Edit[] {
  return [
    { op: 'setTrigger', trigger: { event: 'guest.said', topic: 'access', condition: 'The guest cannot get into the building or the apartment.' } },
    { op: 'addStep', type: 'unlock_door', id: 'unlock', title: 'Unlock the door', fields: { door: 'apartment_door' } },
    { op: 'addStep', type: 'resolve_case', id: 'guest_inside', title: 'Resolve the case', fields: { guestLine: 'Glad you are in. Enjoy your stay!' } },
    { op: 'addStep', type: 'give_key_box_code', id: 'key_box', title: 'Give the key box code' },
    {
      op: 'addStep',
      type: 'open_job',
      id: 'urgent_job',
      title: 'Urgent job for Property Management',
      fields: { kind: 'check', team: 'property_management', urgency: 'urgent', scope: 'unit', title: 'Guest cannot get in: check the lock' },
    },
    { op: 'addStep', type: 'notify_on_call', id: 'night_phone', title: 'Wake the night phone', fields: { who: 'night_phone', message: 'A guest cannot get in. Remote unlock and key box failed; an urgent job is open.' } },
    { op: 'addStep', type: 'hand_to_person', id: 'to_person', title: 'Hand to a person', fields: { reason: 'rule', note: 'Remote unlock and the key box failed. Urgent job open for Property Management.' } },
    { op: 'connect', from: 'unlock', outcome: 'worked', to: 'guest_inside' },
    { op: 'connect', from: 'unlock', outcome: 'failed', to: 'key_box' },
    { op: 'connect', from: 'key_box', outcome: 'worked', to: 'guest_inside' },
    { op: 'connect', from: 'key_box', outcome: 'failed', to: 'urgent_job' },
    { op: 'connect', from: 'urgent_job', outcome: 'worked', to: 'night_phone' },
    { op: 'connect', from: 'night_phone', outcome: 'worked', to: 'to_person' },
    { op: 'connect', from: 'night_phone', outcome: 'failed', to: 'to_person' },
  ]
}

function respond({ workflow, message, summary }: BuilderPrompt): Answer {
  const said = message.toLowerCase()
  if (/\b(explain|what does|how does|walk me through)\b/.test(said)) {
    return { kind: 'explanation', text: workflow.steps.length ? summary : 'This workflow has no steps yet. Tell me what should happen.' }
  }
  if (/at night|ask (a person|first|before)/.test(said)) {
    const acting = workflow.steps.filter((s) => STEP_TYPES[s.type].acts)
    if (acting.length === 0) return { kind: 'question', text: 'No step here acts on its own yet. Which step should ask a person first?' }
    const acts = /at night/.test(said) ? 'asks_at_night' : 'asks'
    return {
      kind: 'edits',
      text: acts === 'asks_at_night' ? 'At night these steps now ask the night phone first; by day they run on their own.' : 'These steps now ask a person first.',
      edits: acting.map((s) => ({ op: 'setStep', stepId: s.id, acts })),
    }
  }
  if (/locked out|lockout|can.?t get in|cannot get in|key box|unlock/.test(said)) {
    if (workflow.steps.length > 0) {
      return { kind: 'question', text: 'This workflow already has steps. Which step should change, or should I start over in a new workflow?' }
    }
    return {
      kind: 'edits',
      text: 'Built it in 6 steps: a remote unlock first, then the key box code, then an urgent job for Property Management, the night phone and a person.',
      edits: lockoutEdits(),
    }
  }
  const level = AGENT_LEVELS.find((l) => said.includes(l))
  if (level) return { kind: 'edits', text: `The agent now works at level ${level} in this workflow.`, edits: [{ op: 'setLevel', level }] }
  return {
    kind: 'question',
    text: 'What should the agent do first, and what if that fails? For example: "When a guest is locked out, try a remote unlock, then the key box, then call maintenance."',
  }
}

export const scriptedBuilderModel: BuilderModel = {
  name: 'scripted',
  propose: async (prompt) => respond(prompt),
}
