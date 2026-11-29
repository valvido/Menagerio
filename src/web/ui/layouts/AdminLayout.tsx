import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, NavLink, useLocation } from 'react-router'
import { Button } from '../Button'
import { Icon } from '../Icon'
import { Avatar, NavItem } from '../misc'
import { isUnder } from '../paths'
import { Text } from '../type'
import { Wordmark } from '../Wordmark'
import { ThemeToggle } from '../ThemeProvider'
import { usePhone } from '../usePhone'
import { SkipLink } from './SkipLink'
import { navIcon, type LayoutUser, type NavEntry } from './nav'

export interface AdminNavSection {
  title: string
  items: readonly NavEntry[]
  /** Left out of the menu on a phone. */
  desktopOnly?: boolean
}

export interface AdminLayoutProps {
  /** The main navigation (Overview, Needs you, Cases...). Entries with `tab` are also the phone's bottom tabs. */
  nav: readonly NavEntry[]
  /** Further groups below it, e.g. Teams. */
  sections?: readonly AdminNavSection[]
  /** Where the wordmark at the top left links (home). */
  homeTo?: string
  /** A label above the main navigation, e.g. Workspace. */
  navTitle?: string
  /** Under the logo, above the navigation, e.g. the agent overview card (Nav-Admin). */
  sidebarTop?: ReactNode
  /** Above the user at the bottom of the sidebar. */
  sidebarFooter?: ReactNode
  user?: LayoutUser
  children: ReactNode
}

/**
 * The admin dashboard. Desktop: sidebar on the left (as Nav-Admin), page on the right.
 * Phone: a top bar with the menu, the page, and the tabs at the bottom; the menu
 * opens the sidebar as a sheet, without the pages made for a big screen.
 */
export function AdminLayout(props: AdminLayoutProps) {
  const phone = usePhone()
  return phone ? <PhoneAdmin {...props} /> : <DesktopAdmin {...props} />
}

function DesktopAdmin({ children, ...rest }: AdminLayoutProps) {
  return (
    <div className="ui-admin">
      <SkipLink />
      <aside className="ui-admin-sidebar">
        <div className="ui-admin-brand">
          {rest.homeTo ? (
            <Link to={rest.homeTo} className="ui-wordmark ui-wordmark-link" aria-label="Arbio, home">
              <Wordmark />
            </Link>
          ) : (
            <span className="ui-wordmark">
              <Wordmark />
            </span>
          )}
        </div>
        <SidebarBody {...rest} phone={false} />
      </aside>
      <main id="main" tabIndex={-1} className="ui-admin-main">
        {children}
      </main>
    </div>
  )
}

function PhoneAdmin({ children, ...rest }: AdminLayoutProps) {
  const { nav } = rest
  // The menu is open only on the page it was opened on, so following a link closes it.
  const { pathname } = useLocation()
  const [menuAt, setMenuAt] = useState<string | null>(null)
  const menuOpen = menuAt === pathname
  const tabs = nav.filter((e) => e.tab)
  // The menu tab carries a dot when something outside the tabs needs you (e.g. the night phone rings).
  const elsewhereHl = nav.some((e) => !e.tab && !e.desktopOnly && e.countTone === 'hl' && e.count !== undefined && e.count !== 0)

  return (
    <div className="ui-admin-phone">
      <SkipLink />
      <header className="ui-admin-phonebar">
        <span className="ui-wordmark">
          <Wordmark />
        </span>
        {rest.user && <Avatar name={rest.user.name} size="sm" />}
      </header>
      <main id="main" tabIndex={-1} className="ui-admin-main">
        {children}
      </main>
      <nav aria-label="Main" className="ui-admin-tabs t-xs" style={{ gridTemplateColumns: `repeat(${tabs.length + 1}, minmax(0, 1fr))` }}>
        {tabs.map((t) => (
          <PhoneTab key={t.to} entry={t} />
        ))}
        <button type="button" className="ui-admin-tab muted" aria-haspopup="dialog" aria-expanded={menuOpen} onClick={() => setMenuAt(pathname)}>
          <span className="ui-admin-tab-icon">
            <Icon name="jobs" size={20} />
            {elsewhereHl && <span className="ui-admin-tab-dot" aria-hidden="true" />}
          </span>
          <span>
            Menu
            {elsewhereHl && <span className="ui-vh">, something needs you</span>}
          </span>
        </button>
      </nav>
      <MenuSheet open={menuOpen} onClose={() => setMenuAt(null)}>
        <SidebarBody {...rest} phone />
      </MenuSheet>
    </div>
  )
}

function PhoneTab({ entry }: { entry: NavEntry }) {
  const { pathname } = useLocation()
  const elsewhere = entry.except?.some((p) => isUnder(pathname, p)) ?? false
  const here = !elsewhere && (entry.also?.some((p) => isUnder(pathname, p)) ?? false)
  const count = entry.count
  const shows = count !== undefined && count !== null && count !== 0
  return (
    <NavLink
      to={entry.to}
      end={entry.end}
      aria-current={elsewhere ? false : here ? 'page' : undefined}
      className={({ isActive }) => ((isActive && !elsewhere) || here ? 'ui-admin-tab' : 'ui-admin-tab muted')}
    >
      <span className="ui-admin-tab-icon">
        {navIcon(entry, 20)}
        {shows && (
          <span className={entry.countTone === 'hl' ? 'ui-admin-tab-badge hl' : 'ui-admin-tab-badge'} aria-hidden="true">
            {typeof count === 'number' ? count : ''}
          </span>
        )}
      </span>
      <span>
        {entry.tab}
        {shows && <span className="ui-vh">, {count}</span>}
      </span>
    </NavLink>
  )
}

/** The menu on a phone: a modal sheet (focus stays inside, Escape and the backdrop close it). */
function MenuSheet({ open, onClose, children }: { open: boolean; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    if (open && !dialog.open) dialog.showModal?.()
    if (!open && dialog.open) dialog.close?.()
  }, [open])
  return (
    <dialog
      ref={ref}
      aria-label="Menu"
      className="ui-admin-sheet"
      onClose={onClose}
      onClick={(e) => {
        // A tap on the backdrop (the dialog itself, outside its panel) closes it.
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className="ui-admin-sheet-panel">
        <div className="ui-admin-brand">
          <span className="ui-wordmark">
          <Wordmark />
        </span>
          <Button variant="ghost" size="sm" icon={<Icon name="close" size={18} />} label="Close menu" onClick={onClose} />
        </div>
        {children}
      </div>
    </dialog>
  )
}

function SidebarBody({ nav, navTitle, sections = [], sidebarTop, sidebarFooter, user, phone }: Omit<AdminLayoutProps, 'children'> & { phone: boolean }) {
  const shown = phone ? nav.filter((e) => !e.desktopOnly) : nav
  const shownSections = phone ? sections.filter((s) => !s.desktopOnly) : sections
  return (
    <>
      {sidebarTop}
      {/* Short enough to fit; if a small window cuts it anyway, only this middle part scrolls. */}
      <div className="ui-admin-navs">
        <nav aria-label={phone ? 'All pages' : 'Main'} className="ui-nav-list">
          {navTitle && <span className="mono-sm muted ui-nav-title">{navTitle}</span>}
          {shown.map((e) => (
            <Item key={e.to} entry={e} />
          ))}
        </nav>
        {shownSections.map((s) => (
          <nav key={s.title} aria-label={s.title} className="ui-nav-list ui-nav-section">
            <span className="mono-sm muted ui-nav-title">{s.title}</span>
            {s.items.map((e) => (
              <Item key={e.to} entry={e} />
            ))}
          </nav>
        ))}
      </div>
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
          <ThemeToggle />
        </div>
      </div>
    </>
  )
}

function Item({ entry: e }: { entry: NavEntry }) {
  return (
    <NavItem to={e.to} end={e.end} except={e.except} also={e.also} icon={navIcon(e, 16)} count={e.count} countTone={e.countTone}>
      {e.label}
    </NavItem>
  )
}
