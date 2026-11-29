// The api client: screens send events here, and only here, to change a case
// or a job. Reading is the live module's job.
import { supabase } from '../session'
import { createApi, createPhotoUploader, createStayReader } from './client.ts'

export { ApiError } from './client.ts'
export { useServerNow } from './useServerNow.ts'
export type { ApiErrorReason, EventToSend, Send, SendOptions } from './client.ts'
export type { CaseOutcome } from '../../domain/events'
export type { GuestStay } from '../../domain/stay.ts'

/**
 * Sends one event to casework (POST /api/events) as the signed-in person and
 * answers with the outcome. The server adds the time and the sender. Throws
 * ApiError. Retries network and server errors itself with the same event id;
 * pass `{ id }` to send the very same event again later.
 */
const accessToken = async () => (await supabase.auth.getSession()).data.session?.access_token ?? null

export const send = createApi({
  fetch: (url, init) => fetch(url, init),
  accessToken,
  newId: () => crypto.randomUUID(),
  wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
})

/** The signed-in guest's stay (GET /api/stay). Throws ApiError: signed_out, or unavailable. */
export const getStay = createStayReader({ fetch: (url, init) => fetch(url, init), accessToken })

/** Stores one photo the guest attached (POST /api/photos) and answers its path. Throws ApiError. */
export const uploadPhoto = createPhotoUploader({ fetch: (url, init) => fetch(url, init), accessToken })
