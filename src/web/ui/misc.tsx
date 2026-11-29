import type { ComponentProps, ReactNode } from 'react'
import { Link, NavLink, useLocation, type LinkProps } from 'react-router'
import { initialsOf } from './initials'
import { isUnder } from './paths'
import { cx } from './internal/cx'

const AVATAR_PX = { xs: 18, sm: 24, md: 32, lg: 48 } as const
const AVATAR_FONT = { xs: 9, sm: 10, md: 12, lg: 15 } as const

export interface AvatarProps {
  /** Full name; the initials are taken from it. */
  name: string
  size?: keyof typeof AVATAR_PX
  /** Announce the name. Leave off when the name is written next to the avatar. */
  announce?: boolean
  className?: string
}

export function Avatar({ name, size = 'md', announce = false, className }: AvatarProps) {
  return (
    <span
      className={cx('avatar', size === 'lg' && 'avatar-lg', className)}
      style={size === 'md' || size === 'lg' ? undefined : { width: AVATAR_PX[size], height: AVATAR_PX[size], fontSize: AVATAR_FONT[size] }}
      title={name}
      {...(announce ? { role: 'img', 'aria-label': name } : { 'aria-hidden': true })}
    >
      {initialsOf(name)}
    </span>
  )
}

/** A square tile holding an icon. */
export function IconTile({ size = 'md', className, ...rest }: ComponentProps<'span'> & { size?: 'md' | 'lg' }) {
  return <span className={cx('icon-tile', size === 'lg' && 'icon-tile-lg', className)} {...rest} />
}

export type CountTone = 'plain' | 'muted' | 'hl'

/** A small round count, e.g. on a nav item. `hl` (lime) only for Needs you. */
export function Count({ value, tone = 'plain', className }: { value: ReactNode; tone?: CountTone; className?: string }) {
  return <span className={cx('count', tone !== 'plain' && tone, className)}>{value}</span>
}

/** A keyboard shortcut, e.g. ⌘K. */
export function Kbd({ className, ...rest }: ComponentProps<'kbd'>) {
  return <kbd className={cx('kbd', className)} {...rest} />
}

export type RowProps = ComponentProps<'div'> & { to?: undefined }
export type RowLinkProps = LinkProps & { to: LinkProps['to'] }

/** A list row with a divider below and a hover tint. With `to`, the whole row is a link. */
export function Row(props: RowProps | RowLinkProps) {
  if (props.to !== undefined) {
    const { className, ...rest } = props
    return <Link className={cx('row', 'ui-surface-link', className)} {...rest} />
  }
  const { className, ...rest } = props
  return <div className={cx('row', className)} {...rest} />
}

/** A thin line. Vertical inside a flex row. */
export function Divider({ vertical = false, className }: { vertical?: boolean; className?: string }) {
  if (vertical) return <div role="separator" aria-orientation="vertical" className={cx('vdivider', className)} />
  return <hr className={cx('divider', className)} />
}

/** An inline text link inside the app. */
export function TextLink({ className, ...rest }: LinkProps) {
  return <Link className={cx('link', className)} {...rest} />
}

export interface NavItemProps {
  to: string
  children: ReactNode
  icon?: ReactNode
  count?: ReactNode
  countTone?: CountTone
  /** Only mark as current on this exact path, not below it. */
  end?: boolean
  /** Paths below `to` that belong to another entry: not current there. */
  except?: readonly string[]
  /** Other paths this item also stands for (a grouped page's tabs): current there too. */
  also?: readonly string[]
  className?: string
  style?: ComponentProps<'a'>['style']
}

/** A sidebar or top-bar link. Marked current (and announced so) when its route is open. */
export function NavItem({ to, children, icon, count, countTone = 'muted', end, except, also, className, style }: NavItemProps) {
  const { pathname } = useLocation()
  const elsewhere = except?.some((p) => isUnder(pathname, p)) ?? false
  const here = !elsewhere && (also?.some((p) => isUnder(pathname, p)) ?? false)
  return (
    <NavLink
      to={to}
      end={end}
      aria-current={elsewhere ? false : here ? 'page' : undefined}
      className={({ isActive }) => cx('nav-item', ((isActive && !elsewhere) || here) && 'on', className)}
      style={style}
    >
      {icon}
      <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{children}</span>
      {count !== undefined && count !== null && ' '}
      {count !== undefined && count !== null && <Count value={count} tone={countTone} />}
    </NavLink>
  )
}

/** An avatar that is a button, e.g. the account menu in a top bar. `label` says what it opens. */
export function AvatarButton({ name, label, className, style, ...rest }: Omit<ComponentProps<'button'>, 'children'> & { name: string; label: string }) {
  return (
    <button type="button" aria-label={label} className={cx('avatar', className)} style={{ border: 0, cursor: 'pointer', fontSize: 11, ...style }} {...rest}>
      {initialsOf(name) || '·'}
    </button>
  )
}
