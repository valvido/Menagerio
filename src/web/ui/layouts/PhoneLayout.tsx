import type { ReactNode } from 'react'
import { NavLink } from 'react-router'
import { navIcon, type NavEntry } from './nav'

export interface PhoneLayoutProps {
  /** Top of the screen, e.g. the wordmark and avatar, or a back button and the agent. */
  header?: ReactNode
  /** Pinned to the bottom above the tabs, e.g. the chat input or "Something wrong? Talk to Arbio". */
  footer?: ReactNode
  /** Bottom tab bar (management app: My jobs, Team, Cases). Leave out for the guest app. */
  tabs?: readonly NavEntry[]
  /**
   * main (default): the content scrolls inside the screen. page: the page itself scrolls, the header
   * sticks to the top and the footer to the bottom, so a phone's browser bar can shrink (guest app).
   */
  scroll?: 'main' | 'page'
  children: ReactNode
}

/**
 * One phone screen: header, scrolling content, optional footer and tab bar.
 * Fills a phone; on a wider screen it stays phone width in the middle.
 */
export function PhoneLayout({ header, footer, tabs, scroll = 'main', children }: PhoneLayoutProps) {
  return (
    <div className={scroll === 'page' ? 'ui-phone ui-phone-page' : 'ui-phone'}>
      {header && <header className="ui-phone-header">{header}</header>}
      <main className="ui-phone-main">{children}</main>
      {footer && <div className="ui-phone-footer">{footer}</div>}
      {tabs && tabs.length > 0 && (
        <nav aria-label="Main" className="ui-phone-tabs t-xs" style={{ gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))` }}>
          {tabs.map((t) => (
            <NavLink key={t.to} to={t.to} end={t.end} className={({ isActive }) => (isActive ? 'ui-phone-tab' : 'ui-phone-tab muted')}>
              {navIcon(t, 20)}
              <span>
                {t.label}
                {t.count !== undefined && t.count !== null && <span className="ui-vh">, {t.count}</span>}
              </span>
            </NavLink>
          ))}
        </nav>
      )}
    </div>
  )
}
