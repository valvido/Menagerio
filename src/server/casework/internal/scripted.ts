import { AGENT } from './context.ts'
import type { Answer } from './conversation.ts'
import { insertMessage } from './store.ts'

/**
 * The agent's first, scripted voice: it acknowledges the guest while it holds
 * the conversation, and stays quiet once a colleague took over or the case
 * waits for a person. The model replaces it.
 */
export const acknowledge: Answer = async ({ tx, event, out, stamp }, kase, isNewCase) => {
  if (kase.taken_over_by_id || kase.status === 'needs_you') return
  const text = isNewCase
    ? 'Thank you, we got your message and are looking into it. We will get back to you here.'
    : 'Thank you, we added this to your request.'
  await insertMessage(
    tx,
    { reservationId: kase.reservation_resource_id, caseId: kase.id, author: AGENT, channel: event.channel, visibility: 'guest', body: text },
    stamp(),
  )
  out.replies.push({ reservationId: kase.reservation_resource_id, caseId: kase.id, text })
}
