import type { ReactNode } from 'react'
import { Avatar, Kbd, NavItem } from '../misc'
import { Text } from '../type'
import { ThemeToggle } from '../ThemeProvider'
import { SkipLink } from './SkipLink'
import { navIcon, type LayoutUser, type NavEntry } from './nav'

export interface AdminNavSection {
  title: string
  items: readonly NavEntry[]
}

export interface AdminLayoutProps {
  /** The main navigation (Overview, Needs you, Cases...). */
  nav: readonly NavEntry[]
  /** Further groups below it, e.g. Teams. */
  sections?: readonly AdminNavSection[]
  /** Under the logo, above the navigation, e.g. the agent overview card (Nav-Admin). */
  sidebarTop?: ReactNode
  /** Above the user at the bottom of the sidebar. */
  sidebarFooter?: ReactNode
  user?: LayoutUser
  /** Small controls next to the theme switch, e.g. the Demo button. */
  tools?: ReactNode
  children: ReactNode
}

/** The admin dashboard on desktop: sidebar on the left (as Nav-Admin), page on the right. */
export function AdminLayout({ nav, sections = [], sidebarTop, sidebarFooter, user, tools, children }: AdminLayoutProps) {
  return (
    <div className="ui-admin">
      <SkipLink />
      <aside className="ui-admin-sidebar">
        <div className="ui-admin-brand">
          <span className="disp ui-wordmark">Arbio</span>
          <Kbd>⌘K</Kbd>
        </div>
        {sidebarTop}
        <nav aria-label="Main" className="ui-nav-list">
          {nav.map((e) => (
            <NavItem key={e.to} to={e.to} end={e.end} except={e.except} icon={navIcon(e)} count={e.count} countTone={e.countTone}>
              {e.label}
            </NavItem>
          ))}
        </nav>
        {sections.map((s) => (
          <nav key={s.title} aria-label={s.title} className="ui-nav-list">
            <span className="mono-sm muted ui-nav-title">{s.title}</span>
            {s.items.map((e) => (
              <NavItem key={e.to} to={e.to} end={e.end} except={e.except} icon={navIcon(e)} count={e.count} countTone={e.countTone}>
                {e.label}
              </NavItem>
            ))}
          </nav>
        ))}
        <div className="ui-admin-foot">
          {sidebarFooter}
          <div className="ui-user">
            {user && (
              <>
                <Avatar name={user.name} />
                <span className="ui-user-text">
                  <Text size="sm" style={{ fontWeight: 500 }}>
                    {user.name}
                  </Text>
                  {user.detail && (
                    <Text size="xs" tone="muted">
                      {user.detail}
                    </Text>
                  )}
                </span>
              </>
            )}
            {tools}
            <ThemeToggle />
          </div>
        </div>
      </aside>
      <main id="main" tabIndex={-1} className="ui-admin-main">
        {children}
      </main>
    </div>
  )
}
