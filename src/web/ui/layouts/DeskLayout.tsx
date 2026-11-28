import type { ReactNode } from 'react'
import { Avatar, NavItem } from '../misc'
import { Tag } from '../tags'
import { Text } from '../type'
import { ThemeToggle } from '../ThemeProvider'
import { SkipLink } from './SkipLink'
import { navIcon, type LayoutUser, type NavEntry } from './nav'

export interface DeskLayoutProps {
  /** Sections in the top bar (Decisions, Jobs, Owners...). */
  nav: readonly NavEntry[]
  /** The team this desk belongs to, e.g. "Property Management · Berlin". */
  team?: string
  user?: LayoutUser
  /** Small controls next to the theme switch, e.g. the Demo button. */
  tools?: ReactNode
  children: ReactNode
}

/** The management app on desktop (as PM-Desk): a top bar with sections, the page below. */
export function DeskLayout({ nav, team, user, tools, children }: DeskLayoutProps) {
  return (
    <div className="ui-desk">
      <SkipLink />
      <header className="ui-desk-bar">
        <span className="disp ui-wordmark">Arbio</span>
        {team && <Tag>{team}</Tag>}
        <nav aria-label="Sections" className="ui-desk-nav">
          {nav.map((e) => (
            <NavItem key={e.to} to={e.to} end={e.end} icon={navIcon(e, 16)} count={e.count} countTone={e.countTone} style={{ height: 36 }}>
              {e.label}
            </NavItem>
          ))}
        </nav>
        <span className="ui-desk-user">
          {user && (
            <>
              <span className="ui-user-text" style={{ alignItems: 'flex-end' }}>
                <Text size="sm" style={{ fontWeight: 500 }}>
                  {user.name}
                </Text>
                {user.detail && (
                  <Text size="xs" tone="muted">
                    {user.detail}
                  </Text>
                )}
              </span>
              <Avatar name={user.name} />
            </>
          )}
          {tools}
          <ThemeToggle />
        </span>
      </header>
      <main id="main" tabIndex={-1} className="ui-desk-main">
        {children}
      </main>
    </div>
  )
}
