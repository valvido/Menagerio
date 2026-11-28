import type { ComponentProps, ReactNode } from 'react'
import { Link, type LinkProps } from 'react-router'
import { cx } from './internal/cx'

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'brand' | 'white' | 'danger'
export type ButtonSize = 'sm' | 'md' | 'lg'

interface ButtonLook {
  /** `primary` is the one main action; `brand` (lime) the one attention action. Default `secondary`. */
  variant?: ButtonVariant
  size?: ButtonSize
  /** Full width. */
  block?: boolean
  /** An icon before the text, or the whole button when there is no text. */
  icon?: ReactNode
}

/** With text, or icon only with a `label` that screen readers announce. */
type Content = { children: ReactNode; label?: string } | { children?: undefined; icon: ReactNode; label: string }

export type ButtonProps = ButtonLook & Content & Omit<ComponentProps<'button'>, 'children'>
export type ButtonLinkProps = ButtonLook & Content & Omit<LinkProps, 'children'>

function buttonClass({ variant = 'secondary', size = 'md', block }: ButtonLook, iconOnly: boolean, extra?: string) {
  return cx(
    'btn',
    `btn-${variant}`,
    size === 'sm' && 'btn-sm',
    size === 'lg' && 'btn-lg',
    block && 'btn-block',
    iconOnly && 'btn-icon',
    extra,
  )
}

/** A button. Defaults to `type="button"` so it never submits a form by accident. */
export function Button({ variant, size, block, icon, label, children, className, type = 'button', ...rest }: ButtonProps) {
  const iconOnly = children === undefined
  return (
    <button
      type={type}
      className={buttonClass({ variant, size, block }, iconOnly, className)}
      aria-label={label}
      {...rest}
    >
      {icon}
      {children}
    </button>
  )
}

/** A link that looks like a button, for navigation inside the app. */
export function ButtonLink({ variant, size, block, icon, label, children, className, ...rest }: ButtonLinkProps) {
  const iconOnly = children === undefined
  return (
    <Link className={buttonClass({ variant, size, block }, iconOnly, className)} aria-label={label} {...rest}>
      {icon}
      {children}
    </Link>
  )
}

/** Looks like a button but is not one: the call to action inside a card that is itself a link. */
export function ButtonLabel({ variant, size, children, className }: Omit<ButtonLook, 'icon' | 'block'> & { children: ReactNode; className?: string }) {
  return <span className={buttonClass({ variant, size }, false, className)}>{children}</span>
}
