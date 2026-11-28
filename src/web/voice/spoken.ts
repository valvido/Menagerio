// How much of a reply is spoken. Pure.

/** Longer replies are cut at a sentence end: they are on screen in full, and each spoken character costs. */
export const MAX_SPOKEN_CHARS = 1200

/** At most MAX_SPOKEN_CHARS, cut after the last full sentence that fits. */
export function spokenPart(text: string): string {
  if (text.length <= MAX_SPOKEN_CHARS) return text
  const head = text.slice(0, MAX_SPOKEN_CHARS)
  const end = Math.max(head.lastIndexOf('. '), head.lastIndexOf('! '), head.lastIndexOf('? '))
  return end > 0 ? head.slice(0, end + 1) : head
}
