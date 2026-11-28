// The api client: screens send events here, and only here, to change a case
// or a job. Reading is the live module's job.
import { supabase } from '../session'
import { createApi } from './client.ts'

export { ApiError } from './client.ts'
export type { ApiErrorReason, EventToSend, Send, SendOptions } from './client.ts'
export type { CaseOutcome } from '../../domain/events'

/**
 * Sends one event to casework (POST /api/events) as the signed-in person and
 * answers with the outcome. The server adds the time and the sender. Throws
 * ApiError. Retries network and server errors itself with the same event id;
 * pass `{ id }` to send the very same event again later.
 */
export const send = createApi({
  fetch: (url, init) => fetch(url, init),
  accessToken: async () => (await supabase.auth.getSession()).data.session?.access_token ?? null,
  newId: () => crypto.randomUUID(),
  wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
})
