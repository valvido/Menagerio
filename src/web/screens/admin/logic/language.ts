// The guest's language on the case page (design/screens/Admin-Ticket): which
// language she writes in, and which of her messages to show in English. Uses
// the same guess as Conversations (common words). Pure, no React.
import { guessLanguage } from './conversations'
import type { MessageRow } from './timeline'

/** At most this many of the guest's latest messages are translated, so a long stay costs a bounded number of model calls. */
export const TRANSLATE_AT_MOST = 20

/** The guest's language from what she wrote, as ISO 639-1 ("it"); null when unsure. */
export function guestLanguage(messages: readonly Pick<MessageRow, 'author_kind' | 'body'>[]): string | null {
  const guessed = guessLanguage(messages.filter((m) => m.author_kind === 'guest').map((m) => m.body))
  return guessed ? guessed.toLowerCase() : null
}

/** The guest's messages to show in English: none when she writes English or her language is unknown; her latest ones otherwise, oldest first. */
export function messagesToTranslate<M extends Pick<MessageRow, 'id' | 'author_kind' | 'body' | 'created_at'>>(messages: readonly M[], language: string | null): M[] {
  if (!language || language === 'en') return []
  return messages
    .filter((m) => m.author_kind === 'guest' && m.body.trim() !== '')
    .sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id))
    .slice(-TRANSLATE_AT_MOST)
}

/**
 * The English of each translated message, by message id. A message whose
 * "translation" is its own text (the model could not, or it was English after
 * all) is left out, so it is not marked translated.
 */
export function translatedById(messages: readonly Pick<MessageRow, 'id' | 'body'>[], english: readonly { text: string; from: string }[]): Map<string, string> {
  const out = new Map<string, string>()
  messages.forEach((m, i) => {
    const t = english[i]
    if (t && t.from !== 'en' && t.text.trim() !== m.body.trim()) out.set(m.id, t.text)
  })
  return out
}
