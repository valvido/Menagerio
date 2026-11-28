import type { HTMLAttributes, Ref } from 'react'
import { Link } from 'react-router'
import { cx } from './internal/cx'

type SurfaceTag = 'div' | 'article' | 'section' | 'aside' | 'header' | 'footer' | 'li'

export type SurfaceProps = HTMLAttributes<HTMLElement> & {
  /** The element to render. Default `div`. Ignored when `to` is given. */
  as?: SurfaceTag
  /** Makes the whole surface a link inside the app. */
  to?: string
  ref?: Ref<HTMLElement>
}

function Surface({ base, as: Tag = 'div', to, className, ref, ...rest }: SurfaceProps & { base: string }) {
  if (to !== undefined) {
    return <Link to={to} className={cx(base, 'ui-surface-link', className)} ref={ref as Ref<HTMLAnchorElement>} {...rest} />
  }
  return <Tag className={cx(base, className)} ref={ref as Ref<never>} {...rest} />
}

/** Grey surface, 20px corners, flat. The default container. */
export function Card(props: SurfaceProps) {
  return <Surface base="card" {...props} />
}

/** Page-colour surface with a thin outline, for tables and lists. */
export function Panel(props: SurfaceProps) {
  return <Surface base="panel" {...props} />
}

/** Something needs attention: page colour with a soft lime glow. */
export function Attn(props: SurfaceProps) {
  return <Surface base="attn" {...props} />
}

/** Near-black surface, e.g. the "Solved by agent" figure. */
export function Inverse(props: SurfaceProps) {
  return <Surface base="inverse" {...props} />
}

export type GlassProps = SurfaceProps & {
  /** `dark` over a bright photo, `hl` a lime tint. */
  tone?: 'default' | 'dark' | 'hl'
}

const GLASS = { default: 'glass', dark: 'glass-dark', hl: 'glass-hl' } as const

/** Frosted glass, only over a photo or the blurred photo backdrop (as on login). */
export function Glass({ tone = 'default', ...props }: GlassProps) {
  return <Surface base={GLASS[tone]} {...props} />
}
