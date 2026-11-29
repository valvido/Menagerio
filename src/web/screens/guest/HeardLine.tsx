import { heardTail } from './voice-call'

/**
 * What the guest is saying, small and muted under the orb, so they can see
 * their voice is being picked up. Only the latest words, on at most two lines;
 * its space is kept while `reserve` is set, so the orb does not jump when the
 * first words arrive. Hidden from screen readers: the guest knows what they said.
 */
export function HeardLine({ heard, reserve }: { heard: string; reserve: boolean }) {
  if (!heard && !reserve) return null
  return (
    <p
      aria-hidden="true"
      data-testid="heard"
      style={{
        margin: 0,
        maxWidth: 280,
        minHeight: 36,
        fontSize: 13,
        lineHeight: '18px',
        textAlign: 'center',
        color: 'var(--text-muted)',
        overflow: 'hidden',
        display: '-webkit-box',
        WebkitLineClamp: 2,
        WebkitBoxOrient: 'vertical',
        overflowWrap: 'anywhere',
      }}
    >
      {heardTail(heard)}
    </p>
  )
}
