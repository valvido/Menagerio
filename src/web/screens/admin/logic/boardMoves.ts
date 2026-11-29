// Dragging a case on the Cases board into another column, without React:
// which drops change the case, through which event, and why the others don't.
// A column is the outcome of what happens to a case, so only the columns a
// colleague can bring about by hand take a drop; the case page's rules apply.
import type { CaseActions } from './caseActions'
import type { Stage } from './tracker'

export type MoveVerdict =
  | { ok: true; event: 'staff.tookOver' | 'staff.handedBack' | 'staff.resolved' }
  | { ok: false; why: string }

/** What dropping a case from `from` into `to` does, for someone allowed `actions` on it. */
export function moveVerdict(from: Stage, to: Stage, actions: CaseActions): MoveVerdict {
  const no = (why: string): MoveVerdict => ({ ok: false, why })
  if (from === to) return no('It is already here.')
  if (from === 'resolved' || from === 'resolved_today') return no('A resolved case stays resolved.')
  switch (to) {
    case 'needs_you':
      return actions.takeOver ? { ok: true, event: 'staff.tookOver' } : no(actions.heldBy === 'me' ? 'You already hold this case.' : 'You cannot take this case over.')
    case 'agent':
      return actions.handBack ? { ok: true, event: 'staff.handedBack' } : no('Only the colleague holding the conversation can hand it back to the agent.')
    case 'resolved_today':
      // A reason is asked first and goes on the timeline (decision D3).
      return actions.resolve ? { ok: true, event: 'staff.resolved' } : no('You cannot resolve this case.')
    case 'team':
      return no('A case moves here by itself once a team takes up one of its tickets.')
    case 'guest':
      return no('A case moves here by itself once all its tickets are done.')
    case 'resolved':
      return no('Resolved earlier is for cases closed before today.')
  }
}
